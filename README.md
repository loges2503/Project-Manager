# Project Manager Assistant — AI-Powered MERN & MCP Workspace

A multi-user project and task management web app built with the **MERN stack**, a stateless **MCP v2 (Streamable HTTP)** tool server, and an integrated **Google Gemini AI Assistant** that lets users list, search, create, and update tasks in natural language while strictly enforcing per-user permissions.

---

## Architecture

```mermaid
flowchart LR
    U[User Browser] -->|React 19 + Vite| C[client :5173]
    C -->|REST + JWT Bearer| S[Express 5 API :5000]
    S -->|Mongoose 9| DB[(MongoDB)]
    S -->|POST /api/chat| G[Google Gemini API]
    S -->|MCP Client + User JWT| M[MCP v2 Server :5001/mcp]
    M -->|Forwarded User JWT| S
```

**Why this architecture matters:**
- **Zero privilege bypass:** The MCP server is stateless and creates a fresh per-request server instance scoped strictly to the caller's `Authorization: Bearer <token>`. Every tool call forwards that JWT back to the Express API, so owner/member RBAC is enforced in one single place.
- **Safety by design:** There are intentionally **no delete tools** exposed on the MCP server. Destructive actions cannot be triggered by natural-language prompts.
- **Structured auditability:** `PATCH /api/tasks/:taskId` returns a `changes` array (`from → to`) so the AI chat renders clear field-level diff cards and keeps the task UI automatically synced.

---

## Key Features

- **Authentication & RBAC:** Register/login with `bcrypt` password hashing, stateless JWT auth (`requireAuth`), rate limiting on auth and chat routes, and project-level **Owner vs Member** permissions.
- **Projects & Members:** Create projects, invite registered users by email, and remove members (automatically clearing them as assignee on existing tasks via `Task.updateMany`).
- **Tasks, Search & Pagination:** Create/edit tasks with status (`todo`, `in_progress`, `done`), priority (`low`, `medium`, `high`), due dates, and assignees. Includes regex-safe keyword search (`escapeRegex`), compound MongoDB indexes, deterministic pagination (`page`, `limit`, `total`, `totalPages`, `hasNextPage`, `hasPrevPage`), and quick status updates.
- **MCP v2 Streamable HTTP Server (`mcp-server/`):** Exposes 5 Zod-validated tools over `/mcp` (`list_projects`, `list_members`, `search_tasks`, `create_task`, `update_task`). Supports both external MCP clients (e.g., MCP Inspector with Bearer header) and the built-in backend chat client.
- **AI Task Assistant (`client/` + `/api/chat`):** Paper Planner chat UI powered by Gemini function calling + the MCP client. Automatically forwards the logged-in user's JWT, displays tool-call badges, renders `before → after` change diff cards, and refreshes the task list whenever tasks change.
- **API Integration Tests:** End-to-end integration test suite using Node's built-in `node:test` runner covering auth, RBAC, task diff tracking, regex-safe search, pagination, cascade unassign on member removal, and chat guardrails.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 8, CSS (Paper Planner design system), Oxlint |
| **Backend API** | Node.js (ESM), Express 5, Mongoose 9, Zod 4, JWT, bcrypt |
| **Database** | MongoDB (indexed `User`, `Project`, and `Task` schemas) |
| **MCP Server** | `@modelcontextprotocol/server` v2, Streamable HTTP, Express 5, Zod 4 |
| **AI Integration** | `@google/genai` (Gemini), `@modelcontextprotocol/client` v2 |
| **Testing** | Node built-in `node:test` & `node:assert/strict` |

---

## Project Structure

```text
project_manager/
├── client/          # React 19 + Vite frontend (port 5173)
│   └── src/
│       ├── api/     # HTTP, auth, projects, tasks, and chat API helpers
│       └── components/
│           ├── AuthForm.jsx
│           ├── ChatPanel.jsx
│           ├── MembersPanel.jsx
│           ├── ProjectSidebar.jsx
│           ├── TaskForm.jsx
│           ├── TaskList.jsx
│           └── Workspace.jsx
├── server/          # Express 5 + MongoDB REST API & Gemini chat bridge (port 5000)
│   ├── src/
│   │   ├── app.js          # Exported Express app (shared by server & tests)
│   │   ├── index.js        # Env check, DB connect, HTTP server start
│   │   ├── middleware/     # JWT auth & rate limiter
│   │   ├── models/         # User, Project, Task Mongoose models
│   │   ├── routes/         # auth, projects, tasks, chat routes
│   │   ├── services/       # MCP v2 client bridge for Gemini
│   │   └── validators/     # Zod request schemas
│   └── tests/
│       └── api.test.js     # Integration tests
└── mcp-server/      # Standalone stateless MCP v2 Streamable HTTP server (port 5001)
    └── src/
        ├── apiClient.js
        ├── createMcpServer.js
        └── index.js
```

