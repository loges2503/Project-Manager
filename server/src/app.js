import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import taskRoutes from './routes/tasks.js';
import chatRoutes from './routes/chat.js';

export function createApp() {
  const app = express();

  // Parse comma-separated allowed origins for CORS
  const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests with no Origin header (curl, Postman, server-to-server MCP calls)
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Blocked by CORS policy.'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '100kb' }));

  // Simple health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/chat', chatRoutes);

  // 404 handler for unknown routes
  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found.' });
  });

  // Global error handler
  app.use((err, _req, res, _next) => {
    if (err?.message === 'Blocked by CORS policy.') {
      return res.status(403).json({ error: err.message });
    }
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'A record with that unique value already exists.' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }

    console.error('Server error:', err);
    return res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
