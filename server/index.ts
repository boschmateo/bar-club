import fs from 'node:fs';
import path from 'node:path';
import { BarClubDb } from './db.ts';
import { createAppServer } from './app.ts';
import { PushService } from './push.ts';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';
const DB_PATH = process.env.BAR_CLUB_DB_PATH ?? path.resolve(process.cwd(), 'data/bar-club.sqlite');
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const db = new BarClubDb(DB_PATH);
const pushService = new PushService(db);
const staticDir = fs.existsSync(path.join(DIST_DIR, 'index.html')) ? DIST_DIR : undefined;

const server = createAppServer(db, {
  staticDir,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  pushService,
});

server.listen(PORT, HOST, () => {
  console.log(`[spbaroffice] listening on http://${HOST}:${PORT}`);
  console.log(`[spbaroffice] sqlite database: ${DB_PATH}`);
  console.log('[spbaroffice] web push scheduler active (30s interval)');
  if (staticDir) {
    console.log(`[spbaroffice] serving static UI from ${staticDir}`);
  }
  pushService.startScheduler(30_000);
});

let shuttingDown = false;

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[spbaroffice] received ${signal}, shutting down...`);
  pushService.stop();

  const forceTimer = setTimeout(() => {
    console.error('[spbaroffice] graceful shutdown timed out, checkpointing SQLite and exiting');
    db.close();
    process.exit(1);
  }, 8_000);
  forceTimer.unref();

  server.close(() => {
    clearTimeout(forceTimer);
    db.close();
    process.exit(0);
  });
  // Close idle keep-alive sockets (e.g. Caddy reverse-proxy pool) immediately
  // so graceful shutdown completes promptly and checkpoints SQLite WAL.
  server.closeIdleConnections?.();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
