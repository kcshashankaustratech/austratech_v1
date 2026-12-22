import { Router } from 'express';
import { dbState } from '../db/connection.js';

const router = Router();

// Liveness: process is up
router.get('/live', (_req, res) => res.json({ status: 'ok' }));

// Readiness: dependencies are reachable (used by load balancer / uptime checks)
router.get('/ready', (_req, res) => {
  const dbUp = dbState() === 1;
  res.status(dbUp ? 200 : 503).json({ status: dbUp ? 'ok' : 'unavailable', checks: { database: dbUp ? 'up' : 'down' } });
});

export default router;
