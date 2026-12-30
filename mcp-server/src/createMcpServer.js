import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { callExpressApi } from './apiClient.js';

const TASK_STATUSES = ['todo', 'in_progress', 'done'];
const TASK_PRIORITIES = ['low', 'medium', 'high'];

// Format a normal tool success response (text JSON for every MCP client)
function okResult(payload) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

// Format a tool error response without crashing the MCP server
function errorResult(error) {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: error?.message || 'Tool execution failed.',
      },
    ],
  };
}

// Builds a fresh McpServer instance for one HTTP request,
// scoped strictly to that request's forwarded JWT (authInfo.token).
// SECURITY: There are intentionally NO delete tools here.
export function createMcpServer({ authInfo } = {}) {
  const token = authInfo?.token || '';

  const server = new McpServer({
    name: 'project-manager-assistant',
    version: '1.0.0',
  });

  // 1. list_projects
  server.registerTool(
    'list_projects',
    {
      title: 'List Projects',
      description:
        'List all projects the logged-in user belongs to, including project IDs, names, descriptions, and member counts.',
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const data = await callExpressApi({ token, path: '/api/projects' });
        return okResult({
          projects: data.projects.map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            isOwner: p.isOwner,
            memberCount: p.memberCount,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 2. list_members
  server.registerTool(
    'list_members',
    {
      title: 'List Project Members',
      description:
        'List all members of a specific project (IDs, names, emails, and roles). Use this to turn a person name into a user ID before assigning or filtering tasks.',
      inputSchema: z.object({
        projectId: z.string().trim().min(1, 'projectId is required.'),
      }),
    },
    async ({ projectId }) => {
      try {
        const data = await callExpressApi({
          token,
          path: `/api/projects/${encodeURIComponent(projectId)}/members`,
        });
        return okResult(data);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 3. search_tasks
  server.registerTool(
    'search_tasks',
    {
      title: 'Search Tasks',
      description:
        'Search and filter tasks across projects the user belongs to. Leave projectId empty to search across all accessible projects.',
      inputSchema: z.object({
        projectId: z.string().trim().optional().describe('Limit search to one project ID.'),
        q: z.string().trim().optional().describe('Search keyword in title or description.'),
        status: z.enum(TASK_STATUSES).optional().describe('Filter by status: todo, in_progress, or done.'),
        priority: z.enum(TASK_PRIORITIES).optional().describe('Filter by priority: low, medium, or high.'),
        assigneeId: z
          .string()
          .trim()
          .optional()
          .describe('Filter by assignee user ID, or "unassigned".'),
        dueAfter: z.string().trim().optional().describe('Only tasks due on or after YYYY-MM-DD.'),
        dueBefore: z.string().trim().optional().describe('Only tasks due on or before YYYY-MM-DD.'),
        page: z.number().int().min(1).optional().describe('Page number (starts at 1).'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Number of tasks per page (1-100, default 20).'),
      }),
    },
    async (args) => {
      try {
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(args)) {
          if (value !== undefined && value !== '') {
            query.set(key, String(value));
          }
        }
        const suffix = query.toString() ? `?${query.toString()}` : '';
        const data = await callExpressApi({
          token,
          path: `/api/tasks${suffix}`,
        });
        return okResult({
          count: data.tasks.length,
          pagination: data.pagination,
          tasks: data.tasks,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 4. create_task
  server.registerTool(
    'create_task',
    {
      title: 'Create Task',
      description:
        'Create a new task inside a project the user belongs to. Use list_projects first for projectId, and list_members if assigning by name.',
      inputSchema: z.object({
        projectId: z.string().trim().min(1, 'projectId is required.'),
        title: z.string().trim().min(1, 'title is required.').max(160),
        description: z.string().trim().max(2000).optional(),
        status: z.enum(TASK_STATUSES).optional().describe('Defaults to todo.'),
        priority: z.enum(TASK_PRIORITIES).optional().describe('Defaults to medium.'),
        dueDate: z
          .string()
          .trim()
          .nullable()
          .optional()
          .describe('Due date formatted as YYYY-MM-DD, or null.'),
        assigneeId: z
          .string()
          .trim()
          .nullable()
          .optional()
          .describe('Member user ID from list_members, or null for unassigned.'),
      }),
    },
    async (args) => {
      try {
        const data = await callExpressApi({
          token,
          method: 'POST',
          path: '/api/tasks',
          body: args,
        });
        return okResult({
          action: 'created',
          task: data.task,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 5. update_task
  server.registerTool(
    'update_task',
    {
      title: 'Update Task',
      description:
        'Update an existing task by ID. Returns the updated task and a changes array showing old and new values for every field that changed.',
      inputSchema: z.object({
        taskId: z.string().trim().min(1, 'taskId is required.'),
        title: z.string().trim().min(1).max(160).optional(),
        description: z.string().trim().max(2000).optional(),
        status: z.enum(TASK_STATUSES).optional(),
        priority: z.enum(TASK_PRIORITIES).optional(),
        dueDate: z
          .string()
          .trim()
          .nullable()
          .optional()
          .describe('New due date formatted as YYYY-MM-DD, or null to clear it.'),
        assigneeId: z
          .string()
          .trim()
          .nullable()
          .optional()
          .describe('New assignee member ID from list_members, or null to unassign.'),
      }),
    },
    async ({ taskId, ...updates }) => {
      try {
        const data = await callExpressApi({
          token,
          method: 'PATCH',
          path: `/api/tasks/${encodeURIComponent(taskId)}`,
          body: updates,
        });
        return okResult({
          action: 'updated',
          task: data.task,
          changes: data.changes,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
