import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { requireAuth } from './auth.js';
import { modules } from '../../shared/modules.js';
import authRoutes from './routes/auth.js';
import platformRoutes from './routes/platform.js';
import orgRoutes from './routes/org.js';
import recordRoutes from './routes/records.js';
import activityRoutes from './routes/activities.js';
import ticketRoutes from './routes/tickets.js';
import dashboardRoutes from './routes/dashboard.js';

const WEB_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false }));
  const origins = (process.env.CORS_ORIGINS || 'https://pdca.in,https://www.pdca.in,http://localhost:5173').split(',').map((s) => s.trim());
  app.use(cors({ origin: origins }));
  app.use(express.json({ limit: '2mb' }));

  const api = express.Router();
  api.get('/health', (_req, res) => res.json({ ok: true, version: '3.0.0' }));
  api.get('/modules', (_req, res) => res.json(modules));
  api.use('/auth', authRoutes);
  api.use('/platform', requireAuth, platformRoutes);
  api.use('/org', requireAuth, orgRoutes);
  api.use('/records', requireAuth, recordRoutes);
  api.use('/activities', requireAuth, activityRoutes);
  api.use('/tickets', requireAuth, ticketRoutes);
  api.use('/dashboard', requireAuth, dashboardRoutes);
  api.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  // The API answers on /api and on /v3/api, so it works both behind pdca.in/v3 and standalone.
  app.use('/v3/api', api);
  app.use('/api', api);

  // Serve the built web app at /v3 when it is present (single-service deployment).
  if (fs.existsSync(WEB_DIST)) {
    app.use('/v3', express.static(WEB_DIST, { index: false, maxAge: '1h' }));
    app.get(/^\/v3(\/.*)?$/, (_req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
    app.get('/', (_req, res) => res.redirect('/v3/'));
  }

  app.use((err, _req, res, _next) => {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (['23514', '22P02', '23503', '22007', '22008'].includes(err.code)) {
      return res.status(400).json({ error: 'Invalid value: ' + (err.detail || err.message) });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });
  return app;
}
