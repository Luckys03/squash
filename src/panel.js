// The slide-over panel that shows one issue: editable fields, history and comments.
import * as data from "./data.js";
import {
  STATUSES, PRIORITIES, LABELS, statusLabel, priorityLabel,
  esc, avatar, timeAgo, friendlyError, toast,
} from "./util.js";

const panel = document.querySelector("#panel");

let ctx = null; // { user, project, issue, unsubscribe, onClose }

export const openIssueNumber = () => ctx?.issue.number ?? null;

export function openPanel({ user, project, issue, onClose }) {
  if (ctx?.issue.number === issue.number && ctx.project.id === project.id) return updatePanel(project, issue);
  closePanel({ silent: true });

  ctx = { user, project, issue, onClose, unsubscribe: null };
  panel.innerHTML = template(project, issue);
  panel.hidden = false;
  document.body.classList.add("panel-open");
  fillFields(project, issue, true);
  bind();

  ctx.unsubscribe = data.watchActivity(project.id, issue.number, renderActivity, (error) => {
    toast(friendlyError(error), "error");
  });
  panel.querySelector(".panel-close").focus();
}

// Called whenever the live issue list changes, so edits by teammates appear immediately.
export function updatePanel(project, issue) {
  if (!ctx) return;
  if (!issue) {
    toast("This issue was deleted.");
    return closePanel();
  }
  ctx.project = project;
  ctx.issue = issue;
  fillFields(project, issue, false);
}

export function closePanel({ silent = false } = {}) {
  if (!ctx) return;
  ctx.unsubscribe?.();
  const { onClose } = ctx;
  ctx = null;
  panel.hidden = true;
  panel.innerHTML = "";
  document.body.classList.remove("panel-open");
  if (!silent) onClose?.();
}

function template(project, issue) {
  return `
    <div class="panel-head">
      <span class="issue-id">${esc(project.key)}-${issue.number}</span>
      <div class="panel-head-actions">
        <button type="button" class="btn btn-ghost btn-small" data-action="copy-link">Copy link</button>
        <button type="button" class="btn btn-ghost btn-small btn-danger" data-action="delete" hidden>Delete</button>
        <button type="button" class="icon-btn panel-close" aria-label="Close panel" title="Close (Esc)">✕</button>
      </div>
    </div>

    <div class="panel-body">
      <textarea class="title-input" rows="1" maxlength="140" aria-label="Issue title"></textarea>

      <div class="props">
        <label>Status <select data-field="status">
          ${STATUSES.map((s) => `<option value="${s.id}">${s.label}</option>`).join("")}
        </select></label>
        <label>Priority <select data-field="priority">
          ${PRIORITIES.map((p) => `<option value="${p.id}">${p.label}</option>`).join("")}
        </select></label>
        <label>Assignee <select data-field="assigneeId"></select></label>
      </div>

      <div class="label-toggles" role="group" aria-label="Labels">
        ${LABELS.map((l) => `<button type="button" class="label label-${l} toggle-label" data-label="${l}" aria-pressed="false">${l}</button>`).join("")}
      </div>

      <div class="desc">
        <textarea class="desc-input" rows="6" maxlength="5000" placeholder="Add a description…" aria-label="Description"></textarea>
        <div class="desc-actions" hidden>
          <button type="button" class="btn btn-ghost btn-small" data-action="cancel-desc">Cancel</button>
          <button type="button" class="btn btn-primary btn-small" data-action="save-desc">Save</button>
        </div>
      </div>

      <h3 class="activity-title">Activity</h3>
      <ol class="activity"></ol>

      <form class="comment-form">
        <textarea name="body" rows="3" maxlength="2000" placeholder="Leave a comment…  (Ctrl+Enter to send)" aria-label="Comment"></textarea>
        <div class="comment-actions"><button class="btn btn-primary btn-small" type="submit">Comment</button></div>
      </form>
    </div>`;
}

// `initial` is true on first render. Later updates leave fields the user is editing alone.
function fillFields(project, issue, initial) {
  const title = panel.querySelector(".title-input");
  const desc = panel.querySelector(".desc-input");
  if (initial || document.activeElement !== title) {
    title.value = issue.title;
    autoGrow(title);
  }
  if (initial || (document.activeElement !== desc && panel.querySelector(".desc-actions").hidden)) {
    desc.value = issue.description;
  }

  const assignee = panel.querySelector('[data-field="assigneeId"]');
  assignee.innerHTML = `<option value="">Unassigned</option>` + project.memberIds
    .map((uid) => `<option value="${uid}">${esc(project.memberNames[uid] ?? "Member")}</option>`).join("");

  panel.querySelector('[data-field="status"]').value = issue.status;
  panel.querySelector('[data-field="priority"]').value = String(issue.priority);
  assignee.value = issue.assigneeId ?? "";

  panel.querySelectorAll("[data-label]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(issue.labels.includes(btn.dataset.label)));
  });

  const canDelete = issue.createdBy === ctx.user.uid || project.ownerId === ctx.user.uid;
  panel.querySelector('[data-action="delete"]').hidden = !canDelete;
}

