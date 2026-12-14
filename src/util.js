// Constants and small helpers shared by both pages.

export const STATUSES = [
  { id: "backlog", label: "Backlog" },
  { id: "todo", label: "Todo" },
  { id: "in_progress", label: "In Progress" },
  { id: "in_review", label: "In Review" },
  { id: "done", label: "Done" },
];
export const statusLabel = (id) => STATUSES.find((s) => s.id === id)?.label ?? id;

// Lower number = more important, except 0 which means "not set".
export const PRIORITIES = [
  { id: 1, label: "Urgent" },
  { id: 2, label: "High" },
  { id: 3, label: "Medium" },
  { id: 4, label: "Low" },
  { id: 0, label: "No priority" },
];
export const priorityLabel = (id) => PRIORITIES.find((p) => p.id === id)?.label ?? "";
export const prioritySortKey = (p) => (p === 0 ? 5 : p);

export const LABELS = ["bug", "feature", "improvement", "docs"];

export function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export const millis = (ts) => (ts && typeof ts.toMillis === "function" ? ts.toMillis() : Date.now());

export function timeAgo(ts) {
  const minutes = Math.round((Date.now() - millis(ts)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(millis(ts)).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function initials(name = "?") {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

// Same person always gets the same avatar colour.
export function avatarHue(text = "") {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

export function avatar(uid, name, size = "") {
  if (!uid) return `<span class="avatar avatar-empty ${size}" title="Unassigned"></span>`;
  return `<span class="avatar ${size}" style="--hue:${avatarHue(uid)}" title="${esc(name)}">${esc(initials(name))}</span>`;
}

// Four bars that fill up with priority; urgent gets its own mark.
export function priorityIcon(priority) {
  if (priority === 1) return `<span class="prio prio-urgent" title="Urgent">!</span>`;
  const filled = priority === 0 ? 0 : 5 - priority; // high=3, medium=2, low=1
  const bars = [1, 2, 3].map((i) => `<i class="${i <= filled ? "on" : ""}"></i>`).join("");
  return `<span class="prio" title="${priorityLabel(priority)}">${bars}</span>`;
}

const ERRORS = {
  "auth/invalid-credential": "Email or password is incorrect.",
  "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
  "auth/weak-password": "Choose a stronger password (at least 8 characters).",
  "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
  "auth/network-request-failed": "Network error. Check your connection.",
  "auth/account-exists-with-different-credential": "This email already uses a password. Sign in with email and password instead.",
  "auth/unauthorized-domain": "Google sign-in isn't allowed on this domain yet. Add it in Firebase → Authentication → Settings.",
  "permission-denied": "You don't have permission to do that.",
  "squash/bad-code": "No project uses that code. Check it and try again.",
};

export function friendlyError(error) {
  console.error(error);
  return ERRORS[error?.code] || "Something went wrong. Please try again.";
}

let toastTimer;
export function toast(message, kind = "info") {
  const box = document.querySelector("#toast");
  box.textContent = message;
  box.dataset.kind = kind;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 3200);
}
