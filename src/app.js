import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "./firebase.js";
import * as data from "./data.js";
import { filterIssues, renderBoard, renderList, bindBoardEvents } from "./board.js";
import { openPanel, updatePanel, closePanel, openIssueNumber } from "./panel.js";
import {
  STATUSES, PRIORITIES, LABELS, statusLabel, esc, avatar, friendlyError, toast,
} from "./util.js";

const $ = (selector) => document.querySelector(selector);

const state = {
  user: null,
  projects: [],
  project: null,          // the project currently open
  issues: [],
  stopIssues: null,       // unsubscribe from the live issue listener
  pendingProjectId: null, // just created/joined; waiting for it to arrive from Firestore
  layout: localStorage.getItem("squash.layout") || "board",
  filters: { text: "", assignee: "", priority: "", label: "" },
};

/* ================= startup ================= */

onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.replace("/login.html");
    return;
  }
  state.user = user;
  $("#me-name").textContent = data.displayName(user);
  $("#me-avatar").innerHTML = avatar(user.uid, data.displayName(user));

  let first = true;
  data.watchProjects(user.uid, (projects) => {
    state.projects = projects;
    renderSidebar();
    if (first) {
      first = false;
      $("#loading").hidden = true;
      route();
    } else if (state.pendingProjectId && projects.some((p) => p.id === state.pendingProjectId)) {
      state.pendingProjectId = null;
      route();
    } else if (state.project) {
      // Refresh the open project (e.g. someone joined, or it was renamed).
      const fresh = projects.find((p) => p.id === state.project.id);
      if (fresh) { state.project = fresh; renderProjectHeader(); renderIssues(); }
    }
  }, (error) => toast(friendlyError(error), "error"));
});

$("#logout").addEventListener("click", async () => {
  await signOut(auth);
  window.location.replace("/login.html");
});

/* ================= routing ================= */
// URLs look like  #/<projectId>  or  #/<projectId>/<issueNumber>

window.addEventListener("hashchange", route);

function route() {
  if (!state.user) return;
  const [, projectId, number] = location.hash.split("/");
  if (projectId && projectId === state.pendingProjectId && !state.projects.some((p) => p.id === projectId)) return;
  const project = state.projects.find((p) => p.id === projectId) ?? state.projects[0];

  if (!project) {
    showWelcome();
    return;
  }
  if (project.id !== projectId) {
    location.replace(`#/${project.id}`);
    return;
  }
  if (state.project?.id !== project.id) selectProject(project);

  const wanted = Number(number) || null;
  if (wanted) {
    const issue = state.issues.find((i) => i.number === wanted);
    if (issue) showIssue(issue);
    // If issues haven't loaded yet, the issue listener opens it when they arrive.
  } else {
    closePanel({ silent: true });
  }
}

function goTo(projectId, number) {
  location.hash = number ? `#/${projectId}/${number}` : `#/${projectId}`;
}

function showWelcome() {
  state.stopIssues?.();
  state.project = null;
  closePanel({ silent: true });
  $("#project-view").hidden = true;
  $("#welcome").hidden = false;
}

function selectProject(project) {
  state.stopIssues?.();
  closePanel({ silent: true });
  state.project = project;
  state.issues = [];
  state.filters = { text: "", assignee: "", priority: "", label: "" };
  $("#welcome").hidden = true;
  $("#project-view").hidden = false;
  $("#search").value = "";
  renderSidebar();
  renderProjectHeader();
  renderIssues();

  state.stopIssues = data.watchIssues(project.id, (issues) => {
    state.issues = issues;
    renderIssues();
    const [, , number] = location.hash.split("/");
    const open = openIssueNumber() ?? (Number(number) || null);
    if (open) {
      const issue = issues.find((i) => i.number === open);
      if (openIssueNumber()) updatePanel(state.project, issue);
      else if (issue) showIssue(issue);
    }
  }, (error) => toast(friendlyError(error), "error"));
}

function showIssue(issue) {
  openPanel({
    user: state.user,
    project: state.project,
    issue,
    onClose: () => goTo(state.project.id),
  });
}

/* ================= rendering ================= */

function renderSidebar() {
  $("#project-list").innerHTML = state.projects.map((p) => `
    <a href="#/${p.id}" class="project-link" ${state.project?.id === p.id ? 'aria-current="page"' : ""}>
      <span class="key-chip key-chip-sm">${esc(p.key)}</span>
      <span class="project-link-name">${esc(p.name)}</span>
    </a>`).join("") || `<p class="side-empty">No projects yet</p>`;
}