function renderActivity(items) {
  if (!ctx) return;
  const list = panel.querySelector(".activity");
  list.innerHTML = items.map((item) => {
    if (item.kind === "event") {
      return `<li class="event"><strong>${esc(item.authorName)}</strong> ${esc(item.body)} <span class="muted">· ${timeAgo(item.createdAt)}</span></li>`;
    }
    const mine = item.authorId === ctx.user.uid;
    return `
      <li class="comment">
        <div class="comment-head">
          ${avatar(item.authorId, item.authorName, "avatar-sm")}
          <strong>${esc(item.authorName)}</strong>
          <span class="muted">${timeAgo(item.createdAt)}</span>
          ${mine ? `<button type="button" class="link link-muted" data-delete-comment="${item.id}">Delete</button>` : ""}
        </div>
        <p>${esc(item.body)}</p>
      </li>`;
  }).join("");
}

async function save(changes, note) {
  const { user, project, issue } = ctx;
  try {
    await data.updateIssue(user, project.id, issue.number, changes, note);
  } catch (error) {
    toast(friendlyError(error), "error");
    if (ctx?.issue.number === issue.number) fillFields(ctx.project, ctx.issue, true); // put the old values back
  }
}

function bind() {
  panel.querySelector(".panel-close").addEventListener("click", () => closePanel());

  // Title: save when leaving the field or pressing Enter.
  const title = panel.querySelector(".title-input");
  title.addEventListener("input", () => autoGrow(title));
  title.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); title.blur(); }
    if (event.key === "Escape") { title.value = ctx.issue.title; title.blur(); event.stopPropagation(); }
  });
  title.addEventListener("blur", () => {
    const value = title.value.trim();
    if (value === ctx.issue.title) return;
    if (value.length < 3) {
      title.value = ctx.issue.title;
      return toast("Title needs at least 3 characters.", "error");
    }
    save({ title: value }, "renamed the issue");
  });

  // Description: explicit save, because it is usually longer text.
  const desc = panel.querySelector(".desc-input");
  const descActions = panel.querySelector(".desc-actions");
  desc.addEventListener("input", () => { descActions.hidden = desc.value === ctx.issue.description; });
  panel.querySelector('[data-action="save-desc"]').addEventListener("click", async () => {
    descActions.hidden = true;
    await save({ description: desc.value.trim() }, "updated the description");
  });
  panel.querySelector('[data-action="cancel-desc"]').addEventListener("click", () => {
    desc.value = ctx.issue.description;
    descActions.hidden = true;
  });

  // Status / priority / assignee dropdowns.
  panel.querySelectorAll("select[data-field]").forEach((select) => {
    select.addEventListener("change", () => {
      const { project, issue } = ctx;
      const field = select.dataset.field;
      if (field === "status") {
        save({ status: select.value }, `moved this from ${statusLabel(issue.status)} to ${statusLabel(select.value)}`);
      } else if (field === "priority") {
        save({ priority: Number(select.value) }, `set priority to ${priorityLabel(Number(select.value))}`);
      } else {
        const uid = select.value || null;
        save({ assigneeId: uid }, uid ? `assigned this to ${project.memberNames[uid]}` : "removed the assignee");
      }
    });
  });

  // Labels toggle on and off.
  panel.querySelectorAll("[data-label]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const label = btn.dataset.label;
      const has = ctx.issue.labels.includes(label);
      const labels = has ? ctx.issue.labels.filter((l) => l !== label) : [...ctx.issue.labels, label];
      save({ labels }, `${has ? "removed" : "added"} the ${label} label`);
    });
  });

  panel.querySelector('[data-action="copy-link"]').addEventListener("click", async () => {
    await navigator.clipboard.writeText(window.location.href);
    toast("Link copied.");
  });

  panel.querySelector('[data-action="delete"]').addEventListener("click", async () => {
    const { project, issue } = ctx;
    if (!confirm(`Delete ${project.key}-${issue.number}? This also removes its comments.`)) return;
    try {
      await data.deleteIssue(project.id, issue.number);
      closePanel();
      toast(`${project.key}-${issue.number} deleted.`);
    } catch (error) {
      toast(friendlyError(error), "error");
    }
  });

  // Comments.
  const form = panel.querySelector(".comment-form");
  form.body.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) form.requestSubmit();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = form.body.value.trim();
    if (!body) return;
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await data.addComment(ctx.user, ctx.project.id, ctx.issue.number, body);
      form.reset();
    } catch (error) {
      toast(friendlyError(error), "error");
    } finally {
      button.disabled = false;
    }
  });

  panel.querySelector(".activity").addEventListener("click", async (event) => {
    const id = event.target.dataset.deleteComment;
    if (!id || !confirm("Delete this comment?")) return;
    try {
      await data.deleteComment(ctx.project.id, ctx.issue.number, id);
    } catch (error) {
      toast(friendlyError(error), "error");
    }
  });
}

function autoGrow(textarea) {
  textarea.style.height = "auto";
  textarea.style.height = `${textarea.scrollHeight}px`;
}
