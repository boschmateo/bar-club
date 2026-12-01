import fs from 'node:fs';
import path from 'node:path';
import { BarClubDb } from './db.ts';
import { createAppServer } from './app.ts';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';
const DB_PATH = process.env.BAR_CLUB_DB_PATH ?? path.resolve(process.cwd(), 'data/bar-club.sqlite');
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const db = new BarClubDb(DB_PATH);
const staticDir = fs.existsSync(path.join(DIST_DIR, 'index.html')) ? DIST_DIR : undefined;

const server = createAppServer(db, {
  staticDir,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
});

server.listen(PORT, HOST, () => {
  console.log(`[bar-club] listening on http://${HOST}:${PORT}`);
  console.log(`[bar-club] sqlite database: ${DB_PATH}`);
  if (staticDir) {
    console.log(`[bar-club] serving static UI from ${staticDir}`);
  }
});

function shutdown(signal: string) {
  console.log(`[bar-club] received ${signal}, shutting down...`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
