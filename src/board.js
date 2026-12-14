// Renders the issues of the open project as a kanban board or a grouped list.
import {
  STATUSES, LABELS, esc, avatar, priorityIcon, prioritySortKey, millis, timeAgo,
} from "./util.js";

const byPriorityThenRecent = (a, b) =>
  prioritySortKey(a.priority) - prioritySortKey(b.priority) || millis(b.updatedAt) - millis(a.updatedAt);

export function filterIssues(issues, filters, myUid, key) {
  const text = filters.text.trim().toLowerCase();
  return issues.filter((issue) => {
    if (filters.assignee === "me" && issue.assigneeId !== myUid) return false;
    if (filters.assignee === "none" && issue.assigneeId) return false;
    if (!["", "me", "none"].includes(filters.assignee) && issue.assigneeId !== filters.assignee) return false;
    if (filters.priority !== "" && issue.priority !== Number(filters.priority)) return false;
    if (filters.label && !issue.labels.includes(filters.label)) return false;
    if (text) {
      const haystack = `${key}-${issue.number} ${issue.title} ${issue.description}`.toLowerCase();
      if (!haystack.includes(text)) return false;
    }
    return true;
  });
}

function labelChips(labels) {
  return labels
    .filter((l) => LABELS.includes(l))
    .map((l) => `<span class="label label-${l}">${l}</span>`)
    .join("");
}

function card(issue, project) {
  const assigneeName = project.memberNames[issue.assigneeId] ?? "";
  return `
    <article class="card" draggable="true" data-number="${issue.number}" tabindex="0"
             aria-label="${esc(project.key)}-${issue.number}: ${esc(issue.title)}">
      <div class="card-top">
        <span class="issue-id">${esc(project.key)}-${issue.number}</span>
        ${avatar(issue.assigneeId, assigneeName, "avatar-sm")}
      </div>
      <p class="card-title">${esc(issue.title)}</p>
      <div class="card-meta">${priorityIcon(issue.priority)}${labelChips(issue.labels)}</div>
    </article>`;
}

export function renderBoard(container, issues, project) {
  container.innerHTML = STATUSES.map((status) => {
    const column = issues.filter((i) => i.status === status.id).sort(byPriorityThenRecent);
    return `
      <section class="column" data-status="${status.id}">
        <header class="column-head">
          <span class="status-dot status-${status.id}"></span>
          <span>${status.label}</span>
          <span class="count">${column.length}</span>
        </header>
        <div class="column-body">
          ${column.map((issue) => card(issue, project)).join("") || `<p class="column-empty">No issues</p>`}
        </div>
      </section>`;
  }).join("");
}

export function renderList(container, issues, project) {
  const groups = STATUSES.map((status) => ({
    status,
    items: issues.filter((i) => i.status === status.id).sort(byPriorityThenRecent),
  })).filter((g) => g.items.length);

  container.innerHTML = groups.length ? groups.map(({ status, items }) => `
    <section class="list-group">
      <header class="list-head">
        <span class="status-dot status-${status.id}"></span>${status.label}
        <span class="count">${items.length}</span>
      </header>
      ${items.map((issue) => `
        <div class="list-row" data-number="${issue.number}" tabindex="0" role="button">
          ${priorityIcon(issue.priority)}
          <span class="issue-id">${esc(project.key)}-${issue.number}</span>
          <span class="list-title">${esc(issue.title)}</span>
          <span class="list-labels">${labelChips(issue.labels)}</span>
          <span class="muted list-time">${timeAgo(issue.updatedAt)}</span>
          ${avatar(issue.assigneeId, project.memberNames[issue.assigneeId] ?? "", "avatar-sm")}
        </div>`).join("")}
    </section>`).join("") : `<p class="empty">No issues match these filters.</p>`;
}

// Wires click/keyboard opening and drag-and-drop between columns. Call once.
export function bindBoardEvents({ board, list, onOpen, onMove }) {
  const open = (event) => {
    const el = event.target.closest("[data-number]");
    if (el) onOpen(Number(el.dataset.number));
  };
  for (const container of [board, list]) {
    container.addEventListener("click", open);
    container.addEventListener("keydown", (event) => {
      if (event.key === "Enter") open(event);
    });
  }

  board.addEventListener("dragstart", (event) => {
    const cardEl = event.target.closest(".card");
    if (!cardEl) return;
    event.dataTransfer.setData("text/plain", cardEl.dataset.number);
    event.dataTransfer.effectAllowed = "move";
    cardEl.classList.add("dragging");
  });
  board.addEventListener("dragend", (event) => {
    event.target.closest(".card")?.classList.remove("dragging");
    board.querySelectorAll(".drop-target").forEach((c) => c.classList.remove("drop-target"));
  });
  board.addEventListener("dragover", (event) => {
    const column = event.target.closest(".column");
    if (!column) return;
    event.preventDefault();
    board.querySelectorAll(".drop-target").forEach((c) => c !== column && c.classList.remove("drop-target"));
    column.classList.add("drop-target");
  });
  board.addEventListener("drop", (event) => {
    const column = event.target.closest(".column");
    if (!column) return;
    event.preventDefault();
    column.classList.remove("drop-target");
    onMove(Number(event.dataTransfer.getData("text/plain")), column.dataset.status);
  });
}