function renderProjectHeader() {
  const p = state.project;
  $("#project-key").textContent = p.key;
  $("#project-name").textContent = p.name;
  document.title = `${p.name} · Squash`;
  $("#issue-dialog-key").textContent = `in ${p.key}`;

  const assignee = $("#filter-assignee");
  const current = state.filters.assignee;
  assignee.innerHTML = `
    <option value="">Any assignee</option>
    <option value="me">Assigned to me</option>
    <option value="none">Unassigned</option>
    ${p.memberIds.filter((uid) => uid !== state.user.uid)
      .map((uid) => `<option value="${uid}">${esc(p.memberNames[uid] ?? "Member")}</option>`).join("")}`;
  assignee.value = current;
}

function renderIssues() {
  const p = state.project;
  if (!p) return;
  const visible = filterIssues(state.issues, state.filters, state.user.uid, p.key);
  const total = state.issues.length;
  $("#issue-total").textContent = visible.length === total ? `${total} issues` : `${visible.length} of ${total} issues`;

  const filtering = Object.values(state.filters).some(Boolean);
  $("#clear-filters").hidden = !filtering;

  $("#board").hidden = state.layout !== "board";
  $("#list").hidden = state.layout !== "list";
  document.querySelectorAll("[data-layout]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.layout === state.layout)));

  if (state.layout === "board") renderBoard($("#board"), visible, p);
  else renderList($("#list"), visible, p);
}

/* ================= board interactions ================= */

bindBoardEvents({
  board: $("#board"),
  list: $("#list"),
  onOpen: (number) => goTo(state.project.id, number),
  onMove: async (number, status) => {
    const issue = state.issues.find((i) => i.number === number);
    if (!issue || issue.status === status) return;
    const previous = issue.status;
    issue.status = status; // move it straight away; the live listener confirms
    renderIssues();
    try {
      await data.updateIssue(state.user, state.project.id, number, { status },
        `moved this from ${statusLabel(previous)} to ${statusLabel(status)}`);
    } catch (error) {
      issue.status = previous;
      renderIssues();
      toast(friendlyError(error), "error");
    }
  },
});

document.querySelectorAll("[data-layout]").forEach((button) => {
  button.addEventListener("click", () => {
    state.layout = button.dataset.layout;
    localStorage.setItem("squash.layout", state.layout);
    renderIssues();
  });
});

/* ================= filters ================= */

fillSelect($("#filter-priority"), [["", "Any priority"], ...PRIORITIES.map((p) => [p.id, p.label])]);
fillSelect($("#filter-label"), [["", "Any label"], ...LABELS.map((l) => [l, l])]);

$("#search").addEventListener("input", (e) => { state.filters.text = e.target.value; renderIssues(); });
$("#filter-assignee").addEventListener("change", (e) => { state.filters.assignee = e.target.value; renderIssues(); });
$("#filter-priority").addEventListener("change", (e) => { state.filters.priority = e.target.value; renderIssues(); });
$("#filter-label").addEventListener("change", (e) => { state.filters.label = e.target.value; renderIssues(); });
$("#clear-filters").addEventListener("click", () => {
  state.filters = { text: "", assignee: "", priority: "", label: "" };
  $("#search").value = "";
  ["#filter-assignee", "#filter-priority", "#filter-label"].forEach((id) => { $(id).value = ""; });
  renderIssues();
});

/* ================= dialogs ================= */

document.addEventListener("click", (event) => {
  const opener = event.target.closest("[data-open]");
  if (opener) openDialog(opener.dataset.open);
  const closer = event.target.closest("[data-close]");
  if (closer) closer.closest("dialog").close();
});

function openDialog(id) {
  const dialog = $(`#${id}`);
  const form = dialog.querySelector("form");
  if (form && id !== "settings-dialog") {
    form.reset();
    setFormError(form, "");
  }
  if (id === "issue-dialog") prepareIssueDialog();
  if (id === "settings-dialog") prepareSettings();
  dialog.showModal();
}

function setFormError(form, message) {
  const box = form.querySelector(".form-error");
  if (!box) return;
  box.textContent = message;
  box.hidden = !message;
}

// Shared submit wrapper: disables the button and shows errors inside the dialog.
function handleForm(form, action) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    setFormError(form, "");
    try {
      const problem = await action(form);
      if (problem) setFormError(form, problem);
      else form.closest("dialog").close();
    } catch (error) {
      setFormError(form, friendlyError(error));
    } finally {
      button.disabled = false;
    }
  });
}

/* ----- new issue ----- */

