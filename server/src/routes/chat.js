import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { formatZodError } from '../validators/auth.js';
import { chatRequestSchema } from '../validators/chat.js';
import { loadProjectForMember } from './projects.js';
import {
  extractToolResultPayload,
  mcpToolsToGeminiDeclarations,
  withMcpClient,
} from '../services/mcpClient.js';

const router = express.Router();

const MAX_TOOL_ROUNDS = 6;
const MUTATION_TOOLS = new Set(['create_task', 'update_task']);

// Protect chat endpoint against accidental request loops
const chatLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Too many chat messages in a short time. Please wait a moment and try again.',
});

// Every chat request requires a valid JWT (forwarded automatically to MCP)
router.use(requireAuth);

function buildSystemInstruction({ user, activeProject }) {
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    'You are the AI assistant inside Project Manager Assistant, a paper-planner task manager.',
    `Today's date is ${today} (YYYY-MM-DD). Use this when interpreting relative dates like "today", "tomorrow", or "next week".`,
    `The logged-in user is ${user.name} (${user.email}).`,
    'All project and task actions go through the connected MCP tools, which are already scoped to this logged-in user.',
    'Rules:',
    '- Never invent project IDs, task IDs, or user IDs. Call list_projects, list_members, or search_tasks first when you need real IDs.',
    '- There are intentionally no delete tools. If the user asks to delete a task or project, politely explain that deleting is not available through the assistant.',
    '- When update_task returns a "changes" array, clearly mention what changed (old value -> new value).',
    '- When create_task succeeds, confirm the task title, project, status, priority, assignee, and due date if set.',
    '- If a request is ambiguous (e.g., multiple matching tasks), ask a short clarifying question before updating.',
    '- Keep replies concise, clear, and well formatted for a small chat panel.',
  ];

  if (activeProject) {
    lines.push(
      `The user currently has this project open in the app: "${activeProject.name}" (projectId: ${activeProject.id}). If they say "this project" or "here", refer to this project.`
    );
  }

  return lines.join('\n');
}

function summarizeToolAction(name, args, parsed) {
  const summary = {
    tool: name,
    args: args || {},
    isError: parsed.isError,
  };

  if (parsed.isError) {
    summary.error = parsed.data?.error || parsed.rawText || 'Tool execution failed.';
    return summary;
  }

  if (name === 'update_task' && parsed.data?.task) {
    summary.action = 'updated';
    summary.task = {
      id: parsed.data.task.id,
      title: parsed.data.task.title,
      projectName: parsed.data.task.projectName,
    };
    summary.changes = Array.isArray(parsed.data.changes) ? parsed.data.changes : [];
  } else if (name === 'create_task' && parsed.data?.task) {
    summary.action = 'created';
    summary.task = {
      id: parsed.data.task.id,
      title: parsed.data.task.title,
      projectName: parsed.data.task.projectName,
      status: parsed.data.task.status,
      priority: parsed.data.task.priority,
      dueDate: parsed.data.task.dueDate,
      assigneeName: parsed.data.task.assignee?.name || null,
    };
  } else if (name === 'search_tasks' && typeof parsed.data?.count === 'number') {
    summary.count = parsed.data.count;
  } else if (name === 'list_projects' && Array.isArray(parsed.data?.projects)) {
    summary.count = parsed.data.projects.length;
  } else if (name === 'list_members' && Array.isArray(parsed.data?.members)) {
    summary.count = parsed.data.members.length;
  }

  return summary;
}

function toGeminiContents(messages) {
  return messages.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));
}

function extractReadableError(err) {
  const msg = err?.message || 'The AI assistant failed to respond.';
  if (/API key|API_KEY_INVALID|unauthenticated/i.test(msg)) {
    return {
      status: 502,
      error: 'Gemini API key appears invalid or unauthorized. Check GEMINI_API_KEY in server/.env.',
    };
  }
  if (/quota|rate limit|429/i.test(msg)) {
    return {
      status: 429,
      error: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  return { status: 502, error: msg };
}

// POST /api/chat - sends conversation to Gemini with MCP tools scoped to req.token
router.post('/', chatLimiter, async (req, res) => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      error:
        'Gemini API key is not configured yet. Add GEMINI_API_KEY to server/.env and restart the server.',
    });
  }

  const parsed = chatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(formatZodError(parsed.error));
  }

  const { messages, projectId } = parsed.data;
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();

  // If the client passed an active projectId, verify the user actually belongs to it
  let activeProject = null;
  if (projectId) {
    const projectCheck = await loadProjectForMember(projectId, req.user._id);
    if (!projectCheck.error) {
      activeProject = {
        id: projectCheck.project._id.toString(),
        name: projectCheck.project.name,
      };
    }
  }

  const ai = new GoogleGenAI({ apiKey });
  const contents = toGeminiContents(messages);
  const systemInstruction = buildSystemInstruction({ user: req.user, activeProject });

  try {
    const result = await withMcpClient(req.token, async (mcpClient) => {
      const { tools } = await mcpClient.listTools();
      const functionDeclarations = mcpToolsToGeminiDeclarations(tools);
      const toolActions = [];
      let tasksMutated = false;

      for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools: functionDeclarations.length > 0 ? [{ functionDeclarations }] : undefined,
          },
        });

        const functionCalls = response.functionCalls || [];
        const modelContent = response.candidates?.[0]?.content;

        if (functionCalls.length === 0) {
          const reply = (response.text || '').trim();
          return {
            reply:
              reply ||
              'I completed the requested actions, though I did not have a text summary to return.',
            toolActions,
            tasksMutated,
          };
        }

        // Preserve the exact model content (including any Gemini thought signatures)
        contents.push(
          modelContent || {
            role: 'model',
            parts: functionCalls.map((fc) => ({ functionCall: fc })),
          }
        );

        const responseParts = [];
        for (const call of functionCalls) {
          const toolName = call.name;
          const toolArgs = call.args && typeof call.args === 'object' ? call.args : {};

          let callResult;
          try {
            callResult = await mcpClient.callTool({
              name: toolName,
              arguments: toolArgs,
            });
          } catch (toolErr) {
            callResult = {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: toolErr?.message || `Failed to execute tool "${toolName}".`,
                },
              ],
            };
          }

          const parsedTool = extractToolResultPayload(callResult);
          toolActions.push(summarizeToolAction(toolName, toolArgs, parsedTool));

          if (!parsedTool.isError && MUTATION_TOOLS.has(toolName)) {
            tasksMutated = true;
          }

          const functionResponsePayload = parsedTool.isError
            ? { error: parsedTool.data?.error || parsedTool.rawText || 'Tool execution failed.' }
            : parsedTool.data || { result: parsedTool.rawText };

          responseParts.push({
            functionResponse: {
              name: toolName,
              ...(call.id ? { id: call.id } : {}),
              response: functionResponsePayload,
            },
          });
        }

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      return {
        reply:
          'I reached the maximum number of tool steps for one message. Please check the task list and try a slightly more specific follow-up.',
        toolActions,
        tasksMutated,
      };
    });

    return res.json(result);
  } catch (err) {
    if (err?.code === 'MCP_UNREACHABLE') {
      return res.status(502).json({ error: err.message });
    }
    console.error('Chat route error:', err);
    const { status, error } = extractReadableError(err);
    return res.status(status).json({ error });
  }
});

export default router;
