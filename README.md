## Project name and description
## Project Name: TeamSync – Team Collaboration Platform

TeamSync is a web-based team collaboration and project management platform designed to help teams organize their work in one place. It allows users to create workspaces, manage team members, create projects, assign tasks, track progress, and communicate important updates.

The platform provides a centralized dashboard, Kanban task board, notifications, and activity tracking to improve team coordination, productivity, and project visibility.

## Features and functionality
### Feature	                                     Description
User Authentication	                       Secure registration, login, logout, and protected routes.
Workspace Management	               Create, update, and manage multiple workspaces.
Team Management	                               Invite members and manage roles such as Owner, Admin, and Member.
Project Management	                       Create projects, set deadlines, and monitor project progress.
Task Management	                               Create, assign, update, and delete tasks with priorities and due dates.
Kanban Board	                                       Organize tasks into To Do, In Progress, In Review,Completed
Dashboard	                                        Display workspace, project, task, and progress statistics.
Announcements	                                Share important updates with workspace members.
Notifications	                                        Notify users about task assignments and important updates.
Activity Timeline	                               Track important actions performed within a workspace.

*Technologies used.

*Application architecture (if applicable).

*Setup and installation instructions.

*Instructions to run the application.

*Screenshots or a short demonstration.

*AI development experience – explain how you used Code0.

## Module 1: Project setup

The repository is organized as two independent npm projects:

- `client/` contains the React + Vite frontend. Tailwind CSS is integrated through its Vite plugin.
- `server/` contains the Express API, with `app.js` for middleware/routes and `server.js` as the startup entry point.
- `server/routes/health.routes.js` defines `GET /api/health`.
- `client/src/services/api.js` calls the health endpoint through Vite's `/api` development proxy.

### Prerequisites

- Node.js 20.19+ (or 22.12+) and npm
- MongoDB is not required for this setup step; the connection string is an example for later modules.

### Install dependencies

Run each command from the repository root:

```sh
cd .\client
npm install
cd ..\server
npm install
```

`npm install` installs the dependencies declared for that project and updates its lockfile.

### Environment files

Copy `client/.env.example` to `client/.env` and `server/.env.example` to `server/.env` if you want to customize the local defaults. The backend loads `PORT` and `CLIENT_URL`; the frontend uses `VITE_API_URL`. Keep `.env` files private and do not commit them. Vite proxies `/api` to `http://localhost:5000` during development.

### Run the applications

Open two terminals from the repository root.

Frontend:

```sh
cd .\client
npm run dev
```

Backend:

```sh
cd .\server
npm run dev
```

Open the Vite URL printed in the frontend terminal (normally `http://localhost:5173`). The page checks the backend connection. The API can also be checked at `http://localhost:5000/api/health`; it returns a JSON status and timestamp. Use `npm start` in `server\` to run the API without the development watcher.