---

## Local Setup

### Prerequisites
- **Node.js 20+**
- **MongoDB** running locally (or a MongoDB Atlas connection string)
- **Google Gemini API key** (required only for the AI Assistant tab)

### 1. Install dependencies

```powershell
cd server
npm install

cd ..\mcp-server
npm install

cd ..\client
npm install
```

### 2. Configure environment variables

Copy each `.env.example` to `.env` inside `server/`, `mcp-server/`, and `client/`:

- **`server/.env`:**
  ```env
  PORT=5000
  MONGODB_URI=mongodb://127.0.0.1:27017/project_manager_assistant
  JWT_SECRET=replace-with-a-long-random-secret-at-least-16-chars
  JWT_EXPIRES_IN=7d
  CLIENT_ORIGIN=http://localhost:5173
  MCP_SERVER_URL=http://localhost:5001/mcp
  GEMINI_API_KEY=your_gemini_api_key
  GEMINI_MODEL=gemini-2.5-flash
  ```
- **`mcp-server/.env`:**
  ```env
  PORT=5001
  API_BASE_URL=http://localhost:5000
  ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:6274,http://127.0.0.1:6274
  ```
- **`client/.env`:**
  ```env
  VITE_API_URL=http://localhost:5000
  ```

### 3. Run all 3 services (3 separate terminals)

```powershell
# Terminal 1 — Express API (http://localhost:5000)
cd server
npm run dev

# Terminal 2 — MCP Server (http://localhost:5001/mcp)
cd mcp-server
npm run dev

# Terminal 3 — React App (http://localhost:5173)
cd client
npm run dev
```

Open `http://localhost:5173`, create an account, add a project, and open the **AI Assistant** tab.

---

## MCP Tools

| Tool | Purpose |
| --- | --- |
| `list_projects` | List all projects the authenticated user belongs to |
| `list_members` | List members (IDs, names, emails, roles) of a project |
| `search_tasks` | Search/filter/paginate tasks across accessible projects |
| `create_task` | Create a new task inside a project the user belongs to |
| `update_task` | Update task fields and return a `changes` (`from → to`) diff array |

*(No `delete` tools are exposed intentionally.)*

### Example AI Assistant Prompts
- `List all my projects`
- `Who are the members of this project?`
- `Create a high priority task "Review PRs" in this project due tomorrow`
- `Show all high priority tasks in this project`
- `Move "Review PRs" to in progress and assign it to <member name>`
- `Delete "Review PRs"` *(politely refused — no delete tool available)*

---

## REST API Overview

| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Server health check |
| `POST /api/auth/register` | Public | Register a new user and return JWT |
| `POST /api/auth/login` | Public | Authenticate user and return JWT |
| `GET /api/auth/me` | JWT | Get the current authenticated user |
| `POST /api/auth/logout` | Public | Stateless logout acknowledgment |
| `GET /api/projects` | JWT | List projects the user belongs to |
| `POST /api/projects` | JWT | Create a project (creator becomes owner) |
| `GET /api/projects/:projectId` | JWT | Get a single project (members only) |
| `GET /api/projects/:projectId/members` | JWT | List project members (members only) |
| `POST /api/projects/:projectId/members` | JWT | Add a registered member by email (owner only) |
| `DELETE /api/projects/:projectId/members/:memberId` | JWT | Remove a member & unassign their tasks (owner only) |
| `GET /api/tasks` | JWT | Search, filter, and paginate tasks (`page`, `limit`, `projectId`, `q`, `status`, `priority`, `assigneeId`, `dueAfter`, `dueBefore`) |
| `GET /api/tasks/:taskId` | JWT | Get a single task (members only) |
| `POST /api/tasks` | JWT | Create a task (members only) |
| `PATCH /api/tasks/:taskId` | JWT | Update a task & return `changes` diff (members only) |
| `POST /api/chat` | JWT | Send chat messages to Gemini with user-scoped MCP tools |

---

## Testing & Verification

### API Integration Tests
With MongoDB running locally, run:

```powershell
cd server
npm test
```

Tests run against a dedicated `project_manager_assistant_test` database (configurable via `TEST_MONGODB_URI`) and drop only that test database after finishing — your development data is never touched.

### Frontend Build & Lint

```powershell
cd client
npm run build
npm run lint
```

---

## Planned / Future Improvements
- **OAuth 2.1 (Authorization Code + PKCE)** for one-click sign-in from external MCP clients (Claude Desktop, Cursor, VS Code).
- **HttpOnly cookie + refresh token rotation** for session hardening.
- **Deployment** of client, Express API, and MCP server with a live demo URL.
