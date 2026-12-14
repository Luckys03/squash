// Security rule tests. Run with: npm run test:rules  (starts the Firestore emulator)
import { readFileSync } from "node:fs";
import { test, before, after, beforeEach } from "node:test";
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from "@firebase/rules-unit-testing";
import {
  doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch,
  arrayUnion, serverTimestamp, runTransaction,
} from "firebase/firestore";

let env;
const PROJECT = "proj1";
const CODE = "ABC234";

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-squash",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(() => env.cleanup());

const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

// Seed: alice owns proj1 with issue #1; bob is a member; carol is an outsider.
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "projects", PROJECT), {
      name: "Website", key: "WEB", joinCode: CODE, ownerId: "alice",
      memberIds: ["alice", "bob"], memberNames: { alice: "Alice", bob: "Bob" },
      issueCount: 1,
    });
    await setDoc(doc(db, "joinCodes", CODE), { projectId: PROJECT });
    await setDoc(doc(db, "projects", PROJECT, "issues", "1"), {
      number: 1, title: "Login button broken", description: "", status: "todo",
      priority: 2, labels: ["bug"], assigneeId: null, createdBy: "bob",
    });
    await setDoc(doc(db, "projects", PROJECT, "issues", "1", "activity", "c1"), {
      kind: "comment", body: "Seeing this too", authorId: "alice", authorName: "Alice",
    });
  });
});

function createIssueTx(db, uid, overrides = {}) {
  return runTransaction(db, async (tx) => {
    const p = await tx.get(doc(db, "projects", PROJECT));
    const n = p.data().issueCount + 1;
    tx.update(doc(db, "projects", PROJECT), { issueCount: n });
    tx.set(doc(db, "projects", PROJECT, "issues", String(n)), {
      title: "New bug", description: "", status: "backlog", priority: 0, labels: [],
      assigneeId: null, number: n, createdBy: uid,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...overrides,
    });
  });
}

/* ---------- projects ---------- */

test("signed-out users cannot read anything", async () => {
  await assertFails(getDoc(doc(anon(), "projects", PROJECT)));
});

test("members can read the project, outsiders cannot", async () => {
  await assertSucceeds(getDoc(doc(as("bob"), "projects", PROJECT)));
  await assertFails(getDoc(doc(as("carol"), "projects", PROJECT)));
});

test("a user can create a project they own, with its join code", async () => {
  const db = as("carol");
  const batch = writeBatch(db);
  batch.set(doc(db, "projects", "p2"), {
    name: "Mobile app", key: "APP", joinCode: "XYZ789", ownerId: "carol",
    memberIds: ["carol"], memberNames: { carol: "Carol" }, issueCount: 0, createdAt: serverTimestamp(),
  });
  batch.set(doc(db, "joinCodes", "XYZ789"), { projectId: "p2" });
  await assertSucceeds(batch.commit());
});

test("cannot create a project on behalf of someone else", async () => {
  await assertFails(setDoc(doc(as("carol"), "projects", "p3"), {
    name: "Fake", key: "FAK", joinCode: "QQQ222", ownerId: "alice",
    memberIds: ["alice"], memberNames: { alice: "A" }, issueCount: 0,
  }));
});

test("cannot claim a join code that already exists", async () => {
  await assertFails(setDoc(doc(as("carol"), "joinCodes", CODE), { projectId: "p9" }));
});

test("join codes can be looked up one at a time but not listed", async () => {
  await assertSucceeds(getDoc(doc(as("carol"), "joinCodes", CODE)));
  await assertFails(getDocs(collection(as("carol"), "joinCodes")));
});

test("an outsider can join by adding only themselves", async () => {
  await assertSucceeds(updateDoc(doc(as("carol"), "projects", PROJECT), {
    memberIds: arrayUnion("carol"), "memberNames.carol": "Carol",
  }));
});

test("joining cannot also add a friend or change other fields", async () => {
  await assertFails(updateDoc(doc(as("carol"), "projects", PROJECT), {
    memberIds: arrayUnion("carol", "dave"), "memberNames.carol": "Carol",
  }));
  await assertFails(updateDoc(doc(as("carol"), "projects", PROJECT), {
    memberIds: arrayUnion("carol"), "memberNames.carol": "Carol", ownerId: "carol",
  }));
});

