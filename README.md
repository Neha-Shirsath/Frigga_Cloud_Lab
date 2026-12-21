
# TeamSync

TeamSync is a MERN team collaboration platform for organizing teams and their tasks. It includes a React web client and an Express API backed by MongoDB.

## Features

### Frontend

- Register and sign in with email and password.
- Verify a new email address and request a replacement verification email.
- Recover a forgotten password by email and change a password from account settings.
- Protected routes using JWT bearer authentication.
- Workspace dashboard with team and task counts calculated from API data.
- Create, view, update, and delete teams; search users, invite members, and transfer ownership.
- Review, accept, decline, and cancel pending team invitations.
- Create, view, update, assign, and delete team tasks.
- View task details and list, add, edit, or delete task comments.
- Responsive layouts, loading indicators, empty states, and API error messages.

The browser stores the JWT in `sessionStorage` and clears it when the user signs out. Browser storage is accessible to JavaScript and is not an XSS-proof token store.

On startup, the client validates a stored JWT with `GET /api/auth/me` before rendering protected pages. A 401 from an authenticated API request clears the stored session and returns the user to login; an invalid password response from the public login endpoint remains a normal form error. Access tokens expire after seven days and users must sign in again; there is no refresh-token flow.

### Backend

- User registration with bcrypt password hashing and JWT login.
- New accounts require single-use email verification before login.
- Password recovery using expiring, single-use reset tokens stored as hashes; password changes invalidate existing JWT sessions.
- Optional SMTP email delivery for password reset, verification, and team invitations.
- Team and membership APIs with owner authorization, expiring invitations, and transactional ownership transfer.
- Team-scoped task management and assignment.
- Team-scoped comment API: comment authors can edit or delete their comments, and team owners can also delete comments.
- Notification API and best-effort notifications for task assignments/updates, new comments, and team member additions.
- Health endpoint at `GET /api/health`.

Registration, verification-email requests, and password recovery requests are limited to 5 per client IP per hour. Login, password-reset, and email-verification token attempts are limited to 10 per client IP per 15 minutes. User searches are limited to 60 per client IP per minute; invitation creation is limited to 10 per client IP per hour; invitation accept/reject attempts are limited to 20 per client IP per 15 minutes. Exceeded limits return HTTP 429 with a `Retry-After` header. Counters are stored in process memory, so they reset when the server restarts and are not shared across multiple server instances. When running behind a reverse proxy, configure Express `trust proxy` for the known proxy topology so client IPs are identified correctly; do not blindly trust forwarded headers.

The notification API is backend-only; the current frontend does not have a notification screen.

## Technologies

- **Frontend:** React, Vite, Tailwind CSS, React Router, Axios, Lucide React; Vitest and Testing Library for component tests
- **Backend:** Node.js, Express, CommonJS, Nodemailer for optional SMTP delivery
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

The API connects to MongoDB before it starts listening. Transaction-dependent operations require a MongoDB replica set or supported sharded cluster; a standalone MongoDB server can connect successfully but cannot execute those operations. Local development should use a single-node replica set named `rs0`, initialized once with `mongosh --eval "rs.initiate()"`, and a connection URI containing `?replicaSet=rs0`. Configure an installed local `mongod` with the `rs0` replica-set name before starting it. MongoDB Atlas replica-set deployments are also supported. No MongoDB service is provisioned by this repository.

If a transaction-dependent request reaches a standalone or otherwise incompatible deployment, the API returns HTTP 503 with code `TRANSACTION_SUPPORT_REQUIRED`; it does not fall back to non-transactional writes. The Vite proxy is for local development; a production deployment would need an API URL or reverse proxy configured for its hosting environment. No application deployment is configured by this repository.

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
| Search users; create, list, or cancel team invitations | Allowed | Denied | Denied |
| Create, edit, or assign a task | Allowed | Allowed; assignee must belong to the team | Denied |
| Delete a task | Allowed | Allowed only for its creator | Denied |
| Create a comment | Allowed | Allowed | Denied |
| Edit a comment | Only if the owner is its author | Only if the member is its author | Denied |
| Delete a comment | Allowed | Allowed only for its author | Denied |