function prepareIssueDialog() {
  const p = state.project;
  fillSelect($("#issue-status"), STATUSES.map((s) => [s.id, s.label]));
  $("#issue-status").value = "todo";
  fillSelect($("#issue-priority"), PRIORITIES.map((pr) => [pr.id, pr.label]));
  $("#issue-priority").value = "0";
  fillSelect($("#issue-assignee"), [["", "Unassigned"], ...p.memberIds.map((uid) => [uid, p.memberNames[uid] ?? "Member"])]);
  $("#issue-labels").innerHTML = LABELS.map((l) => `
    <label class="label-check"><input type="checkbox" name="labels" value="${l}"> <span class="label label-${l}">${l}</span></label>`).join("");
  setTimeout(() => $("#issue-title").focus());
}

handleForm($("#issue-form"), async (form) => {
  const title = form.title.value.trim();
  if (title.length < 3) return "Give the issue a title (at least 3 characters).";
  const number = await data.createIssue(state.user, state.project.id, {
    title,
    description: form.description.value.trim(),
    status: form.status.value,
    priority: Number(form.priority.value),
    assigneeId: form.assignee.value || null,
    labels: [...form.querySelectorAll("input[name=labels]:checked")].map((c) => c.value),
  });
  toast(`Created ${state.project.key}-${number}`);
});

/* ----- new project ----- */

$("#project-key-input").addEventListener("input", (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, "");
});
$("#project-name-input").addEventListener("input", (e) => {
  // Suggest a key from the name's initials until the user types their own.
  const keyInput = $("#project-key-input");
  if (keyInput.dataset.touched) return;
  const words = e.target.value.toUpperCase().replace(/[^A-Z ]/g, "").split(/\s+/).filter(Boolean);
  keyInput.value = (words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 3)).slice(0, 5);
});
$("#project-key-input").addEventListener("keydown", (e) => { e.target.dataset.touched = "1"; });
$("#project-dialog").addEventListener("close", () => { delete $("#project-key-input").dataset.touched; });

handleForm($("#project-form"), async (form) => {
  const name = form.name.value.trim();
  const key = form.key.value.trim();
  if (name.length < 2) return "Project name needs at least 2 characters.";
  if (!/^[A-Z]{2,5}$/.test(key)) return "Key must be 2–5 capital letters.";
  const id = await data.createProject(state.user, { name, key });
  toast(`Project ${name} created. Share the join code from Members.`);
  state.pendingProjectId = id;
  goTo(id);
});

/* ----- join project ----- */

$("#join-code").addEventListener("input", (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
});

handleForm($("#join-form"), async (form) => {
  const code = form.code.value.trim();
  if (code.length !== 6) return "Codes are 6 characters long.";
  const id = await data.joinProject(state.user, code);
  toast("You joined the project.");
  state.pendingProjectId = id;
  goTo(id);
});

/* ----- members / settings ----- */

function prepareSettings() {
  const p = state.project;
  const isOwner = p.ownerId === state.user.uid;
  $("#settings-code").textContent = p.joinCode;
  $("#member-list").innerHTML = p.memberIds.map((uid) => `
    <li>${avatar(uid, p.memberNames[uid] ?? "Member")}
      <span>${esc(p.memberNames[uid] ?? "Member")}${uid === state.user.uid ? " (you)" : ""}</span>
      ${uid === p.ownerId ? `<span class="muted">Owner</span>` : ""}
    </li>`).join("");
  $("#rename-form").hidden = !isOwner;
  $("#rename-input").value = p.name;
}

$("#copy-code").addEventListener("click", async () => {
  await navigator.clipboard.writeText(state.project.joinCode);
  toast("Join code copied.");
});

$("#rename-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("#rename-input").value.trim();
  if (name.length < 2 || name === state.project.name) return;
  try {
    await data.renameProject(state.project.id, name);
    toast("Project renamed.");
  } catch (error) {
    toast(friendlyError(error), "error");
  }
});

/* ================= keyboard shortcuts ================= */

document.addEventListener("keydown", (event) => {
  const typing = event.target.closest("input, textarea, select, [contenteditable]");
  if (document.querySelector("dialog[open]")) return;

  if (event.key === "Escape" && openIssueNumber()) {
    if (typing) event.target.blur();
    else closePanel();
    return;
  }
  if (typing || event.ctrlKey || event.metaKey || event.altKey || !state.project) return;

  if (event.key === "c") {
    event.preventDefault();
    openDialog("issue-dialog");
  } else if (event.key === "/") {
    event.preventDefault();
    $("#search").focus();
  }
});

/* ================= helpers ================= */

function fillSelect(select, options) {
  select.innerHTML = options.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join("");
}
