import 'dotenv/config';
import express from 'express';
import { Readable } from 'node:stream';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createMcpServer } from './createMcpServer.js';

const app = express();
const PORT = Number(process.env.PORT) || 5001;

const allowedOrigins = (
  process.env.ALLOWED_ORIGINS ||
  'http://localhost:5173,http://127.0.0.1:5173,http://localhost:6274,http://127.0.0.1:6274'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Lightweight CORS middleware so MCP Inspector (browser UI) can talk to /mcp
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin || allowedOrigins.includes(origin)) {
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Mcp-Session-Id, Mcp-Protocol-Version'
    );
  }

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
});

app.use(express.json({ limit: '1mb' }));

// Build the MCP v2 Streamable HTTP handler.
// legacy: 'stateless' supports both modern 2026-07-28 and 2025-era clients (like MCP Inspector).
const mcpHandler = createMcpHandler(createMcpServer, {
  legacy: 'stateless',
  onerror(error) {
    console.error('MCP handler error:', error.message);
  },
});

function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice('Bearer '.length).trim();
}

// Convert an Express request into a Web Standard Request for createMcpHandler
function toWebRequest(req) {
  const protocol = req.protocol || 'http';
  const host = req.headers.host || `localhost:${PORT}`;
  const url = `${protocol}://${host}${req.originalUrl}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      value.forEach((v) => headers.append(key, v));
    } else {
      headers.set(key, value);
    }
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'DELETE';
  const init = {
    method: req.method,
    headers,
  };

  if (hasBody && req.body !== undefined) {
    init.body = JSON.stringify(req.body);
    headers.set('content-type', 'application/json');
  }

  return new Request(url, init);
}

// Copy a Web Standard Response back to Express res (supports both JSON and SSE streams)
async function sendWebResponse(webRes, res) {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    // Let Node handle content-length / transfer-encoding automatically for streamed bodies
    if (key.toLowerCase() === 'content-length') return;
    res.setHeader(key, value);
  });

  if (!webRes.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(webRes.body);
  nodeStream.on('error', () => {
    if (!res.headersSent) res.status(500);
    res.end();
  });
  nodeStream.pipe(res);
}

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    server: 'project-manager-assistant-mcp',
    endpoint: `http://localhost:${PORT}/mcp`,
  });
});

// Single Streamable HTTP MCP endpoint
app.all('/mcp', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const webRequest = toWebRequest(req);

    const webResponse = await mcpHandler.fetch(webRequest, {
      parsedBody: req.method === 'POST' ? req.body : undefined,
      authInfo: token
        ? { token, clientId: 'project-manager-assistant', scopes: [] }
        : undefined,
    });

    await sendWebResponse(webResponse, res);
  } catch (err) {
    console.error('MCP route error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'MCP server failed to handle the request.' });
    }
  }
});

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found. The MCP endpoint is /mcp.' });
});

app.listen(PORT, () => {
  console.log(`MCP server listening at http://localhost:${PORT}/mcp`);
});
