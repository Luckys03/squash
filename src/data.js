// Every Firestore read and write used by Squash lives in this file.
import {
  collection, doc, getDoc, getDocs, query, where, orderBy, onSnapshot,
  runTransaction, writeBatch, updateDoc, deleteDoc, arrayUnion, serverTimestamp,
} from "firebase/firestore";
import { db } from "./firebase.js";

const projectRef = (projectId) => doc(db, "projects", projectId);
const issuesRef = (projectId) => collection(db, "projects", projectId, "issues");
const issueRef = (projectId, number) => doc(db, "projects", projectId, "issues", String(number));
const activityRef = (projectId, number) => collection(issueRef(projectId, number), "activity");

const withId = (snap) => ({ id: snap.id, ...snap.data() });
export const displayName = (user) => user.displayName || user.email.split("@")[0];

/* ---------------- projects ---------------- */

export function watchProjects(uid, onChange, onError) {
  const q = query(collection(db, "projects"), where("memberIds", "array-contains", uid));
  return onSnapshot(q, (snap) => {
    onChange(snap.docs.map(withId).sort((a, b) => a.name.localeCompare(b.name)));
  }, onError);
}

function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I to avoid confusion
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export async function createProject(user, { name, key }) {
  // Retry in the rare case the random join code is already taken.
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = doc(collection(db, "projects"));
    const joinCode = randomCode();
    const batch = writeBatch(db);
    batch.set(ref, {
      name, key, joinCode,
      ownerId: user.uid,
      memberIds: [user.uid],
      memberNames: { [user.uid]: displayName(user) },
      issueCount: 0,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, "joinCodes", joinCode), { projectId: ref.id });
    try {
      await batch.commit();
      return ref.id;
    } catch (error) {
      if (error.code !== "permission-denied" || attempt === 2) throw error;
    }
  }
}

export async function joinProject(user, code) {
  const snap = await getDoc(doc(db, "joinCodes", code));
  if (!snap.exists()) throw Object.assign(new Error("No project uses that code."), { code: "squash/bad-code" });
  const { projectId } = snap.data();
  // Members can read the project; if this read works we have already joined.
  const alreadyMember = await getDoc(projectRef(projectId)).then(() => true, () => false);
  if (!alreadyMember) {
    await updateDoc(projectRef(projectId), {
      memberIds: arrayUnion(user.uid),
      [`memberNames.${user.uid}`]: displayName(user),
    });
  }
  return projectId;
}

export function renameProject(projectId, name) {
  return updateDoc(projectRef(projectId), { name });
}

/* ---------------- issues ---------------- */

export function watchIssues(projectId, onChange, onError) {
  return onSnapshot(issuesRef(projectId), (snap) => onChange(snap.docs.map(withId)), onError);
}

export function createIssue(user, projectId, fields) {
  // A transaction keeps issue numbers unique even when two people create issues at once.
  return runTransaction(db, async (tx) => {
    const project = await tx.get(projectRef(projectId));
    const number = project.data().issueCount + 1;
    tx.update(projectRef(projectId), { issueCount: number });
    tx.set(issueRef(projectId, number), {
      ...fields,
      number,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    tx.set(doc(activityRef(projectId, number)), event(user, "created the issue"));
    return number;
  });
}

// `changes` holds the edited fields; `note` is the line written to the issue history.
export function updateIssue(user, projectId, number, changes, note) {
  const batch = writeBatch(db);
  batch.update(issueRef(projectId, number), { ...changes, updatedAt: serverTimestamp() });
  if (note) batch.set(doc(activityRef(projectId, number)), event(user, note));
  return batch.commit();
}

export async function deleteIssue(projectId, number) {
  const activity = await getDocs(activityRef(projectId, number));
  const batch = writeBatch(db);
  activity.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(issueRef(projectId, number));
  return batch.commit();
}

/* ---------------- activity ---------------- */

function event(user, body) {
  return { kind: "event", body, authorId: user.uid, authorName: displayName(user), createdAt: serverTimestamp() };
}

export function watchActivity(projectId, number, onChange, onError) {
  const q = query(activityRef(projectId, number), orderBy("createdAt", "asc"));
  return onSnapshot(q, (snap) => onChange(snap.docs.map(withId)), onError);
}

export function addComment(user, projectId, number, body) {
  const batch = writeBatch(db);
  batch.set(doc(activityRef(projectId, number)), {
    kind: "comment", body, authorId: user.uid, authorName: displayName(user), createdAt: serverTimestamp(),
  });
  // Touch the issue so it shows as recently updated.
  batch.update(issueRef(projectId, number), { updatedAt: serverTimestamp() });
  return batch.commit();
}

export function deleteComment(projectId, number, activityId) {
  return deleteDoc(doc(activityRef(projectId, number), activityId));
}
