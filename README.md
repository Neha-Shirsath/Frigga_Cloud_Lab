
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

On startup, the client validates a stored JWT with `GET /api/auth/me` before rendering protected pages. A 401 from an authenticated API request clears the stored session and returns the user to login; an invalid password response from the public login endpoint remains a normal form error. Access tokens expire after seven days and users must sign in again; there is no refresh-token flow.

### Backend

- User registration with bcrypt password hashing and JWT login.
- Team and membership APIs with owner authorization.
- Team-scoped task management and assignment.
- Team-scoped comment API with author/owner permissions.
- Notification API and best-effort notifications for task assignments/updates, new comments, and team member additions.
- Health endpoint at `GET /api/health`.

Registration is limited to 5 requests per client IP per hour, and login is limited to 10 requests per client IP per 15 minutes. Exceeded limits return HTTP 429 with a `Retry-After` header. Counters are stored in process memory, so they reset when the server restarts and are not shared across multiple server instances. When running behind a reverse proxy, configure Express `trust proxy` for the known proxy topology so client IPs are identified correctly; do not blindly trust forwarded headers.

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

## Dashboard summary

The authenticated dashboard loads its data with one summary request instead of listing task pages separately for each team:

```text
GET /api/dashboard/summary
Authorization: Bearer <JWT>
```

The server derives the user ID from authenticated middleware and includes only teams the user owns or belongs to. The response includes `totalTeams`, `totalTasks`, the `pendingTasks`, `inProgressTasks`, and `completedTasks` counts, team names and member counts, and up to five most recently updated tasks. Recent task entries contain only the fields used by the dashboard: ID, title, team ID, status, due date, update time, and assignee ID/name when assigned. No client-supplied user ID is used for authorization.

```json
{
  "success": true,
  "summary": {
    "totalTeams": 1,
    "totalTasks": 3,
    "pendingTasks": 1,
    "inProgressTasks": 1,
    "completedTasks": 1,
    "teams": [{ "_id": "team-id", "name": "Design", "memberCount": 4 }],
    "recentTasks": []
  }
}
```

## Authorization model

Protected API requests use the authenticated user ID from the JWT middleware. Team access is based on the `Team.owner` and `Team.members` relationships; client-supplied role, owner, creator, author, team, or task fields do not grant access. Registration always creates a `member`. The User schema retains `member`, `admin`, and `owner` values, but the application has no global administrator operation: those account-level labels do not bypass team ownership or membership checks.

| Action | Team owner | Current team member | Non-member |
| --- | --- | --- | --- |
| Read team, tasks, comments, or dashboard summary | Allowed | Allowed | Denied |
| Update or delete a team; add or remove a member | Allowed | Denied | Denied |
| Create, edit, or assign a task | Allowed | Allowed; assignee must belong to the team | Denied |
| Delete a task | Allowed | Allowed only for its creator | Denied |
| Create a comment | Allowed | Allowed | Denied |
| Edit a comment | Only if the owner is its author | Only if the member is its author | Denied |
| Delete a comment | Allowed | Allowed only for its author | Denied |

Team creation is available to any authenticated account; the server makes that account the new team's owner. Removing the owner is prohibited. Task deletion requires current team access as well as creator or owner permission, so a former member cannot delete a task after removal. The Teams page already hides team-management controls from non-owners. Task-list delete controls are still visible to some members who cannot delete a particular task; the API rejects those requests, and aligning task-action visibility is the separate Module 8 UI task.

## Task and comment pagination

Task and comment list endpoints paginate in MongoDB using `page` (default `1`) and `limit` (default `20`, maximum `100`). Both return `data` and the metadata `currentPage`, `totalPages`, `totalItems`, `limit`, `hasNextPage`, and `hasPreviousPage`. Invalid pages, limits, filters, sort fields, and sort orders return HTTP 400. Listing tasks still requires team membership, and listing comments still requires access to the task's team.

Tasks support `status` (`todo`, `in-progress`, `completed`), `priority` (`low`, `medium`, `high`), `assignedTo` (a user ID or `unassigned`), `createdBy` (a user ID), `dueAfter`/`dueBefore` (date strings), and `search` (title or description). Allowed sort fields are `createdAt`, `updatedAt`, `dueDate`, `title`, `status`, and `priority`; `sortOrder` is `asc` or `desc` (default: `createdAt` descending).

```text
GET /api/teams/<teamId>/tasks?page=2&limit=20&status=in-progress&sortBy=dueDate&sortOrder=asc
```

Comments support `authorId` (a user ID), `createdAfter`/`createdBefore` (date strings), and `search` (comment content). Allowed sort fields are `createdAt`, `updatedAt`, and `content`; `sortOrder` is `asc` or `desc` (default: `createdAt` ascending).

```text
GET /api/tasks/<taskId>/comments?page=1&limit=20&search=release&sortBy=createdAt&sortOrder=desc
```

Example response:

```json
{
  "success": true,
  "data": [],
  "currentPage": 1,
  "totalPages": 0,
  "totalItems": 0,
  "limit": 20,
  "hasNextPage": false,
  "hasPreviousPage": false
}
```

For compatibility, requests to either list endpoint with no query parameters also include the legacy `tasks` or `comments` array, respectively. That alias contains only the default first page; clients should use `data` and the pagination metadata for complete listings.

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
    ├── controllers/          # Request handlers, including dashboard summary
    ├── middleware/           # JWT authentication
    ├── models/               # Mongoose schemas
    ├── routes/               # Health, auth, dashboard, team, task, comment, notification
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

Copy `server/.env.example` to `server/.env`. The backend uses these environment variables:

```dotenv
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173
MONGO_URI=mongodb://127.0.0.1:27017/teamsync
JWT_SECRET=replace-with-a-random-64-character-hex-value
```

`MONGO_URI` and `JWT_SECRET` are required. `NODE_ENV` accepts `development`, `test`, or `production` and defaults to `development`. The MongoDB example uses a local MongoDB instance; replace it with a private `mongodb://` or `mongodb+srv://` URI when using another deployment. `JWT_SECRET` must be at least 32 bytes in development and test. In production, set `NODE_ENV=production` and use a 64-character hexadecimal secret generated from 32 random bytes, for example:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

The example JWT value is intentionally a placeholder and is rejected at startup. `PORT` and `CLIENT_URL` are optional; they default to `5000` and `http://localhost:5173`. `CLIENT_URL` must be an origin without a path. Startup validates configuration before connecting or listening, and MongoDB errors are logged without printing connection strings or secret values.

Put real settings only in the ignored `server/.env`; never commit that file. The repository `.gitignore` excludes `.env` files while allowing `.env.example`.

The frontend example is `client/.env.example`:

```dotenv
VITE_API_URL=/api
```

`VITE_API_URL` is optional and defaults to `/api`, which uses the Vite development proxy to reach `http://localhost:5000`. For production, configure the API URL or a same-origin reverse proxy as appropriate.

## Install

From the repository root, install each project independently:

```powershell
cd .\server
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env } else { Write-Output ".env exists; leaving it unchanged." }
```

Edit `server/.env` with a reachable MongoDB URI and generate a valid `JWT_SECRET` using the command above, then install the client:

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

```powershell
# In server\
npm test
```

The committed backend test suite covers authentication and privilege-escalation attempts, team/task/comment authorization, environment validation, dashboard summaries, and task/comment pagination using stubbed models, so it does not require MongoDB.

## Testing performed

- Frontend ESLint and production build both passed.
- Backend JavaScript syntax checks pass.
- The live health endpoint returned HTTP 200.
- A live MongoDB-backed API workflow passed 74 checks, covering registration/login and bcrypt persistence, JWT protection, team and member CRUD, task CRUD and assignment authorization, comments, notifications, safe populated profiles, and expected validation/authorization failures. Temporary test records were removed afterward.
- A separate MongoDB-backed deletion test passed 16 checks, verifying transactional cleanup of task comments/task notifications and team tasks/comments/notifications. Temporary test records were removed afterward.
- Additional live regression checks passed for route-level authentication and JSON errors (8 checks), valid API routing with real MongoDB writes (18 checks), and atomically unassigning a removed member's tasks (17 checks).
- Browser smoke tests against the running Vite frontend and live API registered and logged in temporary users, created and deleted a team, created a task, posted a comment, and confirmed dashboard counts reflected API data. The temporary accounts and related records were removed afterward.

The API and browser workflows above were run directly and are not represented as automated tests. The committed backend test suite can be run with `npm test` from `server\`; it covers authentication and privilege escalation, team/task/comment authorization, environment validation, dashboard summaries, and task/comment pagination using stubbed models, but does not replace MongoDB integration or browser end-to-end tests.

## API endpoint summary

All protected endpoints require `Authorization: Bearer <JWT>`. JSON requests use `Content-Type: application/json`.

| Area | Method | Endpoint | Access / purpose |
| --- | --- | --- | --- |
| Health | GET | `/api/health` | API status |
| Auth | POST | `/api/auth/register` | Register with `name`, `email`, and `password` |
| Auth | POST | `/api/auth/login` | Sign in with `email` and `password`; returns a JWT |
| Auth | GET | `/api/auth/me` | Current authenticated profile |
| Dashboard | GET | `/api/dashboard/summary` | Authenticated team/task counts and recently updated tasks |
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
- Task-list delete controls may be visible to members who are not permitted to delete a particular task; the backend remains authoritative and returns 403.
- There is no separate project model or Kanban board in the current implementation.
- There are no automated MongoDB-backed integration or browser end-to-end tests; the current backend tests use stubbed models.
- The production dependency audit found no advisories; the full backend audit reports two moderate `minimatch` findings through the development-only `nodemon` dependency.
