import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BarClubDb, computeTargetForDate, getWeeksElapsed } from './db.ts';
import { createAppServer } from './app.ts';

async function startTestServer() {
  const db = new BarClubDb(':memory:');
  const server = createAppServer(db);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    db,
    server,
    baseUrl,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}

function extractCookie(res: Response): string {
  const header = res.headers.get('set-cookie') ?? '';
  return header.split(';')[0] ?? '';
}

describe('Bar Club v3 SQLite + Custom Baselines + Weekly Progression + 3 Slots', () => {
  let cleanup: (() => Promise<void>) | null = null;

  afterEach(async () => {
    if (cleanup) {
      await cleanup();
      cleanup = null;
    }
  });

  it('computes Monday-aligned weekly progression cleanly', () => {
    // 2026-12-01 is Tuesday (week of Mon 2026-11-30)
    expect(getWeeksElapsed('2026-12-01', '2026-12-01')).toBe(0);
    expect(getWeeksElapsed('2026-12-01', '2026-12-06')).toBe(0); // Sunday of Week 1
    expect(getWeeksElapsed('2026-12-01', '2026-12-07')).toBe(1); // Monday of Week 2
    expect(getWeeksElapsed('2026-12-01', '2026-12-14')).toBe(2); // Monday of Week 3

    const pullUps = {
      id: 'pull_ups',
      name: 'Pull-ups',
      unit: 'reps' as const,
      defaultBaseline: 5,
      weeklyIncrement: 1,
      icon: 'pullup' as const,
      sortOrder: 0,
      active: true,
    };
    const deadHang = {
      id: 'dead_hang',
      name: 'Dead Hang',
      unit: 'seconds' as const,
      defaultBaseline: 60,
      weeklyIncrement: 5,
      icon: 'hang' as const,
      sortOrder: 1,
      active: true,
    };

    const userTargetPull = { baseline: 3, startedAt: '2026-12-01' };
    const userTargetHang = { baseline: 40, startedAt: '2026-12-01' };

    expect(computeTargetForDate(pullUps, userTargetPull, '2026-12-01', '2026-12-01')).toBe(3);
    expect(computeTargetForDate(pullUps, userTargetPull, '2026-12-01', '2026-12-07')).toBe(4);
    expect(computeTargetForDate(pullUps, userTargetPull, '2026-12-01', '2026-12-14')).toBe(5);

    expect(computeTargetForDate(deadHang, userTargetHang, '2026-12-01', '2026-12-01')).toBe(40);
    expect(computeTargetForDate(deadHang, userTargetHang, '2026-12-01', '2026-12-07')).toBe(45);
    expect(computeTargetForDate(deadHang, userTargetHang, '2026-12-01', '2026-12-14')).toBe(50);
  });

  it('stores custom user baselines on register, supports AM/PM/Night logs, and lets admin add new exercises', async () => {
    const srv = await startTestServer();
    cleanup = srv.close;

    // 1. Register first user (admin) with custom lower baselines
    const regAdmin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'roger',
        password: 'secret-password',
        name: 'Roger',
        role: 'Data Eng',
        color: '#1D5CE0',
        baselines: { pull_ups: 4, dead_hang: 45, push_ups: 8 },
      }),
    });
    expect(regAdmin.status).toBe(201);
    const adminCookie = extractCookie(regAdmin);
    const adminBoard = (await regAdmin.json()) as {
      currentUser: { id: string; isAdmin: boolean; targets: Record<string, { baseline: number }> };
      exercises: Array<{ id: string }>;
    };
    expect(adminBoard.currentUser.isAdmin).toBe(true);
    expect(adminBoard.currentUser.targets.pull_ups.baseline).toBe(4);
    expect(adminBoard.currentUser.targets.dead_hang.baseline).toBe(45);
    expect(adminBoard.currentUser.targets.push_ups.baseline).toBe(8);
    expect(adminBoard.exercises).toHaveLength(3);

    // 2. Admin adds a 4th exercise (Dips, +1/week)
    const addExRes = await fetch(`${srv.baseUrl}/api/exercises`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Dips',
        unit: 'reps',
        defaultBaseline: 8,
        weeklyIncrement: 1,
      }),
    });
    expect(addExRes.status).toBe(201);
    const boardAfterEx = (await addExRes.json()) as {
      exercises: Array<{ id: string; name: string; defaultBaseline: number; weeklyIncrement: number }>;
      currentUser: { targets: Record<string, { baseline: number }> };
    };
    expect(boardAfterEx.exercises.map((e) => e.id)).toContain('dips');
    expect(boardAfterEx.currentUser.targets.dips.baseline).toBe(8);

    // 3. Log AM, PM, and Night sessions including the new Dips exercise
    const logRes = await fetch(`${srv.baseUrl}/api/logs/2026-12-01`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        am: { pull_ups: true, dead_hang: true, push_ups: true, dips: true },
        pm: { pull_ups: true, dead_hang: true, push_ups: true, dips: true },
        night: { pull_ups: true, dead_hang: true, push_ups: true, dips: true },
      }),
    });
    expect(logRes.status).toBe(200);
    const saved = (await logRes.json()) as {
      dayLog: {
        am: { exercises: Record<string, { completed: boolean; target: number }> };
        night: { exercises: Record<string, { completed: boolean; target: number }> };
      };
    };
    expect(saved.dayLog.am.exercises.pull_ups.target).toBe(4);
    expect(saved.dayLog.night.exercises.dips.target).toBe(8);
    expect(saved.dayLog.night.exercises.dead_hang.target).toBe(45);

    // 4. Register second user with different baselines and check invite code enforcement
    await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ inviteCode: 'OFFICE99', streakRule: 'two' }),
    });

    const badJoin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'maya', password: 'maya-password', name: 'Maya' }),
    });
    expect(badJoin.status).toBe(403);

    const goodJoin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'maya',
        password: 'maya-password',
        name: 'Maya',
        inviteCode: 'OFFICE99',
        baselines: { pull_ups: 2, dead_hang: 30, push_ups: 6, dips: 5 },
      }),
    });
    expect(goodJoin.status).toBe(201);
    const mayaBoard = (await goodJoin.json()) as {
      currentUser: { targets: Record<string, { baseline: number }> };
      settings: { streakRule: string };
    };
    expect(mayaBoard.currentUser.targets.pull_ups.baseline).toBe(2);
    expect(mayaBoard.currentUser.targets.dips.baseline).toBe(5);
    expect(mayaBoard.settings.streakRule).toBe('two');
  });

  it('migrates legacy v1 daily_logs into v3 exercise_logs without losing data', () => {
    const tmpFile = path.join(os.tmpdir(), `bar-club-migrate-${Date.now()}.sqlite`);
    try {
      // Seed a legacy v1 SQLite file directly
      const raw = new DatabaseSync(tmpFile);
      raw.exec(`
        CREATE TABLE club_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          club_name TEXT NOT NULL DEFAULT 'Bar Club',
          schedule TEXT NOT NULL DEFAULT 'weekdays',
          streak_rule TEXT NOT NULL DEFAULT 'full',
          pull_ups_target INTEGER NOT NULL DEFAULT 5,
          hang_seconds_target INTEGER NOT NULL DEFAULT 60,
          push_ups_target INTEGER NOT NULL DEFAULT 10,
          invite_code TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          display_name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'Office',
          color TEXT NOT NULL DEFAULT '#1D5CE0',
          password_hash TEXT NOT NULL,
          is_admin INTEGER NOT NULL DEFAULT 0,
          joined_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE daily_logs (
          user_id TEXT NOT NULL,
          date_key TEXT NOT NULL,
          am_pull_ups INTEGER NOT NULL DEFAULT 0,
          am_hang INTEGER NOT NULL DEFAULT 0,
          am_push_ups INTEGER NOT NULL DEFAULT 0,
          am_completed_at TEXT,
          pm_pull_ups INTEGER NOT NULL DEFAULT 0,
          pm_hang INTEGER NOT NULL DEFAULT 0,
          pm_push_ups INTEGER NOT NULL DEFAULT 0,
          pm_completed_at TEXT,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, date_key)
        );
        INSERT INTO club_settings VALUES (1, 'Bar Club', 'weekdays', 'full', 5, 60, 10, '', '2026-12-01T10:00:00Z');
        INSERT INTO users VALUES ('u1', 'roger', 'Roger', 'Data', '#1D5CE0', 'scrypt$00$00', 1, '2026-12-01', '2026-12-01T10:00:00Z');
        INSERT INTO daily_logs VALUES ('u1', '2026-12-01', 1, 1, 1, '2026-12-01T09:00:00Z', 1, 0, 1, NULL, '2026-12-01T15:00:00Z');
      `);
      raw.close();

      // Opening with BarClubDb auto-migrates
      const migrated = new BarClubDb(tmpFile);
      const logs = migrated.getAllLogs();
      expect(logs.u1['2026-12-01'].am.exercises.pull_ups.completed).toBe(true);
      expect(logs.u1['2026-12-01'].am.exercises.dead_hang.target).toBe(60);
      expect(logs.u1['2026-12-01'].pm.exercises.push_ups.completed).toBe(true);
      expect(logs.u1['2026-12-01'].pm.exercises.dead_hang).toBeUndefined();
      migrated.close();
    } finally {
      for (const f of [tmpFile, `${tmpFile}-wal`, `${tmpFile}-shm`]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    }
  });

  it('serves SPA index.html fallback for direct /login and /join routes', async () => {
    const tmpStatic = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-club-static-'));
    fs.writeFileSync(
      path.join(tmpStatic, 'index.html'),
      '<!doctype html><html><body><div id="root">SPBarOffice</div></body></html>',
      'utf8',
    );

    const db = new BarClubDb(':memory:');
    const server = createAppServer(db, { staticDir: tmpStatic });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    cleanup = async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
      fs.rmSync(tmpStatic, { recursive: true, force: true });
    };

    for (const routePath of ['/', '/login', '/join']) {
      const res = await fetch(`${baseUrl}${routePath}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
      const html = await res.text();
      expect(html).toContain('SPBarOffice');
    }
  });
});