test("a member cannot remove other members", async () => {
  await assertFails(updateDoc(doc(as("bob"), "projects", PROJECT), { memberIds: ["bob"] }));
});

test("only the owner can rename the project", async () => {
  await assertSucceeds(updateDoc(doc(as("alice"), "projects", PROJECT), { name: "Website v2" }));
  await assertFails(updateDoc(doc(as("bob"), "projects", PROJECT), { name: "Hacked" }));
});

/* ---------- issues ---------- */

test("members create issues with the next number", async () => {
  await assertSucceeds(createIssueTx(as("bob"), "bob"));
});

test("outsiders cannot create or read issues", async () => {
  await assertFails(createIssueTx(as("carol"), "carol"));
  await assertFails(getDoc(doc(as("carol"), "projects", PROJECT, "issues", "1")));
});

test("issue number must match the project counter", async () => {
  const db = as("bob");
  await assertFails(setDoc(doc(db, "projects", PROJECT, "issues", "50"), {
    title: "Skip ahead", description: "", status: "backlog", priority: 0, labels: [],
    assigneeId: null, number: 50, createdBy: "bob", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
});

test("issue fields are validated", async () => {
  await assertFails(createIssueTx(as("bob"), "bob", { status: "wontfix" }));
  await assertFails(createIssueTx(as("bob"), "bob", { priority: 9 }));
  await assertFails(createIssueTx(as("bob"), "bob", { labels: ["random"] }));
  await assertFails(createIssueTx(as("bob"), "bob", { assigneeId: "carol" })); // not a member
  await assertFails(createIssueTx(as("bob"), "bob", { createdBy: "alice" }));
});

test("members can move an issue and assign it to a member", async () => {
  await assertSucceeds(updateDoc(doc(as("alice"), "projects", PROJECT, "issues", "1"), {
    status: "in_progress", assigneeId: "alice", updatedAt: serverTimestamp(),
  }));
});

test("issue number and author cannot be changed", async () => {
  await assertFails(updateDoc(doc(as("alice"), "projects", PROJECT, "issues", "1"), {
    createdBy: "alice", updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(as("alice"), "projects", PROJECT, "issues", "1"), {
    number: 7, updatedAt: serverTimestamp(),
  }));
});

test("only the issue creator or project owner can delete an issue", async () => {
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "projects", PROJECT), {
    memberIds: ["alice", "bob", "dave"],
  }));
  await assertFails(deleteDoc(doc(as("dave"), "projects", PROJECT, "issues", "1")));
  await assertSucceeds(deleteDoc(doc(as("bob"), "projects", PROJECT, "issues", "1")));
});

/* ---------- activity ---------- */

test("members can comment as themselves only", async () => {
  const ref = (db) => doc(collection(db, "projects", PROJECT, "issues", "1", "activity"));
  await assertSucceeds(setDoc(ref(as("bob")), {
    kind: "comment", body: "On it", authorId: "bob", authorName: "Bob", createdAt: serverTimestamp(),
  }));
  await assertFails(setDoc(ref(as("bob")), {
    kind: "comment", body: "Fake", authorId: "alice", authorName: "Alice", createdAt: serverTimestamp(),
  }));
  await assertFails(setDoc(ref(as("carol")), {
    kind: "comment", body: "Hi", authorId: "carol", authorName: "Carol", createdAt: serverTimestamp(),
  }));
});

test("comments cannot be edited, and only their author can delete them", async () => {
  const path = ["projects", PROJECT, "issues", "1", "activity", "c1"];
  await assertFails(updateDoc(doc(as("alice"), ...path), { body: "edited" }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "projects", PROJECT), {
    memberIds: ["alice", "bob", "dave"],
  }));
  await assertFails(deleteDoc(doc(as("dave"), ...path)));
  await assertSucceeds(deleteDoc(doc(as("alice"), ...path)));
});
