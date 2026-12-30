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
const TOOL_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedAiClient = null;
let cachedAiKey = '';
let cachedToolDeclarations = null;
let cachedToolsExpiresAt = 0;

function getAiClient(apiKey) {
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({ apiKey });
    cachedAiKey = apiKey;
  }
  return cachedAiClient;
}

async function getToolDeclarations(mcpClient) {
  const now = Date.now();
  if (cachedToolDeclarations && now < cachedToolsExpiresAt) {
    return cachedToolDeclarations;
  }
  const { tools } = await mcpClient.listTools();
  const declarations = mcpToolsToGeminiDeclarations(tools);
  cachedToolDeclarations = declarations;
  cachedToolsExpiresAt = now + TOOL_CACHE_TTL_MS;
  return declarations;
}

function buildGenerationConfig({ model, systemInstruction, functionDeclarations }) {
  const config = {
    systemInstruction,
    tools: functionDeclarations.length > 0 ? [{ functionDeclarations }] : undefined,
  };

  // Disable dynamic thinking by default on Gemini 2.5 models for much faster tool-calling chat
  const envBudget = process.env.GEMINI_THINKING_BUDGET;
  if (model.includes('gemini-2.5')) {
    const parsedBudget = envBudget !== undefined && envBudget !== '' ? Number(envBudget) : 0;
    if (Number.isInteger(parsedBudget) && parsedBudget >= -1) {
      config.thinkingConfig = { thinkingBudget: parsedBudget };
    }
  }

  return config;
}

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
    'You are the AI assistant inside Project Manager Assistant, a clean paper-planner task manager.',
    `Today's date is ${today} (YYYY-MM-DD). Use this when interpreting relative dates like "today", "tomorrow", or "next week".`,
    `The logged-in user is ${user.name} (${user.email}).`,
    'All project and task actions go through the connected MCP tools, which are already scoped to this logged-in user.',
    '',
    'Safety & Accuracy Rules:',
    '- Never invent project IDs, task IDs, or user IDs. Call list_projects, list_members, or search_tasks first when you need real IDs.',
    '- There are intentionally no delete tools. If asked to delete a task or project, politely explain that deleting is not available through the assistant.',
    '- If a request is ambiguous (for example, multiple matching tasks), ask one short clarifying question before updating.',
    '',
    'Rules for "Today" / Daily Focus Questions:',
    '- When the user asks "what tasks do I have for today?", "what should I work on today?", or similar, do NOT filter only by today\'s due date. Call search_tasks without a date filter (scope to the active project only if the user specifies "this project") so you see all open and assigned work.',
    '- NEVER say "you have no tasks for today" if there are still any open (To Do or In Progress) or assigned tasks.',
    '- Present what matters today in this order (skip empty sections):',
    '  1. Due today or overdue tasks.',
    '  2. In Progress tasks (always state their actual due date, e.g., "Due: Jan 1, 2027", or "No due date").',
    '  3. Upcoming To Do tasks (highest priority / soonest due first) that they can pick up today.',
    '- Be accurate about due dates: if nothing is due on today\'s exact date, say e.g. "Nothing is due strictly today, but you have **1 active task** in progress:" and list it with its actual due date.',
    '- Only say the user has no tasks when there are truly no open/assigned tasks (all done or unassigned).',
    '',
    'Response Style & Structure:',
    '- Be warm, direct, and concise — avoid filler sentences (for example, skip "There are no other tasks in this project" unless the user asks if anything else exists).',
    '- Start with a single short summary line (e.g., "You have **1 task** in **Arogyam Kitchen**:").',
    '- Present tasks cleanly using a short structured list:',
    '  - **Task Title**',
    '    - Status: To Do | Priority: High | Due: Jan 1, 2027',
    '    - Assignee: Name (only include when assigned)',
    '    - Notes: brief description (only include when present)',
    '- Always use readable labels for status ("To Do", "In Progress", "Done"), priority ("Low", "Medium", "High"), and dates (e.g., "Jan 1, 2027" instead of raw ISO "2027-01-01").',
    '- When listing projects or members, use a tight bulleted list with key details on one line each.',
    '- When create_task succeeds, confirm cleanly in 1 short summary line plus compact key details.',
    '- When update_task returns a "changes" array, clearly show what changed using "Old -> New" format.',
    '- Do not use raw JSON, internal IDs, or unnecessary headings in replies.',
  ];

  if (activeProject) {
    lines.push(
      `Active project context: "${activeProject.name}" (projectId: ${activeProject.id}). When the user says "this project" or "here", refer to this project.`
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

  const ai = getAiClient(apiKey);
  const contents = toGeminiContents(messages);
  const systemInstruction = buildSystemInstruction({ user: req.user, activeProject });

  try {
    const result = await withMcpClient(req.token, async (mcpClient) => {
      const functionDeclarations = await getToolDeclarations(mcpClient);
      const generationConfig = buildGenerationConfig({
        model,
        systemInstruction,
        functionDeclarations,
      });
      const toolActions = [];
      let tasksMutated = false;

      for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: generationConfig,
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

        // Execute independent tool calls in the same round concurrently
        const executedCalls = await Promise.all(
          functionCalls.map(async (call) => {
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
            return { call, toolName, toolArgs, parsedTool };
          })
        );

        const responseParts = [];
        for (const { call, toolName, toolArgs, parsedTool } of executedCalls) {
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
