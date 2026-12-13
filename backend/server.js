'use strict';

/**
 * Application entry point.
 *
 * Loads and validates configuration first (config/env.js exits with a clear
 * message when something is missing), builds the Express app, connects to
 * MongoDB, then starts listening. Nothing here is environment-specific:
 * localhost and production differ only in .env values.
 */

const env = require('./config/env');

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const mongoSanitize = require('express-mongo-sanitize');

const { connectDB, getDbState } = require('./config/db');
const { globalLimiter } = require('./middleware/rateLimiters');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth.routes');
const adminRoutes = require('./routes/admin.routes');
const hostRoutes = require('./routes/host.routes');
const publicRoutes = require('./routes/public.routes');

/**
 * Builds the configured Express application (no listening, no DB connection),
 * which keeps it easy to test.
 *
 * @returns {import('express').Express} The Express app.
 */
function createApp() {
  const app = express();

  app.disable('x-powered-by');

  // Behind Render/Vercel/Nginx the real client IP is in X-Forwarded-For. Without
  // this, every visitor would share one rate-limit bucket and secure cookies
  // would not be set.
  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      // The API is called from a different origin (the frontend), so allow it.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // No Origin header: curl, uptime monitors, server-to-server. Allow.
        if (!origin) return callback(null, true);
        return callback(null, env.CORS_ORIGINS.includes(origin));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    })
  );

  app.use(compression());

  /**
   * GET /api/health - liveness probe for uptime monitors (keeps a free Render
   * instance awake). Registered before the rate limiter so monitor pings never
   * eat into the visitors' request budget.
   */
  app.get('/api/health', (req, res) => {
    const database = getDbState();
    const healthy = database === 'connected';
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      environment: env.NODE_ENV,
      uptime: Math.round(process.uptime()),
      database,
    });
  });

  app.use(globalLimiter);

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  // Strips "$" and "." keys so request bodies cannot inject MongoDB operators.
  app.use(mongoSanitize({ replaceWith: '_' }));

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/host', hostRoutes);
  app.use('/api/invites', publicRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

/**
 * Connects to the database and starts the HTTP server, with graceful shutdown
 * on SIGINT/SIGTERM (Render sends SIGTERM on every deploy).
 *
 * @returns {Promise<import('http').Server>} The listening HTTP server.
 */
async function startServer() {
  await connectDB();

  const r2Problems = require('./services/r2Storage').configProblems();
  // eslint-disable-next-line no-console
  if (r2Problems.length) console.warn(`[storage] Cloudflare R2 is NOT ready, uploads will fail: ${r2Problems.join(' ')}`);
  // eslint-disable-next-line no-console
  else console.log('[storage] Cloudflare R2 settings look valid. Run "npm run storage:smoke" for a live check.');

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`[server] listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    // eslint-disable-next-line no-console
    console.log(`[server] ${signal} received, shutting down...`);
    server.close(async () => {
      try {
        await require('mongoose').connection.close();
      } finally {
        process.exit(0);
      }
    });
    // Safety net if connections refuse to close.
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    // eslint-disable-next-line no-console
    console.error('[server] unhandled promise rejection:', reason);
    shutdown('unhandledRejection');
  });

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[server] failed to start:', err.message);
    process.exit(1);
  });
}

module.exports = { createApp, startServer };
