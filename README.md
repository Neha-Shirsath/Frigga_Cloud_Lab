
# TeamSync

TeamSync is a MERN team collaboration platform for organizing teams and their tasks. It includes a React web client and an Express API backed by MongoDB.

## Features

### Frontend

- Register and sign in with email and password.
- Protected routes using JWT bearer authentication.
- Workspace dashboard with team and task counts calculated from API data.
- Create, view, update, delete, and manage members of teams.
- Create, view, update, assign, and delete team tasks.
- View task details and list or add task comments.
- Responsive layouts, loading indicators, empty states, and API error messages.

The browser stores the JWT in `sessionStorage` and clears it when the user signs out. Browser storage is accessible to JavaScript and is not an XSS-proof token store.

### Backend

- User registration with bcrypt password hashing and JWT login.
- Team and membership APIs with owner authorization.
- Team-scoped task management and assignment.
- Team-scoped comment API with author/owner permissions.
- Notification API and best-effort notifications for task assignments/updates, new comments, and team member additions.
- Health endpoint at `GET /api/health`.

The notification API is backend-only; the current frontend does not have a notification screen.

## Technologies

- **Frontend:** React, Vite, Tailwind CSS, React Router, Axios, Lucide React
- **Backend:** Node.js, Express, CommonJS
- **Database:** MongoDB, Mongoose
- **Authentication:** JWT and bcryptjs

## Architecture

```mermaid
flowchart LR
    Browser["React SPA<br/>React Router and Tailwind CSS"]
    ClientAPI["Axios API client<br/>JWT bearer interceptor"]
    Vite["Vite development proxy<br/>localhost:5173 to localhost:5000"]
    Express["Node.js and Express<br/>routes, auth middleware, controllers"]
    Mongoose["Mongoose models"]
    Mongo[("MongoDB")]

    Browser --> ClientAPI
    ClientAPI -->|"/api"| Vite
    Vite --> Express
    Express --> Mongoose
    Mongoose --> Mongo
```

The API connects to MongoDB before it starts listening. The Vite proxy is for local development; a production deployment would need an API URL or reverse proxy configured for its hosting environment. No deployment is configured by this repository.

## Project structure

```text
TeamSync/
├── .gitignore
├── .postman/                 # Postman workspace metadata
├── README.md
├── client/
│   ├── package.json
│   ├── package-lock.json
│   ├── .env.example
│   ├── vite.config.js
│   └── src/
│       ├── components/       # AppShell, TaskForm, shared UI
│       ├── context/          # AuthContext
│       ├── pages/            # Login, register, dashboard, teams, tasks, details
│       ├── services/         # Axios API client and JWT interceptor
│       ├── utils/            # Formatting and response helpers
│       ├── App.css
│       ├── App.jsx           # Application routes
│       ├── index.css
│       └── main.jsx          # React entry point
├── postman/                  # API request collection and workspace globals
└── server/
    ├── package.json
    ├── package-lock.json
    ├── .env.example
    ├── config/               # MongoDB connection
    ├── controllers/          # Request handlers
    ├── middleware/           # JWT authentication
    ├── models/               # Mongoose schemas
    ├── routes/               # Health, auth, team, task, comment, notification
    ├── services/             # Notification helper service
    ├── utils/                # Shared ObjectId validation
    ├── app.js                # Middleware and route mounting
    └── server.js             # Environment loading and startup
```

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- A reachable MongoDB database

## Environment configuration

Copy `server/.env.example` to `server/.env` and replace the placeholders with your own settings:

```dotenv
PORT=5000
CLIENT_URL=http://localhost:5173
MONGO_URI=mongodb+srv://<username>:<password>@<cluster-host>/<database>?retryWrites=true&w=majority
JWT_SECRET=replace-with-a-long-random-secret
```

These are placeholders. Put real settings only in the ignored `server/.env`; never commit that file. The repository `.gitignore` excludes `.env` files.

The frontend example is `client/.env.example`:

```dotenv
VITE_API_URL=/api
```

The `/api` value uses the Vite proxy to reach `http://localhost:5000`. The app also defaults to `/api` when this variable is omitted.

## Install

From the repository root, install each project independently:

```powershell
cd .\server
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env } else { Write-Output ".env exists; leaving it unchanged." }
```

Edit `server/.env` with valid local MongoDB settings, then install the client:

```powershell
cd ..\client
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env } else { Write-Output ".env exists; leaving it unchanged." }
```

If a `.env` already exists, preserve it and do not overwrite it with the example. The client `.env` is optional for local development because `/api` is the default.

## Run locally

Open two terminals from the repository root.

Backend:

```powershell
cd .\server
npm run dev
```

Frontend:

```powershell
cd .\client
npm run dev
```

Open the Vite URL printed in the client terminal, normally `http://localhost:5173`. The API health check is `http://localhost:5000/api/health`.

To run the backend without nodemon:

```powershell
cd .\server
npm start
```

## Validation commands

Run from the relevant project directory:

```powershell
# In client\
npm run lint
npm run build
```

```powershell
# In server\; syntax-check all backend JavaScript outside node_modules
Get-ChildItem -Recurse -Filter '*.js' |
  Where-Object { $_.FullName -notmatch '\\node_modules\\' } |
  ForEach-Object {
    node --check $_.FullName
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
```

