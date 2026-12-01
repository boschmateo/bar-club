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

function shutdown(signal: string) {
  console.log(`[spbaroffice] received ${signal}, shutting down...`);
  pushService.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
