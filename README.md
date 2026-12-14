# Squash: bug tracker for student teams

Squash is a small issue tracker for project teams. You create a project, share its join code with teammates, and track bugs and tasks on a live kanban board.

**Stack**

| Layer | Service | What it does |
|---|---|---|
| Frontend | **Netlify** | Builds the Vite app from GitHub and serves it on every push to `main` |
| Backend: auth | **Firebase Authentication** | Google sign-in and email/password accounts |
| Backend: database | **Cloud Firestore** | Projects, issues, comments and history, with real-time listeners |
| Backend: authorization | **Firestore Security Rules** (`firestore.rules`) | Server-side checks on every read/write |
| Version control | **Git + GitHub** | Source history; Netlify deploys from the repository |

## Features

- Sign in with Google, or with email and password
- Projects with a short key (`WEB`), so issues are numbered `WEB-1`, `WEB-2`, …
- Join a project with a 6-character code; no email invites needed
- Kanban board (Backlog → Todo → In Progress → In Review → Done) with drag and drop
- List view grouped by status
- Priority (Urgent/High/Medium/Low), labels (bug, feature, improvement, docs) and assignee
- Issue panel with inline editing, comments and an automatic activity log
- Live updates: changes made by teammates appear without refreshing
- Filters (text, assignee, priority, label) and shareable issue links (`#/<project>/<number>`)
- Keyboard shortcuts: `C` new issue, `/` filter, `Esc` close panel

## Data model (Firestore)

```
projects/{projectId}
    name, key, ownerId, memberIds[], memberNames{uid: name}, joinCode, issueCount, createdAt
  issues/{number}
      number, title, description, status, priority, labels[], assigneeId,
      createdBy, createdAt, updatedAt
    activity/{id}
        kind ('comment' | 'event'), body, authorId, authorName, createdAt
joinCodes/{code}
    projectId
```

Issue numbers come from `issueCount` and are assigned inside a **transaction**, so two people creating issues at the same moment never get the same number. The security rules also check this with `getAfter()`.

## What the security rules enforce

- Only project members can read or write a project's issues and comments.
- Anyone holding the join code can add **only themselves** to a project. They cannot add other people or change any other field.
- Issue numbers, authors and creation times cannot be edited.
- Status, priority, labels and assignee must be valid values, and the assignee must be a project member.
- Only the issue's creator or the project owner can delete an issue.
- Comments are append-only and can be deleted only by their author.
- Join codes can be looked up one at a time but never listed.

The tests in `tests/rules.test.js` cover these rules (run them with `npm run test:rules`).

## Project structure

```
squash/
├── index.html            # app shell: sidebar, board/list, dialogs
├── login.html            # sign in / create account
├── src/
│   ├── firebase-config.js  # Firebase web app settings
│   ├── firebase.js         # initialises Auth + Firestore (and emulators locally)
│   ├── data.js             # every Firestore read/write
│   ├── app.js              # routing, sidebar, dialogs, shortcuts
│   ├── board.js            # board and list rendering, drag and drop
│   ├── panel.js            # issue detail panel, comments, history
│   ├── login.js            # authentication page logic
│   ├── util.js             # constants and helpers
│   └── style.css
├── public/favicon.svg
├── firestore.rules       # backend authorization
├── firebase.json         # rules path + emulator ports
├── netlify.toml          # Netlify build + redirects + headers
├── tests/rules.test.js   # security rule tests
└── vite.config.js
```

## Running locally

```bash
npm install
npm run dev          # http://localhost:5173 (uses the real Firebase project)
```

To work offline against the Firebase emulators instead (requires Java 21+):

```bash
npm run emulators    # terminal 1
npm run dev:local    # terminal 2
```

## Deployment

1. **Firebase:** create a project, enable *Authentication → Email/Password*, create a *Firestore database*, register a web app, and paste its config into `src/firebase-config.js`. Then paste the contents of `firestore.rules` into *Firestore → Rules* and click Publish.
2. **GitHub:** push this repository to `main`.
3. **Netlify:** *Add new site → Import from Git → GitHub*, then pick the repository. `netlify.toml` already sets the build command (`npm run build`) and publish directory (`dist`).
4. **Firebase → Authentication → Settings → Authorized domains:** add the `*.netlify.app` domain.

After this, every `git push` to `main` makes Netlify rebuild and redeploy the site.