The backend package does not currently define an automated test script.

## Testing performed

- Frontend ESLint and production build both passed.
- `node --check` passed for all 21 backend JavaScript files.
- The live health endpoint returned HTTP 200.
- A live MongoDB-backed API workflow passed 74 checks, covering registration/login and bcrypt persistence, JWT protection, team and member CRUD, task CRUD and assignment authorization, comments, notifications, safe populated profiles, and expected validation/authorization failures. Temporary test records were removed afterward.
- A separate MongoDB-backed deletion test passed 16 checks, verifying transactional cleanup of task comments/task notifications and team tasks/comments/notifications. Temporary test records were removed afterward.
- Additional live regression checks passed for route-level authentication and JSON errors (8 checks), valid API routing with real MongoDB writes (18 checks), and atomically unassigning a removed member's tasks (17 checks).
- Browser smoke tests against the running Vite frontend and live API registered and logged in temporary users, created and deleted a team, created a task, posted a comment, and confirmed dashboard counts reflected API data. The temporary accounts and related records were removed afterward.

These API and browser checks were run directly for this verification; they are not a committed automated test suite.

## API endpoint summary

All protected endpoints require `Authorization: Bearer <JWT>`. JSON requests use `Content-Type: application/json`.

| Area | Method | Endpoint | Access / purpose |
| --- | --- | --- | --- |
| Health | GET | `/api/health` | API status |
| Auth | POST | `/api/auth/register` | Register with `name`, `email`, and `password` |
| Auth | POST | `/api/auth/login` | Sign in with `email` and `password`; returns a JWT |
| Auth | GET | `/api/auth/me` | Current authenticated profile |
| Teams | GET, POST | `/api/teams` | List accessible teams; create a team |
| Teams | GET, PATCH, DELETE | `/api/teams/:teamId` | View, update, or delete a team |
| Teams | POST | `/api/teams/:teamId/members` | Add a member using `{ "userId": "..." }` |
| Teams | DELETE | `/api/teams/:teamId/members/:memberId` | Remove a member |
| Tasks | GET, POST | `/api/teams/:teamId/tasks` | List or create tasks in a team |
| Tasks | GET, PATCH, DELETE | `/api/tasks/:taskId` | View, update, or delete a task |
| Tasks | PATCH | `/api/tasks/:taskId/assign` | Assign using `{ "assignedTo": "..." }` |
| Comments | GET, POST | `/api/tasks/:taskId/comments` | List or add comments |
| Comments | PATCH, DELETE | `/api/comments/:commentId` | Edit or delete a comment |
| Notifications | GET | `/api/notifications` | List the authenticated user's notifications; accepts `page` and `limit` |
| Notifications | GET | `/api/notifications/unread-count` | Get unread count |
| Notifications | PATCH | `/api/notifications/:notificationId/read` | Mark one notification as read |
| Notifications | PATCH | `/api/notifications/read-all` | Mark all notifications as read |
| Notifications | DELETE | `/api/notifications/:notificationId` | Delete a notification |

Task statuses are `todo`, `in-progress`, and `completed`; priorities are `low`, `medium`, and `high`. Team membership and resource ownership are checked by the API. Notification records are created internally by relevant workflows; there is no public create-notification endpoint.

Removing a team member atomically unassigns that member's tasks. Team deletion also deletes its tasks, comments, and notifications in a MongoDB transaction. Task deletion removes its comments and task-specific notifications.

## Screenshots

Screenshots are not included yet. Add current application screenshots and replace these placeholders before submission:

- Login and registration: _Screenshot placeholder_
- Dashboard: _Screenshot placeholder_
- Teams and member management: _Screenshot placeholder_
- Task list and task details: _Screenshot placeholder_

## AI development experience

Code0 was used as a development assistant alongside direct source inspection and live verification. Specific tasks completed with its help included:

1. Inspecting the existing repository and setting up the Vite client, Express server, environment examples, health endpoint, and local API proxy.
2. Implementing the CommonJS authentication, team, task, comment, and notification API layers, including Mongoose models, route registration, validation, and authorization.
3. Building the React login/register, dashboard, team, task, and task-detail pages with reusable components and an Axios JWT interceptor.
4. Debugging route registration and authorization behavior, then fixing JSON error responses, dependent-record deletion, and task assignment when a member is removed.
5. Running lint/build and backend syntax checks, plus live API/browser workflows against the configured MongoDB using temporary records that were cleaned up afterward.

Code0 helped with implementation and debugging; it did not substitute for checking the actual source or executing the verification steps.

## Known limitations

- No deployment or hosted service is configured.
- The frontend does not include a notifications page.
- The frontend comment section supports listing and adding comments; comment edit/delete are available through the API but are not exposed in the UI.
- Adding a team member requires that user's ID; there is no user search or email lookup endpoint.
- There is no separate project model or Kanban board in the current implementation.
- There is no committed automated backend or end-to-end test suite; repeatable tests should be added if the project is extended.
- The production dependency audit found no advisories; the full backend audit reports two moderate `minimatch` findings through the development-only `nodemon` dependency.