Team creation is available to any authenticated account; the server makes that account the new team's owner. Removing the owner is prohibited. Task deletion requires current team access as well as creator or owner permission, so a former member cannot delete a task after removal. The task list shows create, edit, and assignment controls only to current team members and owners; delete controls are limited to task creators and team owners. The backend remains authoritative and rejects requests if membership or ownership changes while the page is open.

## User search and team invitations

Team owners can search for active, email-verified (or legacy) accounts by partial name or email to invite them. Search is team-scoped, excludes the current owner and existing members, requires at least two characters, and paginates with a maximum page size of 20. The response exposes only user ID, name, and email. It is not a public directory: only the authenticated owner of the specified team can search. Team owners alone can create, list, and cancel invitations, matching the existing owner-only membership-management rules.

Invitations are addressed to the registered email, expire after seven days, and cannot be duplicated while pending. A random 32-byte token is sent using the existing SMTP configuration (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`); only its SHA-256 hash is stored in MongoDB, and terminal invitation states remove the hash. The link origin comes from `CLIENT_URL`, and the token stays in the URL fragment. A recipient must sign in to a verified account whose email matches the invitation; the matching account can accept or decline from the in-app invitation inbox. The API also validates a supplied link token. Acceptance adds membership and consumes the invitation in one MongoDB transaction. Team deletion removes its invitations in the same transaction as its other dependent data.

The frontend provides user search, invitation management in the team details dialog, and a pending invitation inbox at `/invitations`. Legacy owner-only `POST /api/teams/:teamId/members` remains available for compatibility; the frontend uses invitations instead.

Example search:

```text
GET /api/users/teams/<teamId>/search?q=alex&page=1&limit=20
```

The response contains `data` entries shaped as `{ "id": "...", "name": "...", "email": "..." }`, plus `currentPage`, `totalPages`, `totalItems`, and `limit`. Pending invitation responses contain invitation ID, team name (for recipient inbox entries), inviter name, status, and expiry time. Raw tokens are never returned by the API.

## Team ownership transfer

Only the current team owner can transfer ownership. The owner can retrieve eligible recipients with `GET /api/teams/:teamId/ownership-candidates`; the endpoint returns only active team members with verified email (legacy accounts retain the User model's existing verified-by-default behavior), and only public ID/name/email fields.

Transfer ownership with `PATCH /api/teams/:teamId/ownership` and `{ "newOwnerId": "...", "confirmation": true }`. Confirmation must be explicitly true, and the selected user must still be a verified, active member when the transaction runs. Self-transfer, non-members, unverified accounts, and non-owner requests are rejected. The operation atomically changes `Team.owner` and ensures the previous owner remains in `Team.members`; the new owner remains a member as well.

Team permissions are derived from `Team.owner` and membership, not the account-wide `User.role`. Therefore, transfer does not change either account's global role: the new owner receives owner permissions for this team, while the previous owner retains regular member permissions. Ownership transfer requires MongoDB transaction support; standalone deployments receive HTTP 503 with `TRANSACTION_SUPPORT_REQUIRED`. The updated team is returned so the frontend can immediately refresh its local owner controls. There is no cross-user real-time push; another user's already-open page reflects the transfer after its next refresh.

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

Comment content is trimmed, must not be empty, and is limited to 2,000 characters. Authenticated team members can create and list comments for accessible tasks. Only the original author can edit a comment; the original author or current team owner can delete one. Both mutation endpoints validate access through the comment's task and team, and reject comments whose stored team does not match the task's current team. The task discussion UI exposes only the actions allowed for the current user, edits inline, and asks for confirmation before deleting.

```text
PATCH  /api/comments/<commentId>   { "content": "Updated comment" }
DELETE /api/comments/<commentId>
```

Editing and deleting comments do not generate notifications. Existing new-comment notifications remain unchanged; they link to the related task, so deleting a comment does not leave a notification pointing to a removed comment.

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
│       ├── pages/            # Login, register, dashboard, teams, invitations, tasks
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
    ├── controllers/          # Auth, user search, invitations, team, task, and dashboard handlers
    ├── middleware/           # JWT authentication
    ├── models/               # User, team, invitation, task, comment, notification schemas
    ├── routes/               # Health, auth, dashboard, user, invitation, team, task, comment, notification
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
MONGO_URI=mongodb://127.0.0.1:27017/teamsync?replicaSet=rs0
JWT_SECRET=replace-with-a-random-64-character-hex-value
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
EMAIL_FROM=
```

`MONGO_URI` and `JWT_SECRET` are required. `NODE_ENV` accepts `development`, `test`, or `production` and defaults to `development`. The local MongoDB example uses a single-node replica set named `rs0`; replace it with a private replica-set or supported sharded-cluster `mongodb://` or `mongodb+srv://` URI when using another deployment. `JWT_SECRET` must be at least 32 bytes in development and test. In production, set `NODE_ENV=production` and use a 64-character hexadecimal secret generated from 32 random bytes, for example:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

The example JWT value is intentionally a placeholder and is rejected at startup. `PORT` and `CLIENT_URL` are optional; they default to `5000` and `http://localhost:5173`. `CLIENT_URL` must be an origin without a path. Startup validates configuration before connecting or listening, and MongoDB errors are logged without printing connection strings or secret values.

Password recovery, verification, and team invitation email delivery are optional for local development. Configure all of `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM` to enable them; `SMTP_PORT` defaults to `587`, and `SMTP_SECURE` defaults to `true` only when the port is `465`. If SMTP is not configured, the application starts normally, new registrations remain unverified, password/verification email requests return their documented generic responses, and team invitations return HTTP 503 without creating a pending invitation. Partial or invalid SMTP configuration is rejected during startup. Use credentials from a trusted SMTP server or local development mail catcher, and place real credentials only in the ignored `server/.env`.

Put real settings only in the ignored `server/.env`; never commit that file. The repository `.gitignore` excludes `.env` files while allowing `.env.example`.

## Password recovery and change

The login page links to a generic password-recovery form. Requests for registered and unregistered addresses return the same HTTP 202 response so the API does not reveal which emails have accounts. When SMTP is configured, a 32-byte cryptographically random token is sent in a reset link; only its SHA-256 hash is stored, and it expires after 30 minutes. The token is consumed atomically and cannot be reused. Reset links carry the token in the URL fragment so it is not sent in the initial HTTP request. Password reset and authenticated password change require at least eight characters, hash passwords with the existing bcrypt approach, and invalidate existing sessions. Users must sign in again after changing or resetting a password.

| Method | Endpoint | Access / purpose |
| --- | --- | --- |
| POST | `/api/auth/forgot-password` | Public; accepts `{ "email": "..." }`, returns a generic response |
| POST | `/api/auth/reset-password` | Public; accepts `{ "token": "...", "newPassword": "..." }` |
| PATCH | `/api/auth/change-password` | Authenticated; accepts `{ "currentPassword": "...", "newPassword": "..." }` |

Use the Forgot Password link to request a reset email, then open its link to set a new password. Authenticated users can change their password from **Settings**. SMTP credentials and reset tokens are never returned by the API or written to application logs. If email delivery fails, the response remains generic and the newly created token is removed.

## Email verification

New registrations are created with `emailVerified: false`. If SMTP is configured, TeamSync sends a verification link containing a cryptographically random token; the database stores only its SHA-256 hash, and the token expires after 24 hours. Verification consumes the token atomically. Resending replaces the previous token, and verified accounts are not sent further verification links. Verification tokens are placed in the URL fragment and removed from the address bar before the API call.

Login is allowed only after a correct password is supplied and the account is verified. An unverified account receives HTTP 403 with code `EMAIL_NOT_VERIFIED`; the login page offers a resend action. Registration and resend responses are generic to avoid revealing whether an email already has an account. SMTP delivery failures leave the account unverified and do not expose tokens or mail credentials. Accounts that existed before this feature are treated as verified for backward compatibility; new registrations explicitly start unverified.

| Method | Endpoint | Access / purpose |
| --- | --- | --- |
| POST | `/api/auth/verify-email` | Public; accepts `{ "token": "..." }` |
| POST | `/api/auth/resend-verification` | Public; accepts `{ "email": "..." }`, returns a generic response |

After registering, open the verification email and then sign in. If the email does not arrive, use the login form with the correct account credentials and select **Resend verification email**. The same SMTP settings documented above are used for both verification and password recovery.

## MongoDB transaction requirements

Transactions are used for these integrity-sensitive operations:

- `DELETE /api/teams/:teamId` removes the team and its tasks, comments, and notifications together.
- `DELETE /api/teams/:teamId/members/:memberId` removes the member and unassigns their tasks together.
- `DELETE /api/tasks/:taskId` removes the task and its comments and task notifications together.

The controllers use Mongoose `session.withTransaction()`, which commits on success and aborts on failure; each session is ended in a `finally` block. The transaction callbacks contain database operations only, so driver retries do not repeat external side effects. These operations intentionally do not fall back to separate writes. On unsupported deployments they return HTTP 503 with `TRANSACTION_SUPPORT_REQUIRED`. Other notification creation is best-effort and does not roll back its primary team/task/comment operation.

For a local standalone `mongod`, configure replica-set name `rs0` (for example, launch it with `--replSet rs0`) and initialize it once with `mongosh --eval "rs.initiate()"`. Keep `?replicaSet=rs0` in `MONGO_URI`. A standalone server without this configuration can serve normal non-transactional APIs, but the three operations above will fail explicitly.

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

Run the backend and frontend automated suites from their respective directories:

```powershell
Set-Location server
npm test
```

```powershell
Set-Location client
npm test
npm run lint
npm run build
```

The backend tests use `node:test` and send HTTP requests to an ephemeral local Express server. Unit/API tests stub Mongoose model methods and do not require MongoDB. Frontend component tests use Vitest, jsdom, and React Testing Library; they cover authentication forms, verification and resend, session expiry, password recovery/change, protected routes, dashboard summaries and empty/error/loading states, and task CRUD controls, permissions, pagination, filtering, and API errors.

The optional MongoDB integration workflow executes actual model queries, aggregation, transaction rollback, task/team deletion, and member removal with task unassignment. It is skipped unless `MONGODB_TEST_URI` is explicitly set, and it refuses any database name other than `teamsync_test`. The deployment must support transactions (a replica set or `mongos`):

```powershell
Set-Location server
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27017/teamsync_test?replicaSet=rs0'
npm run test:integration
Remove-Item Env:MONGODB_TEST_URI
```

Use only a dedicated test database for this variable; integration records are cleaned up after each run. Tests never fall back to `MONGO_URI` or production configuration. The integration test checks the deployment topology before exercising transactions.

```powershell
# In server\; syntax-check all backend JavaScript outside node_modules
Get-ChildItem -Recurse -Filter '*.js' |
  Where-Object { $_.FullName -notmatch '\\node_modules\\' } |
  ForEach-Object {
    node --check $_.FullName
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
```

## Testing performed

- Backend unit/API suite: 43 passed; optional real-MongoDB integration test skipped because `MONGODB_TEST_URI` was not configured.
- Frontend component suite: 33 passed, including team search, invitations, and ownership-transfer UI tests.
- Frontend ESLint and production build both passed.
- Backend JavaScript syntax checks pass.
- The live health endpoint returned HTTP 200.
- A live MongoDB-backed API workflow passed 74 checks, covering registration/login and bcrypt persistence, JWT protection, team and member CRUD, task CRUD and assignment authorization, comments, notifications, safe populated profiles, and expected validation/authorization failures. Temporary test records were removed afterward.
- A separate MongoDB-backed deletion test passed 16 checks, verifying transactional cleanup of task comments/task notifications and team tasks/comments/notifications. Temporary test records were removed afterward.
- Additional live regression checks passed for route-level authentication and JSON errors (8 checks), valid API routing with real MongoDB writes (18 checks), and atomically unassigning a removed member's tasks (17 checks).
- Browser smoke tests against the running Vite frontend and live API registered and logged in temporary users, created and deleted a team, created a task, posted a comment, and confirmed dashboard counts reflected API data. The temporary accounts and related records were removed afterward.

The historical live API and browser workflows above were run directly and are not represented as automated tests. Invitation and ownership-transfer controller tests use mocked models; SMTP was mocked for invitation delivery tests. Neither the updated real-MongoDB integration workflow nor live SMTP delivery was run in this environment. The opt-in MongoDB test is the only committed test that exercises real queries and transactions; it was not run in this environment. The frontend suite is component-level and does not replace browser end-to-end testing.

## API endpoint summary

All protected endpoints require `Authorization: Bearer <JWT>`. JSON requests use `Content-Type: application/json`.

| Area | Method | Endpoint | Access / purpose |
| --- | --- | --- | --- |
| Health | GET | `/api/health` | API status |
| Auth | POST | `/api/auth/register` | Request registration with `name`, `email`, and `password`; returns a generic verification response |
| Auth | POST | `/api/auth/login` | Sign in with `email` and `password`; returns a JWT |
| Auth | POST | `/api/auth/forgot-password` | Request a generic password reset response by email |
| Auth | POST | `/api/auth/reset-password` | Consume a reset token and set a new password |
| Auth | PATCH | `/api/auth/change-password` | Change password with the current password; requires authentication |
| Auth | POST | `/api/auth/verify-email` | Verify an account using a single-use token |
| Auth | POST | `/api/auth/resend-verification` | Request verification instructions with a generic response |
| Auth | GET | `/api/auth/me` | Current authenticated profile |
| Dashboard | GET | `/api/dashboard/summary` | Authenticated team/task counts and recently updated tasks |
| Teams | GET, POST | `/api/teams` | List accessible teams; create a team |
| Teams | GET, PATCH, DELETE | `/api/teams/:teamId` | View, update, or delete a team |
| Teams | POST | `/api/teams/:teamId/members` | Add a member using `{ "userId": "..." }` |
| Teams | DELETE | `/api/teams/:teamId/members/:memberId` | Remove a member |
| Team ownership | GET | `/api/teams/:teamId/ownership-candidates` | Owner-only list of active, verified team members eligible to own this team |
| Team ownership | PATCH | `/api/teams/:teamId/ownership` | Owner-only transfer using `{ "newOwnerId": "...", "confirmation": true }`; requires transaction support |
| Users | GET | `/api/users/teams/:teamId/search?q=<text>&page=1&limit=20` | Owner-only search for eligible invitees; returns paginated public profile fields |
| Team invitations | GET, POST | `/api/teams/:teamId/invitations` | Owner lists pending invitations or invites a registered user's `{ "email": "..." }` |
| Team invitations | DELETE | `/api/teams/:teamId/invitations/:invitationId` | Owner cancels a pending invitation |
| Invitations | GET | `/api/invitations` | List invitations addressed to the authenticated verified email |
| Invitations | GET | `/api/invitations/:invitationId` | View status as the invited recipient or owning team owner |
| Invitations | POST | `/api/invitations/:invitationId/accept` | Accept an invitation as the verified recipient; optional `{ "token": "..." }` |
| Invitations | POST | `/api/invitations/:invitationId/reject` | Decline an invitation as the verified recipient; optional `{ "token": "..." }` |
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

Removing a team member atomically unassigns that member's tasks. Team deletion also deletes its tasks, comments, invitations, and notifications in a MongoDB transaction. Task deletion removes its comments and task-specific notifications.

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
- Partial name/email user search uses case-insensitive regular expressions; without a text/prefix search model, it can become collection-scan-heavy as the user directory grows.
- There is no separate project model or Kanban board in the current implementation.
- The real-MongoDB integration test is opt-in and was not run in this environment; the default backend suite uses stubbed models. There are no automated browser end-to-end tests.
- The production dependency audit found no advisories; the full backend audit reports two moderate `minimatch` findings through the development-only `nodemon` dependency.
