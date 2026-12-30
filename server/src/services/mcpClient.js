import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const DEFAULT_MCP_URL = 'http://localhost:5001/mcp';

// Opens a short-lived MCP v2 Streamable HTTP session authenticated
// strictly with the logged-in user's JWT so Express keeps enforcing all permissions.
export async function withMcpClient(token, callback) {
  if (!token) {
    throw new Error('Missing user authentication token for MCP connection.');
  }

  const mcpUrl = process.env.MCP_SERVER_URL || DEFAULT_MCP_URL;
  let parsedUrl;
  try {
    parsedUrl = new URL(mcpUrl);
  } catch {
    throw new Error(`Invalid MCP_SERVER_URL configuration: ${mcpUrl}`);
  }

  const client = new Client({
    name: 'project-manager-api-chat',
    version: '1.0.0',
  });

  const transport = new StreamableHTTPClientTransport(parsedUrl, {
    authProvider: {
      token: async () => token,
    },
  });

  try {
    await client.connect(transport);
  } catch (err) {
    const error = new Error(
      `Could not connect to the MCP server at ${mcpUrl}. Make sure the mcp-server folder is running.`
    );
    error.code = 'MCP_UNREACHABLE';
    error.cause = err;
    throw error;
  }

  try {
    return await callback(client);
  } finally {
    try {
      await client.close();
    } catch {
      // Ignore close errors for stateless HTTP sessions
    }
  }
}

// Strip JSON Schema keywords that Gemini's parametersJsonSchema does not need
function sanitizeJsonSchema(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return { type: 'object', properties: {} };
  }

  const cleaned = { ...schema };
  delete cleaned.$schema;
  delete cleaned.$id;
  if (!cleaned.type) {
    cleaned.type = 'object';
  }
  return cleaned;
}

// Convert MCP tool definitions into Gemini FunctionDeclaration objects
export function mcpToolsToGeminiDeclarations(tools = []) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description || tool.title || tool.name,
    parametersJsonSchema: sanitizeJsonSchema(tool.inputSchema),
  }));
}

// Parse text JSON returned by MCP tools so both Gemini and the UI can inspect changes
export function extractToolResultPayload(callToolResult) {
  const isError = Boolean(callToolResult?.isError);
  const textParts = Array.isArray(callToolResult?.content)
    ? callToolResult.content
        .filter((block) => block?.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
    : [];

  const rawText = textParts.join('\n').trim();
  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  return {
    isError,
    rawText,
    data,
  };
}
