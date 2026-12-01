import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BarClubDb, computeTargetForDate, getWeeksElapsed } from './db.ts';
import type { AppServerOptions } from './app.ts';
import { createAppServer } from './app.ts';
import { getUserExerciseTarget } from '../src/lib/stats.ts';
import type { ExerciseDefinition, Member } from '../src/types.ts';

async function startTestServer(options: AppServerOptions & { dbPath?: string } = {}) {
  const { dbPath = ':memory:', ...serverOptions } = options;
  const db = new BarClubDb(dbPath, { now: serverOptions.now });
  const server = createAppServer(db, serverOptions);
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

  it('computes Monday-aligned week counts and earned progression targets cleanly', () => {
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

    // Level 0 (no earned progression yet) stays at baseline across weeks
    const userTargetPullFlat = { baseline: 3, startedAt: '2026-12-01', currentLevel: 0, earnedIncrement: 0 };
    expect(computeTargetForDate(pullUps, userTargetPullFlat, '2026-12-01', '2026-12-01')).toBe(3);
    expect(computeTargetForDate(pullUps, userTargetPullFlat, '2026-12-01', '2026-12-07')).toBe(3);

    // Earned progression steps reflect exact earnedIncrement
    expect(
      computeTargetForDate(
        pullUps,
        { baseline: 3, startedAt: '2026-12-01', currentLevel: 1, earnedIncrement: 1 },
        '2026-12-01',
        '2026-12-07',
      ),
    ).toBe(4);
    expect(
      computeTargetForDate(
        pullUps,
        { baseline: 3, startedAt: '2026-12-01', currentLevel: 2, earnedIncrement: 2 },
        '2026-12-01',
        '2026-12-14',
      ),
    ).toBe(5);

    expect(
      computeTargetForDate(
        deadHang,
        { baseline: 40, startedAt: '2026-12-01', currentLevel: 1, earnedIncrement: 5 },
        '2026-12-01',
        '2026-12-07',
      ),
    ).toBe(45);
    expect(
      computeTargetForDate(
        deadHang,
        { baseline: 40, startedAt: '2026-12-01', currentLevel: 2, earnedIncrement: 10 },
        '2026-12-01',
        '2026-12-14',
      ),
    ).toBe(50);
  });

  it('stores custom user baselines on register, supports AM/PM/Night logs across live blocks, and lets admin add new exercises', async () => {
    let currentTime = new Date('2026-12-01T08:30:00Z'); // 09:30 Europe/Madrid (AM)
    const srv = await startTestServer({ now: () => currentTime });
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
      serverNow: string;
      settings: {
        clubTimezone: string;
        sessionWindows: {
          am: { start: string; end: string };
          pm: { start: string; end: string };
          night: { start: string; end: string };
        };
      };
      currentUser: { id: string; isAdmin: boolean; targets: Record<string, { baseline: number }> };
      exercises: Array<{ id: string }>;
    };
    expect(adminBoard.currentUser.isAdmin).toBe(true);
    expect(adminBoard.currentUser.targets.pull_ups.baseline).toBe(4);
    expect(adminBoard.currentUser.targets.dead_hang.baseline).toBe(45);
    expect(adminBoard.currentUser.targets.push_ups.baseline).toBe(8);
    expect(adminBoard.exercises).toHaveLength(3);
    expect(adminBoard.serverNow).toBe('2026-12-01T08:30:00.000Z');
    expect(adminBoard.settings.clubTimezone).toBe('Europe/Madrid');
    expect(adminBoard.settings.sessionWindows).toEqual({
      am: { start: '06:00', end: '13:00' },
      pm: { start: '13:00', end: '19:00' },
      night: { start: '19:00', end: '24:00' },
    });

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

    // 3. Log AM (at 09:30 Madrid), PM (at 15:00 Madrid), and Night (at 21:00 Madrid) in their live blocks
    const amLogRes = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true, dips: true }),
    });
    expect(amLogRes.status).toBe(200);

    currentTime = new Date('2026-12-01T14:00:00Z'); // 15:00 Madrid (PM)
    const pmLogRes = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/pm`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true, dips: true }),
    });
    expect(pmLogRes.status).toBe(200);

    currentTime = new Date('2026-12-01T20:00:00Z'); // 21:00 Madrid (Night)
    const logRes = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/night`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true, dips: true }),
    });
    expect(logRes.status).toBe(200);
    const saved = (await logRes.json()) as {
      dayLog: {
        am: { exercises: Record<string, { completed: boolean; target: number }> };
        pm: { exercises: Record<string, { completed: boolean; target: number }> };
        night: { exercises: Record<string, { completed: boolean; target: number }> };
      };
    };
    expect(saved.dayLog.am.exercises.pull_ups.target).toBe(4);
    expect(saved.dayLog.pm.exercises.push_ups.target).toBe(8);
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

  it('supports creating/editing workout logos, weekly increments, sort order, restore seeding, and min workouts per session', async () => {
    const srv = await startTestServer();
    cleanup = srv.close;

    // Register admin
    const regAdmin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'secret-password',
        name: 'Admin',
      }),
    });
    expect(regAdmin.status).toBe(201);
    const adminCookie = extractCookie(regAdmin);
    const initialBoard = (await regAdmin.json()) as {
      settings: { requiredExercisesPerSession: number };
      exercises: Array<{ id: string; icon: string; sortOrder: number }>;
    };
    expect(initialBoard.settings.requiredExercisesPerSession).toBe(3);

    // Create workout with custom logo + flat weekly increment (0)
    const createRes = await fetch(`${srv.baseUrl}/api/exercises`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Kettlebell Swings',
        unit: 'reps',
        defaultBaseline: 15,
        weeklyIncrement: 0,
        icon: 'kettlebell',
      }),
    });
    expect(createRes.status).toBe(201);
    const afterCreate = (await createRes.json()) as {
      exercises: Array<{
        id: string;
        name: string;
        unit: string;
        defaultBaseline: number;
        weeklyIncrement: number;
        icon: string;
        sortOrder: number;
        active: boolean;
      }>;
    };
    const kb = afterCreate.exercises.find((e) => e.id === 'kettlebell_swings');
    expect(kb).toMatchObject({
      name: 'Kettlebell Swings',
      unit: 'reps',
      defaultBaseline: 15,
      weeklyIncrement: 0,
      icon: 'kettlebell',
      active: true,
    });

    // Reject unknown icon kind on create & edit
    const badIconCreate = await fetch(`${srv.baseUrl}/api/exercises`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Bad Icon',
        unit: 'reps',
        defaultBaseline: 5,
        weeklyIncrement: 1,
        icon: 'not_a_real_icon',
      }),
    });
    expect(badIconCreate.status).toBe(400);

    const badIconPatch = await fetch(`${srv.baseUrl}/api/exercises/kettlebell_swings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ icon: 'bogus_icon' }),
    });
    expect(badIconPatch.status).toBe(400);

    // Edit existing workout: name, icon, unit, defaultBaseline, weeklyIncrement, sortOrder
    const editRes = await fetch(`${srv.baseUrl}/api/exercises/kettlebell_swings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Hollow Plank',
        unit: 'seconds',
        defaultBaseline: 45,
        weeklyIncrement: 5,
        icon: 'plank',
        sortOrder: 0,
      }),
    });
    expect(editRes.status).toBe(200);
    const afterEdit = (await editRes.json()) as {
      exercises: Array<{
        id: string;
        name: string;
        unit: string;
        defaultBaseline: number;
        weeklyIncrement: number;
        icon: string;
        sortOrder: number;
        active: boolean;
      }>;
    };
    const edited = afterEdit.exercises.find((e) => e.id === 'kettlebell_swings');
    expect(edited).toMatchObject({
      name: 'Hollow Plank',
      unit: 'seconds',
      defaultBaseline: 45,
      weeklyIncrement: 5,
      icon: 'plank',
      sortOrder: 0,
      active: true,
    });

    // Archive workout, register a new user while archived, then restore -> new user gets seeded
    const archiveRes = await fetch(`${srv.baseUrl}/api/exercises/kettlebell_swings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ active: false }),
    });
    expect(archiveRes.status).toBe(200);

    const regMember = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'sara',
        password: 'sara-password',
        name: 'Sara',
      }),
    });
    expect(regMember.status).toBe(201);
    const saraCookie = extractCookie(regMember);

    // Non-admin cannot update requiredExercisesPerSession or export DB JSON
    const forbiddenSettings = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: saraCookie },
      body: JSON.stringify({ requiredExercisesPerSession: 2 }),
    });
    expect(forbiddenSettings.status).toBe(403);

    const unauthExport = await fetch(`${srv.baseUrl}/api/admin/export`);
    expect(unauthExport.status).toBe(401);

    const forbiddenExport = await fetch(`${srv.baseUrl}/api/admin/export`, {
      headers: { Cookie: saraCookie },
    });
    expect(forbiddenExport.status).toBe(403);

    const adminExport = await fetch(`${srv.baseUrl}/api/admin/export`, {
      headers: { Cookie: adminCookie },
    });
    expect(adminExport.status).toBe(200);
    const exported = (await adminExport.json()) as { exercises: unknown[]; members: unknown[] };
    expect(Array.isArray(exported.exercises)).toBe(true);
    expect(Array.isArray(exported.members)).toBe(true);

    // Restore archived workout -> Sara receives a default target row
    const restoreRes = await fetch(`${srv.baseUrl}/api/exercises/kettlebell_swings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ active: true }),
    });
    expect(restoreRes.status).toBe(200);
    const afterRestore = (await restoreRes.json()) as {
      members: Array<{ username: string; targets: Record<string, { baseline: number }> }>;
    };
    const sara = afterRestore.members.find((m) => m.username === 'sara');
    expect(sara?.targets.kettlebell_swings?.baseline).toBe(45);

    // Guard against archiving the last remaining active exercise
    for (const id of ['pull_ups', 'dead_hang', 'push_ups']) {
      const r = await fetch(`${srv.baseUrl}/api/exercises/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ active: false }),
      });
      expect(r.status).toBe(200);
    }
    const lastArchive = await fetch(`${srv.baseUrl}/api/exercises/kettlebell_swings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ active: false }),
    });
    expect(lastArchive.status).toBe(400);

    // Update requiredExercisesPerSession & test clamping + invalid value handling
    const setReq2 = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ requiredExercisesPerSession: 2 }),
    });
    expect(setReq2.status).toBe(200);
    const boardReq2 = (await setReq2.json()) as {
      settings: { requiredExercisesPerSession: number };
    };
    expect(boardReq2.settings.requiredExercisesPerSession).toBe(2);

    const clampLow = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ requiredExercisesPerSession: 0 }),
    });
    expect(clampLow.status).toBe(200);
    expect(
      ((await clampLow.json()) as { settings: { requiredExercisesPerSession: number } }).settings
        .requiredExercisesPerSession,
    ).toBe(1);

    const clampHigh = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ requiredExercisesPerSession: 99 }),
    });
    expect(clampHigh.status).toBe(200);
    expect(
      ((await clampHigh.json()) as { settings: { requiredExercisesPerSession: number } }).settings
        .requiredExercisesPerSession,
    ).toBe(20);

    const invalidReq = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ requiredExercisesPerSession: 'not-a-number' }),
    });
    expect(invalidReq.status).toBe(400);
  });

  it('idempotently migrates existing v3 club_settings without required_exercises_per_session column', () => {
    const tmpFile = path.join(os.tmpdir(), `bar-club-idea003-migrate-${Date.now()}.sqlite`);
    try {
      // Simulate existing production DB created prior to IDEA-003
      const raw = new DatabaseSync(tmpFile);
      raw.exec(`
        CREATE TABLE club_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          club_name TEXT NOT NULL DEFAULT 'SPBarOffice',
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
        CREATE TABLE exercises (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          unit TEXT NOT NULL DEFAULT 'reps',
          default_baseline INTEGER NOT NULL,
          weekly_increment INTEGER NOT NULL DEFAULT 0,
          icon TEXT NOT NULL DEFAULT 'generic',
          sort_order INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
        INSERT INTO club_settings VALUES (1, 'SPBarOffice', 'weekdays', 'two', 5, 60, 10, 'JOIN', '2026-12-01T10:00:00Z');
        INSERT INTO users VALUES ('u1', 'roger', 'Roger', 'Data', '#1D5CE0', 'scrypt$00$00', 1, '2026-12-01', '2026-12-01T10:00:00Z');
        INSERT INTO exercises VALUES ('pull_ups', 'Pull-ups', 'reps', 5, 1, 'pullup', 0, 1, '2026-12-01T10:00:00Z');
      `);
      raw.close();

      // First open adds required_exercises_per_session defaulting to 3 and keeps existing settings/users
      const migrated1 = new BarClubDb(tmpFile);
      expect(migrated1.getSettings(true)).toMatchObject({
        clubName: 'SPBarOffice',
        schedule: 'weekdays',
        streakRule: 'two',
        requiredExercisesPerSession: 3,
        inviteCode: 'JOIN',
      });
      expect(migrated1.countUsers()).toBe(1);
      expect(migrated1.listExercises(true)).toHaveLength(1);
      migrated1.updateSettings({ requiredExercisesPerSession: 4 });
      migrated1.close();

      // Second open is idempotent and preserves customized value (4)
      const migrated2 = new BarClubDb(tmpFile);
      expect(migrated2.getSettings().requiredExercisesPerSession).toBe(4);
      expect(migrated2.listPublicUsers()[0].hiddenExerciseIds).toEqual([]);
      migrated2.close();
    } finally {
      for (const f of [tmpFile, `${tmpFile}-wal`, `${tmpFile}-shm`]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    }
  });

  it('allows users to hide/show workouts via profile while enforcing the minimum visible threshold', async () => {
    const srv = await startTestServer();
    cleanup = srv.close;

    const regAdmin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'roger',
        password: 'secret-password',
        name: 'Roger',
      }),
    });
    expect(regAdmin.status).toBe(201);
    const adminCookie = extractCookie(regAdmin);

    // Add 2 more workouts -> 5 active total, min 3 required
    await fetch(`${srv.baseUrl}/api/exercises`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Dips', unit: 'reps', defaultBaseline: 8, weeklyIncrement: 1, icon: 'dip' }),
    });
    await fetch(`${srv.baseUrl}/api/exercises`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Plank', unit: 'seconds', defaultBaseline: 45, weeklyIncrement: 5, icon: 'plank' }),
    });

    // Hiding 2 of 5 (leaving 3 visible) succeeds and persists
    const hideTwo = await fetch(`${srv.baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ hiddenExerciseIds: ['dead_hang', 'push_ups'] }),
    });
    expect(hideTwo.status).toBe(200);
    const afterHideTwo = (await hideTwo.json()) as {
      currentUser: { hiddenExerciseIds: string[] };
    };
    expect(afterHideTwo.currentUser.hiddenExerciseIds).toEqual(['dead_hang', 'push_ups']);

    // Hiding 3 of 5 (leaving only 2 visible < min 3) is rejected with 400
    const hideThree = await fetch(`${srv.baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ hiddenExerciseIds: ['dead_hang', 'push_ups', 'dips'] }),
    });
    expect(hideThree.status).toBe(400);
    const errBody = (await hideThree.json()) as { error: string };
    expect(errBody.error).toContain('at least 3');

    // Lowering club min to 2 allows hiding 3 of 5 (leaving 2 visible), still blocks hiding 4
    await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ requiredExercisesPerSession: 2 }),
    });
    const hideThreeNow = await fetch(`${srv.baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ hiddenExerciseIds: ['dead_hang', 'push_ups', 'dips'] }),
    });
    expect(hideThreeNow.status).toBe(200);

    const hideFour = await fetch(`${srv.baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ hiddenExerciseIds: ['dead_hang', 'push_ups', 'dips', 'plank'] }),
    });
    expect(hideFour.status).toBe(400);

    // Clearing hiddenExerciseIds restores full lineup
    const showAll = await fetch(`${srv.baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ hiddenExerciseIds: [] }),
    });
    expect(showAll.status).toBe(200);
    expect(
      ((await showAll.json()) as { currentUser: { hiddenExerciseIds: string[] } }).currentUser
        .hiddenExerciseIds,
    ).toEqual([]);
  });

  it('enforces live BeReal daily time blocks, preserves closed slots, ignores client X-Timezone spoofing, and validates admin block config (IDEA-010)', async () => {
    // Default club timezone Europe/Madrid (UTC+1 in Dec), default windows: AM 06:00-13:00, PM 13:00-19:00, Night 19:00-24:00
    let currentTime = new Date('2026-12-01T09:00:00Z'); // 10:00 Madrid (AM open)
    const srv = await startTestServer({ now: () => currentTime });
    cleanup = srv.close;

    const regAdmin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'admin-password',
        name: 'Admin',
      }),
    });
    expect(regAdmin.status).toBe(201);
    const adminCookie = extractCookie(regAdmin);

    const regMember = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'runner',
        password: 'runner-password',
        name: 'Runner',
      }),
    });
    expect(regMember.status).toBe(201);
    const memberCookie = extractCookie(regMember);

    // 1. Inside AM (10:00 Madrid): AM edit succeeds via slot endpoint
    const amOk = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true }),
    });
    expect(amOk.status).toBe(200);
    const amData = (await amOk.json()) as {
      dayLog: { am: { exercises: Record<string, { completed: boolean; completedAt?: string }> } };
    };
    const amSavedAt = amData.dayLog.am.exercises.pull_ups.completedAt;
    expect(amSavedAt).toBeTruthy();

    // 2. Inside AM: upcoming PM & Night rejected on both endpoints
    const pmTooEarly = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/pm`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(pmTooEarly.status).toBe(400);
    expect(((await pmTooEarly.json()) as { error: string }).error).toBe(
      'Afternoon PM opens at 13:00.',
    );

    const dayUpcomingNight = await fetch(`${srv.baseUrl}/api/logs/2026-12-01`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({
        am: { pull_ups: true, dead_hang: true },
        pm: {},
        night: { push_ups: true },
      }),
    });
    expect(dayUpcomingNight.status).toBe(400);
    expect(((await dayUpcomingNight.json()) as { error: string }).error).toBe(
      'Night opens at 19:00.',
    );

    // 3. Yesterday, older dates, tomorrow, and invalid calendar date rejected (0-day backfill!)
    const yesterdayRes = await fetch(`${srv.baseUrl}/api/logs/2026-11-30/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(yesterdayRes.status).toBe(400);
    expect(((await yesterdayRes.json()) as { error: string }).error).toBe(
      "You can only log workouts during today's active time block.",
    );

    const tomorrowRes = await fetch(`${srv.baseUrl}/api/logs/2026-12-02/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(tomorrowRes.status).toBe(400);
    expect(((await tomorrowRes.json()) as { error: string }).error).toBe(
      'Cannot log future dates.',
    );

    const invalidDateRes = await fetch(`${srv.baseUrl}/api/logs/2026-02-31/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(invalidDateRes.status).toBe(400);

    // 4. Advance to 13:00:00 Madrid (exact AM -> PM boundary): AM locks permanently, PM opens
    currentTime = new Date('2026-12-01T12:00:00Z'); // 13:00:00 Madrid

    // Attempting to modify closed AM fails with clear closing-time message
    const closedAmSlot = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true }),
    });
    expect(closedAmSlot.status).toBe(400);
    expect(((await closedAmSlot.json()) as { error: string }).error).toBe(
      'Morning AM closed at 13:00 and can no longer be changed.',
    );

    // Anti-spoofing: sending X-Timezone for America/New_York (where it's 07:00 AM) MUST NOT unlock AM!
    const spoofedAm = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/am`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: memberCookie,
        'X-Timezone': 'America/New_York',
      },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true }),
    });
    expect(spoofedAm.status).toBe(400);
    expect(((await spoofedAm.json()) as { error: string }).error).toBe(
      'Morning AM closed at 13:00 and can no longer be changed.',
    );

    // Full-day PUT that attempts to wipe closed AM is rejected and leaves AM untouched
    const wipeClosedAm = await fetch(`${srv.baseUrl}/api/logs/2026-12-01`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ am: {}, pm: { push_ups: true }, night: {} }),
    });
    expect(wipeClosedAm.status).toBe(400);
    expect(((await wipeClosedAm.json()) as { error: string }).error).toBe(
      'Morning AM closed at 13:00 and can no longer be changed.',
    );

    // Full-day PUT with unchanged AM + updated PM succeeds AND preserves AM's original timestamp!
    const pmViaDayPut = await fetch(`${srv.baseUrl}/api/logs/2026-12-01`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({
        am: { pull_ups: true, dead_hang: true },
        pm: { push_ups: true },
        night: {},
      }),
    });
    expect(pmViaDayPut.status).toBe(200);
    const afterPmDay = (await pmViaDayPut.json()) as {
      dayLog: {
        am: { exercises: Record<string, { completed: boolean; completedAt?: string }> };
        pm: { exercises: Record<string, { completed: boolean }> };
      };
    };
    expect(afterPmDay.dayLog.am.exercises.pull_ups.completed).toBe(true);
    expect(afterPmDay.dayLog.am.exercises.pull_ups.completedAt).toBe(amSavedAt);
    expect(afterPmDay.dayLog.pm.exercises.push_ups.completed).toBe(true);

    // Slot-scoped PM update also preserves closed AM untouched
    const pmViaSlotPut = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/pm`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true, push_ups: true }),
    });
    expect(pmViaSlotPut.status).toBe(200);
    const afterPmSlot = (await pmViaSlotPut.json()) as {
      dayLog: {
        am: { exercises: Record<string, { completed: boolean; completedAt?: string }> };
        pm: { exercises: Record<string, { completed: boolean }> };
      };
    };
    expect(afterPmSlot.dayLog.am.exercises.dead_hang.completed).toBe(true);
    expect(afterPmSlot.dayLog.am.exercises.pull_ups.completedAt).toBe(amSavedAt);
    expect(afterPmSlot.dayLog.pm.exercises.pull_ups.completed).toBe(true);

    // 5. Midnight 24:00 boundary: 23:59:59 Madrid -> Night still open; 00:00:00 next day -> Dec 1 locked!
    currentTime = new Date('2026-12-01T22:59:59Z'); // 23:59:59 Madrid
    const nightLastSecond = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/night`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(nightLastSecond.status).toBe(200);

    currentTime = new Date('2026-12-01T23:00:00Z'); // 00:00:00 Dec 2 Madrid
    const dec1AfterMidnight = await fetch(`${srv.baseUrl}/api/logs/2026-12-01/night`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true, push_ups: true }),
    });
    expect(dec1AfterMidnight.status).toBe(400);
    expect(((await dec1AfterMidnight.json()) as { error: string }).error).toBe(
      "You can only log workouts during today's active time block.",
    );

    const dec2BeforeAm = await fetch(`${srv.baseUrl}/api/logs/2026-12-02/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(dec2BeforeAm.status).toBe(400);
    expect(((await dec2BeforeAm.json()) as { error: string }).error).toBe(
      'Morning AM opens at 06:00.',
    );

    // 6. Admin configures custom windows with gaps + validates invalid payloads
    const nonAdminPatch = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ clubTimezone: 'UTC' }),
    });
    expect(nonAdminPatch.status).toBe(403);

    const badTz = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ clubTimezone: 'Mars/Olympus' }),
    });
    expect(badTz.status).toBe(400);

    const overlapWindows = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        sessionWindows: {
          am: { start: '06:00', end: '14:00' },
          pm: { start: '13:00', end: '19:00' },
          night: { start: '19:00', end: '24:00' },
        },
      }),
    });
    expect(overlapWindows.status).toBe(400);

    const invertedWindow = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        sessionWindows: {
          am: { start: '12:00', end: '08:00' },
          pm: { start: '13:00', end: '18:00' },
          night: { start: '19:00', end: '23:00' },
        },
      }),
    });
    expect(invertedWindow.status).toBe(400);

    // Valid custom schedule with between-block gaps & early night cutoff (23:00)
    const customGapRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        clubTimezone: 'Europe/Madrid',
        sessionWindows: {
          am: { start: '08:00', end: '12:00' },
          pm: { start: '13:00', end: '18:00' },
          night: { start: '19:00', end: '23:00' },
        },
      }),
    });
    expect(customGapRes.status).toBe(200);

    // 12:30 Madrid -> inside gap between AM (ends 12:00) and PM (starts 13:00)
    currentTime = new Date('2026-12-02T11:30:00Z');
    const gapDayPut = await fetch(`${srv.baseUrl}/api/logs/2026-12-02`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ am: {}, pm: {}, night: {} }),
    });
    expect(gapDayPut.status).toBe(400);
    expect(((await gapDayPut.json()) as { error: string }).error).toBe(
      'Afternoon PM opens at 13:00.',
    );

    // 23:15 Madrid -> after Night closed at 23:00
    currentTime = new Date('2026-12-02T22:15:00Z');
    const afterNightPut = await fetch(`${srv.baseUrl}/api/logs/2026-12-02/night`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(afterNightPut.status).toBe(400);
    expect(((await afterNightPut.json()) as { error: string }).error).toBe(
      'Night closed at 23:00 and can no longer be changed.',
    );

    // Changing clubTimezone to America/New_York (17:15 EST at 22:15 UTC) opens PM immediately!
    const nyTzRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ clubTimezone: 'America/New_York' }),
    });
    expect(nyTzRes.status).toBe(200);
    const nyPmOk = await fetch(`${srv.baseUrl}/api/logs/2026-12-02/pm`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(nyPmOk.status).toBe(200);
  });

  it('idempotently migrates pre-IDEA-010 club_settings without time block columns and preserves custom windows across restarts', () => {
    const tmpFile = path.join(os.tmpdir(), `bar-club-idea010-migrate-${Date.now()}.sqlite`);
    try {
      const raw = new DatabaseSync(tmpFile);
      raw.exec(`
        CREATE TABLE club_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          club_name TEXT NOT NULL DEFAULT 'SPBarOffice',
          schedule TEXT NOT NULL DEFAULT 'weekdays',
          streak_rule TEXT NOT NULL DEFAULT 'full',
          required_exercises_per_session INTEGER NOT NULL DEFAULT 3,
          pull_ups_target INTEGER NOT NULL DEFAULT 5,
          hang_seconds_target INTEGER NOT NULL DEFAULT 60,
          push_ups_target INTEGER NOT NULL DEFAULT 10,
          invite_code TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );
        INSERT INTO club_settings VALUES (1, 'SPBarOffice', 'everyday', 'two', 3, 5, 60, 10, 'JOIN26', '2026-12-01T10:00:00Z');
      `);
      raw.close();

      // First open migrates cleanly with defaults while preserving existing club settings
      const db1 = new BarClubDb(tmpFile);
      expect(db1.getSettings(true)).toMatchObject({
        clubName: 'SPBarOffice',
        schedule: 'everyday',
        streakRule: 'two',
        requiredExercisesPerSession: 3,
        clubTimezone: 'Europe/Madrid',
        sessionWindows: {
          am: { start: '06:00', end: '13:00' },
          pm: { start: '13:00', end: '19:00' },
          night: { start: '19:00', end: '24:00' },
        },
        inviteCode: 'JOIN26',
      });
      db1.updateSettings({
        clubTimezone: 'Europe/London',
        sessionWindows: {
          am: { start: '07:00', end: '12:00' },
          pm: { start: '13:00', end: '18:00' },
          night: { start: '19:30', end: '23:30' },
        },
      });
      db1.close();

      // Second open is idempotent and preserves customized windows and timezone
      const db2 = new BarClubDb(tmpFile);
      expect(db2.getSettings()).toMatchObject({
        clubTimezone: 'Europe/London',
        sessionWindows: {
          am: { start: '07:00', end: '12:00' },
          pm: { start: '13:00', end: '18:00' },
          night: { start: '19:30', end: '23:30' },
        },
      });
      db2.close();
    } finally {
      for (const f of [tmpFile, `${tmpFile}-wal`, `${tmpFile}-shm`]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    }
  });

  it('persists sessions across full server + SQLite close/restart and refreshes sliding cookies (IDEA-002)', async () => {
    const tmpFile = path.join(
      os.tmpdir(),
      `bar-club-session-persist-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`,
    );
    let currentTime = new Date('2026-12-01T12:00:00Z');
    let activeClose: (() => Promise<void>) | null = null;

    cleanup = async () => {
      if (activeClose) {
        await activeClose();
        activeClose = null;
      }
      for (const f of [tmpFile, `${tmpFile}-wal`, `${tmpFile}-shm`]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    };

    // --- Boot #1: register & log in ---
    const srv1 = await startTestServer({
      dbPath: tmpFile,
      cookieSecure: true,
      now: () => currentTime,
    });
    activeClose = srv1.close;

    const regRes = await fetch(`${srv1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alice',
        password: 'strong-password',
        name: 'Alice',
      }),
    });
    expect(regRes.status).toBe(201);
    const setCookie1 = regRes.headers.get('set-cookie') ?? '';
    expect(setCookie1).toContain('bar_club_session=');
    expect(setCookie1).toContain('HttpOnly');
    expect(setCookie1).toContain('SameSite=Lax');
    expect(setCookie1).toContain('Secure');
    expect(setCookie1).toContain('Max-Age=2592000');
    expect(setCookie1).toContain('Expires=Thu, 31 Dec 2026 12:00:00 GMT');
    expect(regRes.headers.get('cache-control')).toContain('no-store');
    expect(regRes.headers.get('vary')).toContain('Cookie');

    const sessionCookie = extractCookie(regRes);
    expect(srv1.db.countActiveSessions(currentTime)).toBe(1);

    // Fully close HTTP server #1 and SQLite DB #1 (checkpoints WAL cleanly)
    await srv1.close();
    activeClose = null;

    // --- Boot #2: fresh BarClubDb + createAppServer against the exact same SQLite file ---
    const srv2 = await startTestServer({
      dbPath: tmpFile,
      cookieSecure: true,
      now: () => currentTime,
    });
    activeClose = srv2.close;

    const boardRes = await fetch(`${srv2.baseUrl}/api/board`, {
      headers: { Cookie: sessionCookie },
    });
    expect(boardRes.status).toBe(200);
    expect(boardRes.headers.get('cache-control')).toContain('no-store');
    expect(boardRes.headers.get('vary')).toContain('Cookie');
    const boardAfterRestart = (await boardRes.json()) as {
      currentUser: { username: string; name: string } | null;
    };
    expect(boardAfterRestart.currentUser?.username).toBe('alice');

    // Authenticated /api/board re-affirms persistent cookie with both Max-Age and Expires
    const reaffirmedCookie = boardRes.headers.get('set-cookie') ?? '';
    expect(reaffirmedCookie).toContain(sessionCookie);
    expect(reaffirmedCookie).toContain('Max-Age=');
    expect(reaffirmedCookie).toContain('Expires=Thu, 31 Dec 2026 12:00:00 GMT');

    // --- Advance clock by 5 days to trigger sliding session refresh on a non-board endpoint ---
    // 12:00 UTC = 13:00 Europe/Madrid (PM window)
    currentTime = new Date('2026-12-06T12:00:00Z');
    const logRes = await fetch(`${srv2.baseUrl}/api/logs/2026-12-06/pm`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ pull_ups: true }),
    });
    expect(logRes.status).toBe(200);

    const refreshedCookie = logRes.headers.get('set-cookie') ?? '';
    expect(refreshedCookie).toContain(sessionCookie);
    expect(refreshedCookie).toContain('Max-Age=2592000');
    expect(refreshedCookie).toContain('Expires=Tue, 05 Jan 2027 12:00:00 GMT');

    // Close & boot #3 to confirm the refreshed expiry persisted in SQLite
    await srv2.close();
    activeClose = null;

    const srv3 = await startTestServer({
      dbPath: tmpFile,
      cookieSecure: true,
      now: () => new Date('2027-01-03T12:00:00Z'), // past original Dec 31 expiry, within refreshed Jan 5 expiry!
    });
    activeClose = srv3.close;

    const stillLoggedIn = await fetch(`${srv3.baseUrl}/api/board`, {
      headers: { Cookie: sessionCookie },
    });
    expect(stillLoggedIn.status).toBe(200);
    const board3 = (await stillLoggedIn.json()) as {
      currentUser: { username: string } | null;
    };
    expect(board3.currentUser?.username).toBe('alice');

    // Logout clears cookie with both Max-Age=0 and Expires epoch, and deletes session in SQLite
    const logoutRes = await fetch(`${srv3.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookie },
    });
    expect(logoutRes.status).toBe(200);
    const clearCookie = logoutRes.headers.get('set-cookie') ?? '';
    expect(clearCookie).toContain('Max-Age=0');
    expect(clearCookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');

    const afterLogout = await fetch(`${srv3.baseUrl}/api/board`, {
      headers: { Cookie: sessionCookie },
    });
    const boardAfterLogout = (await afterLogout.json()) as { currentUser: unknown };
    expect(boardAfterLogout.currentUser).toBeNull();
  });

  it('enforces earned weekly progression across qualifying, partial, and PTO weeks with 100% server/client target parity (IDEA-007)', async () => {
    // Start Monday 2026-11-30 (Week 1)
    let currentTime = new Date('2026-11-30T09:00:00Z'); // 10:00 Madrid (AM)
    const srv = await startTestServer({ now: () => currentTime });
    cleanup = srv.close;

    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'roger',
        password: 'secret-password',
        name: 'Roger',
        baselines: { pull_ups: 5, dead_hang: 60, push_ups: 10 },
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractCookie(regRes);

    const logFullDay = async (dateKey: string) => {
      const checks = { pull_ups: true, dead_hang: true, push_ups: true };
      const slotTimes: Array<[string, string]> = [
        ['am', `${dateKey}T09:00:00Z`], // 10:00 Madrid
        ['pm', `${dateKey}T14:00:00Z`], // 15:00 Madrid
        ['night', `${dateKey}T20:00:00Z`], // 21:00 Madrid
      ];
      let lastDayLog: {
        am: { exercises: Record<string, { completed: boolean; target: number }> };
        pm: { exercises: Record<string, { completed: boolean; target: number }> };
        night: { exercises: Record<string, { completed: boolean; target: number }> };
      } | null = null;
      for (const [slot, iso] of slotTimes) {
        currentTime = new Date(iso);
        const r = await fetch(`${srv.baseUrl}/api/logs/${dateKey}/${slot}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify(checks),
        });
        expect(r.status).toBe(200);
        lastDayLog = ((await r.json()) as { dayLog: typeof lastDayLog }).dayLog;
      }
      return lastDayLog!;
    };

    const fetchBoardState = async () => {
      const r = await fetch(`${srv.baseUrl}/api/board`, { headers: { Cookie: cookie } });
      expect(r.status).toBe(200);
      return (await r.json()) as {
        settings: { weeklyProgressionMinDays: number };
        exercises: ExerciseDefinition[];
        currentUser: Member;
      };
    };

    const assertServerClientParity = (
      board: { exercises: ExerciseDefinition[]; currentUser: Member },
      dateKey: string,
      expected: Record<string, number>,
    ) => {
      for (const [exId, expectedVal] of Object.entries(expected)) {
        const ex = board.exercises.find((e) => e.id === exId)!;
        // Client target helper
        expect(getUserExerciseTarget(board.currentUser, ex, dateKey).target).toBe(expectedVal);
        // Server target helper
        expect(
          computeTargetForDate(ex, board.currentUser.targets[exId], board.currentUser.joinedAt, dateKey),
        ).toBe(expectedVal);
      }
    };

    // Week 1 (Nov 30 - Dec 6): default threshold is 3 qualifying days -> log 3 full days
    const b1 = await fetchBoardState();
    expect(b1.settings.weeklyProgressionMinDays).toBe(3);
    assertServerClientParity(b1, '2026-11-30', { pull_ups: 5, dead_hang: 60, push_ups: 10 });

    const w1Day1 = await logFullDay('2026-11-30');
    expect(w1Day1.am.exercises.pull_ups.target).toBe(5);
    await logFullDay('2026-12-01');
    await logFullDay('2026-12-02');

    // Exact Sunday 23:59:59 Europe/Madrid (22:59:59 UTC): STILL Week 1 -> targets stay 5/60/10!
    currentTime = new Date('2026-12-06T22:59:59Z');
    const b1SundayEnd = await fetchBoardState();
    assertServerClientParity(b1SundayEnd, '2026-12-06', { pull_ups: 5, dead_hang: 60, push_ups: 10 });

    // Week 2 exact Monday 00:00:00 Europe/Madrid (23:00:00 UTC Dec 6): earned +1 / +5s / +1!
    currentTime = new Date('2026-12-06T23:00:00Z');
    const b2 = await fetchBoardState();
    assertServerClientParity(b2, '2026-12-07', { pull_ups: 6, dead_hang: 65, push_ups: 11 });
    expect(b2.currentUser.targets.pull_ups.lastLeveledUpWeek).toBe('2026-12-07');

    // Week 2: only complete 2 qualifying days (below threshold 3)
    const w2Day1 = await logFullDay('2026-12-07');
    expect(w2Day1.am.exercises.pull_ups.target).toBe(6);
    expect(w2Day1.am.exercises.dead_hang.target).toBe(65);
    await logFullDay('2026-12-08');

    // Week 3 (Mon Dec 14): missed threshold -> targets stay FLAT!
    currentTime = new Date('2026-12-14T09:00:00Z');
    const b3 = await fetchBoardState();
    assertServerClientParity(b3, '2026-12-14', { pull_ups: 6, dead_hang: 65, push_ups: 11 });
    expect(b3.currentUser.targets.pull_ups.lastLeveledUpWeek).toBe('2026-12-07');

    // Weeks 3 & 4: complete PTO (0 logs for 2 full weeks!) -> Week 5 (Mon Dec 28) MUST STILL BE FLAT!
    currentTime = new Date('2026-12-28T09:00:00Z');
    const b5 = await fetchBoardState();
    assertServerClientParity(b5, '2026-12-28', { pull_ups: 6, dead_hang: 65, push_ups: 11 });

    // Week 5: log 3 qualifying days (including Saturday weekend bonus!)
    const w5Day1 = await logFullDay('2026-12-28');
    expect(w5Day1.am.exercises.pull_ups.target).toBe(6);
    await logFullDay('2026-12-30');
    await logFullDay('2027-01-02'); // Saturday weekend bonus counts!

    // Week 6 (Mon 2027-01-04): earned next step up -> 7 / 70s / 12!
    currentTime = new Date('2027-01-04T09:00:00Z');
    const b6 = await fetchBoardState();
    assertServerClientParity(b6, '2027-01-04', { pull_ups: 7, dead_hang: 70, push_ups: 12 });
    expect(b6.currentUser.targets.pull_ups.lastLeveledUpWeek).toBe('2027-01-04');

    const w6Day1 = await logFullDay('2027-01-04');
    expect(w6Day1.am.exercises.pull_ups.target).toBe(7);
    expect(w6Day1.am.exercises.dead_hang.target).toBe(70);
    expect(w6Day1.am.exercises.push_ups.target).toBe(12);
  });

  it('supports staying at last completed numbers (even after a Monday bump & partial Monday log), per-exercise hold/step-back, and clean resume (IDEA-007)', async () => {
    let currentTime = new Date('2026-11-30T09:00:00Z');
    const srv = await startTestServer({ now: () => currentTime });
    cleanup = srv.close;

    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'maya',
        password: 'secret-password',
        name: 'Maya',
        baselines: { pull_ups: 5, dead_hang: 60, push_ups: 10 },
      }),
    });
    const cookie = extractCookie(regRes);

    // Unauthenticated & invalid progression requests rejected cleanly
    const unauthProg = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'hold_last' }),
    });
    expect(unauthProg.status).toBe(401);

    const badAction = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'invalid_action' }),
    });
    expect(badAction.status).toBe(400);

    const unknownEx = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'hold_last', exerciseId: 'does_not_exist' }),
    });
    expect(unknownEx.status).toBe(404);

    const logDay = async (dateKey: string) => {
      const checks = { pull_ups: true, dead_hang: true, push_ups: true };
      for (const [slot, iso] of [
        ['am', `${dateKey}T09:00:00Z`],
        ['pm', `${dateKey}T14:00:00Z`],
        ['night', `${dateKey}T20:00:00Z`],
      ] as const) {
        currentTime = new Date(iso);
        const r = await fetch(`${srv.baseUrl}/api/logs/${dateKey}/${slot}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify(checks),
        });
        expect(r.status).toBe(200);
      }
    };

    // Week 1 (5/60/10): complete 3 qualifying days -> Monday Week 2 bumps to 6/65/11
    await logDay('2026-11-30');
    await logDay('2026-12-01');
    await logDay('2026-12-02');

    // Week 2 (6/65/11): complete 3 qualifying days -> Monday Week 3 bumps to 7/70/12
    await logDay('2026-12-07');
    await logDay('2026-12-08');
    await logDay('2026-12-09');

    // Week 3 Monday AM (Dec 14, 10:00 Madrid): Maya sees bumped targets 7/70/12 and struggles through AM!
    currentTime = new Date('2026-12-14T09:00:00Z');
    const amBumped = await fetch(`${srv.baseUrl}/api/logs/2026-12-14/am`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true }),
    });
    expect(amBumped.status).toBe(200);
    const amLogData = (await amBumped.json()) as {
      dayLog: { am: { exercises: Record<string, { target: number }> } };
    };
    expect(amLogData.dayLog.am.exercises.pull_ups.target).toBe(7);

    // Maya realizes 7/70/12 is too steep and taps "Stay at last numbers"
    const holdRes = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'hold_last' }),
    });
    expect(holdRes.status).toBe(200);
    const heldBoard = (await holdRes.json()) as {
      exercises: ExerciseDefinition[];
      currentUser: Member;
      logs: Record<string, Record<string, { am: { exercises: Record<string, { target: number }> } }>>;
    };
    // Dropped back to last week's completed numbers (6/65/11) and marked holding!
    const pullEx = heldBoard.exercises.find((e) => e.id === 'pull_ups')!;
    const hangEx = heldBoard.exercises.find((e) => e.id === 'dead_hang')!;
    const pushEx = heldBoard.exercises.find((e) => e.id === 'push_ups')!;
    expect(getUserExerciseTarget(heldBoard.currentUser, pullEx, '2026-12-14').target).toBe(6);
    expect(getUserExerciseTarget(heldBoard.currentUser, hangEx, '2026-12-14').target).toBe(65);
    expect(getUserExerciseTarget(heldBoard.currentUser, pushEx, '2026-12-14').target).toBe(11);
    expect(heldBoard.currentUser.targets.pull_ups.holdProgression).toBe(true);
    // Monday AM's already-completed snapshot remains 7 (untouched history!)
    expect(heldBoard.logs[heldBoard.currentUser.id]['2026-12-14'].am.exercises.pull_ups.target).toBe(7);

    // Calling hold_last a second time is idempotent (stays at 6, does NOT keep dropping to 5!)
    const holdAgain = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'hold_last' }),
    });
    const heldAgainBoard = (await holdAgain.json()) as { currentUser: Member };
    expect(getUserExerciseTarget(heldAgainBoard.currentUser, pullEx, '2026-12-14').target).toBe(6);

    // Monday PM logs at the stepped-back target (6/65/11)!
    currentTime = new Date('2026-12-14T14:00:00Z');
    const pmRes = await fetch(`${srv.baseUrl}/api/logs/2026-12-14/pm`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true }),
    });
    const pmData = (await pmRes.json()) as {
      dayLog: { pm: { exercises: Record<string, { target: number }> } };
    };
    expect(pmData.dayLog.pm.exercises.pull_ups.target).toBe(6);
    expect(pmData.dayLog.pm.exercises.dead_hang.target).toBe(65);
    expect(pmData.dayLog.pm.exercises.push_ups.target).toBe(11);

    // Finish 3 qualifying days in Week 3 while holding -> Week 4 Monday (Dec 21) MUST stay flat at 6/65/11!
    currentTime = new Date('2026-12-14T20:00:00Z');
    await fetch(`${srv.baseUrl}/api/logs/2026-12-14/night`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true }),
    });
    await logDay('2026-12-15');
    await logDay('2026-12-16');

    currentTime = new Date('2026-12-21T09:00:00Z');
    const w4Board = (await (
      await fetch(`${srv.baseUrl}/api/board`, { headers: { Cookie: cookie } })
    ).json()) as { currentUser: Member };
    expect(getUserExerciseTarget(w4Board.currentUser, pullEx, '2026-12-21').target).toBe(6);
    expect(getUserExerciseTarget(w4Board.currentUser, hangEx, '2026-12-21').target).toBe(65);
    expect(getUserExerciseTarget(w4Board.currentUser, pushEx, '2026-12-21').target).toBe(11);

    // Per-exercise resume: resume ONLY dead_hang mid-week -> no immediate jump (stays 65), pull_ups stays held
    const resumeHang = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'resume', exerciseId: 'dead_hang' }),
    });
    expect(resumeHang.status).toBe(200);
    const afterResumeHang = (await resumeHang.json()) as { currentUser: Member };
    expect(afterResumeHang.currentUser.targets.dead_hang.holdProgression).toBe(false);
    expect(afterResumeHang.currentUser.targets.pull_ups.holdProgression).toBe(true);
    expect(getUserExerciseTarget(afterResumeHang.currentUser, hangEx, '2026-12-21').target).toBe(65);

    // Qualify in Week 4 -> Week 5 Monday (Dec 28): ONLY dead_hang climbs (65 -> 70)! Pull-ups stays 6!
    await logDay('2026-12-21');
    await logDay('2026-12-22');
    await logDay('2026-12-23');

    currentTime = new Date('2026-12-28T09:00:00Z');
    const w5Board = (await (
      await fetch(`${srv.baseUrl}/api/board`, { headers: { Cookie: cookie } })
    ).json()) as { currentUser: Member };
    expect(getUserExerciseTarget(w5Board.currentUser, pullEx, '2026-12-28').target).toBe(6);
    expect(getUserExerciseTarget(w5Board.currentUser, hangEx, '2026-12-28').target).toBe(70);
    expect(getUserExerciseTarget(w5Board.currentUser, pushEx, '2026-12-28').target).toBe(11);

    // Explicit hold_current on dead_hang freezes at 70 without stepping back
    const holdCurrentRes = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'hold_current', exerciseId: 'dead_hang' }),
    });
    expect(holdCurrentRes.status).toBe(200);
    const afterHoldCurrent = (await holdCurrentRes.json()) as { currentUser: Member };
    expect(getUserExerciseTarget(afterHoldCurrent.currentUser, hangEx, '2026-12-28').target).toBe(70);
    expect(afterHoldCurrent.currentUser.targets.dead_hang.holdProgression).toBe(true);

    // Explicit step_back on dead_hang drops 70 -> 65 and holds
    const stepBackRes = await fetch(`${srv.baseUrl}/api/auth/progression`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'step_back', exerciseId: 'dead_hang' }),
    });
    expect(stepBackRes.status).toBe(200);
    const afterStepBack = (await stepBackRes.json()) as { currentUser: Member };
    expect(getUserExerciseTarget(afterStepBack.currentUser, hangEx, '2026-12-28').target).toBe(65);
    expect(afterStepBack.currentUser.targets.dead_hang.holdProgression).toBe(true);
  });

  it('allows admin to configure weeklyProgressionMinDays with validation, clamping, and non-retroactive rule changes (IDEA-007)', async () => {
    let currentTime = new Date('2026-11-30T09:00:00Z');
    const srv = await startTestServer({ now: () => currentTime });
    cleanup = srv.close;

    const regAdmin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'admin-password',
        name: 'Admin',
        baselines: { pull_ups: 5, dead_hang: 60, push_ups: 10 },
      }),
    });
    const adminCookie = extractCookie(regAdmin);

    const regMember = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alex',
        password: 'alex-password',
        name: 'Alex',
      }),
    });
    const memberCookie = extractCookie(regMember);

    // Non-admin rejected
    const forbidden = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ weeklyProgressionMinDays: 4 }),
    });
    expect(forbidden.status).toBe(403);

    // Invalid non-number rejected
    const invalid = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ weeklyProgressionMinDays: 'abc' }),
    });
    expect(invalid.status).toBe(400);

    // Clamping 0 -> 1 and 99 -> 7
    const clampLow = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ weeklyProgressionMinDays: 0 }),
    });
    expect(((await clampLow.json()) as { settings: { weeklyProgressionMinDays: number } }).settings.weeklyProgressionMinDays).toBe(1);

    const clampHigh = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ weeklyProgressionMinDays: 99 }),
    });
    expect(((await clampHigh.json()) as { settings: { weeklyProgressionMinDays: number } }).settings.weeklyProgressionMinDays).toBe(7);

    // Set requirement to 2 qualifying days/week for Week 1
    await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ weeklyProgressionMinDays: 2 }),
    });

    // Admin logs 2 qualifying days in Week 1
    const all3 = { pull_ups: true, dead_hang: true, push_ups: true };
    for (const dateKey of ['2026-11-30', '2026-12-01']) {
      for (const [slot, iso] of [
        ['am', `${dateKey}T09:00:00Z`],
        ['pm', `${dateKey}T14:00:00Z`],
        ['night', `${dateKey}T20:00:00Z`],
      ] as const) {
        currentTime = new Date(iso);
        await fetch(`${srv.baseUrl}/api/logs/${dateKey}/${slot}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify(all3),
        });
      }
    }

    // Advance to Monday Week 2 (Dec 7) -> Admin raises requirement to 5 BEFORE fetching /api/board!
    // Because updateSettings finalizes prior finished weeks under the old rule (2) first,
    // Admin still earns Week 1's bump (5 -> 6), while Week 2 now requires 5 days!
    currentTime = new Date('2026-12-07T09:00:00Z');
    const raiseRuleRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ weeklyProgressionMinDays: 5 }),
    });
    expect(raiseRuleRes.status).toBe(200);
    const boardAfterRaise = (await raiseRuleRes.json()) as {
      settings: { weeklyProgressionMinDays: number };
      exercises: ExerciseDefinition[];
      currentUser: Member;
    };
    expect(boardAfterRaise.settings.weeklyProgressionMinDays).toBe(5);
    const pullEx = boardAfterRaise.exercises.find((e) => e.id === 'pull_ups')!;
    expect(getUserExerciseTarget(boardAfterRaise.currentUser, pullEx, '2026-12-07').target).toBe(6);

    // Log 3 qualifying days in Week 2 (< new threshold 5) -> Week 3 Monday stays flat at 6!
    for (const dateKey of ['2026-12-07', '2026-12-08', '2026-12-09']) {
      for (const [slot, iso] of [
        ['am', `${dateKey}T09:00:00Z`],
        ['pm', `${dateKey}T14:00:00Z`],
        ['night', `${dateKey}T20:00:00Z`],
      ] as const) {
        currentTime = new Date(iso);
        await fetch(`${srv.baseUrl}/api/logs/${dateKey}/${slot}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify(all3),
        });
      }
    }

    currentTime = new Date('2026-12-14T09:00:00Z');
    const w3Board = (await (
      await fetch(`${srv.baseUrl}/api/board`, { headers: { Cookie: adminCookie } })
    ).json()) as { currentUser: Member };
    expect(getUserExerciseTarget(w3Board.currentUser, pullEx, '2026-12-14').target).toBe(6);
  });

  it('idempotently migrates pre-IDEA-007 SQLite DB preserving historical log snapshots and continuous active targets', () => {
    const tmpFile = path.join(os.tmpdir(), `bar-club-idea007-migrate-${Date.now()}.sqlite`);
    try {
      // Simulate existing production DB right after IDEA-010 (before IDEA-007 columns existed)
      const raw = new DatabaseSync(tmpFile);
      raw.exec(`
        CREATE TABLE club_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          club_name TEXT NOT NULL DEFAULT 'SPBarOffice',
          schedule TEXT NOT NULL DEFAULT 'weekdays',
          streak_rule TEXT NOT NULL DEFAULT 'full',
          required_exercises_per_session INTEGER NOT NULL DEFAULT 3,
          club_timezone TEXT NOT NULL DEFAULT 'Europe/Madrid',
          am_start TEXT NOT NULL DEFAULT '06:00',
          am_end TEXT NOT NULL DEFAULT '13:00',
          pm_start TEXT NOT NULL DEFAULT '13:00',
          pm_end TEXT NOT NULL DEFAULT '19:00',
          night_start TEXT NOT NULL DEFAULT '19:00',
          night_end TEXT NOT NULL DEFAULT '24:00',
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
          hidden_exercise_ids TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        );
        CREATE TABLE exercises (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          unit TEXT NOT NULL DEFAULT 'reps',
          default_baseline INTEGER NOT NULL,
          weekly_increment INTEGER NOT NULL DEFAULT 0,
          icon TEXT NOT NULL DEFAULT 'generic',
          sort_order INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
        CREATE TABLE user_exercise_targets (
          user_id TEXT NOT NULL,
          exercise_id TEXT NOT NULL,
          baseline INTEGER NOT NULL,
          started_at TEXT NOT NULL,
          PRIMARY KEY (user_id, exercise_id)
        );
        CREATE TABLE exercise_logs (
          user_id TEXT NOT NULL,
          date_key TEXT NOT NULL,
          slot TEXT NOT NULL,
          exercise_id TEXT NOT NULL,
          completed INTEGER NOT NULL DEFAULT 1,
          target_value INTEGER NOT NULL,
          completed_at TEXT NOT NULL,
          PRIMARY KEY (user_id, date_key, slot, exercise_id)
        );
        INSERT INTO club_settings VALUES (
          1, 'SPBarOffice', 'weekdays', 'full', 3, 'Europe/Madrid',
          '06:00', '13:00', '13:00', '19:00', '19:00', '24:00',
          5, 60, 10, 'JOIN', '2026-11-09T10:00:00Z'
        );
        INSERT INTO users VALUES (
          'u1', 'roger', 'Roger', 'Data Eng', '#1D5CE0', 'scrypt$00$00', 1, '2026-11-09', '[]', '2026-11-09T10:00:00Z'
        );
        INSERT INTO exercises VALUES
          ('pull_ups', 'Pull-ups', 'reps', 5, 1, 'pullup', 0, 1, '2026-11-09T10:00:00Z'),
          ('dead_hang', 'Dead Hang', 'seconds', 60, 5, 'hang', 1, 1, '2026-11-09T10:00:00Z'),
          ('push_ups', 'Push-ups', 'reps', 10, 1, 'pushup', 2, 1, '2026-11-09T10:00:00Z');
        INSERT INTO user_exercise_targets VALUES
          ('u1', 'pull_ups', 5, '2026-11-09'),
          ('u1', 'dead_hang', 60, '2026-11-09'),
          ('u1', 'push_ups', 10, '2026-11-09');
        -- Historical Week 2 log snapshot (Nov 16 -> 6 pull-ups) must stay untouched!
        INSERT INTO exercise_logs VALUES
          ('u1', '2026-11-16', 'am', 'pull_ups', 1, 6, '2026-11-16T09:00:00Z');
      `);
      raw.close();

      // Open on Tuesday 2026-12-01 (3 weeks after 2026-11-09):
      // Pre-IDEA-007 target was 5 + 3*1 = 8 pull-ups, 60 + 3*5 = 75s hang, 10 + 3*1 = 13 push-ups.
      const deployNow = new Date('2026-12-01T10:00:00Z');
      const db1 = new BarClubDb(tmpFile, { now: () => deployNow });
      expect(db1.getSettings().weeklyProgressionMinDays).toBe(3);

      const u1Before = db1.listPublicUsers(deployNow)[0];
      expect(u1Before.targets.pull_ups).toMatchObject({
        baseline: 5,
        currentLevel: 3,
        earnedIncrement: 3,
        holdProgression: false,
        lastEvaluatedWeek: '2026-11-30',
      });
      // Historical log snapshot completely untouched!
      expect(db1.getAllLogs().u1['2026-11-16'].am.exercises.pull_ups.target).toBe(6);

      // Next Monday (Dec 7) with 0 qualifying days in Nov 30 week -> stays flat at 8 (no blind climb to 9!)
      const nextMonday = new Date('2026-12-07T10:00:00Z');
      db1.syncWeeklyProgression(nextMonday);
      const u1NextMon = db1.listPublicUsers(nextMonday)[0];
      expect(u1NextMon.targets.pull_ups.earnedIncrement).toBe(3);
      expect(u1NextMon.targets.pull_ups.lastEvaluatedWeek).toBe('2026-12-07');

      // Customize weekly threshold & hold pull-ups, then re-open DB to verify idempotency
      db1.updateSettings({ weeklyProgressionMinDays: 4 }, nextMonday);
      db1.updateUserProgression('u1', { action: 'hold_last', exerciseId: 'pull_ups' }, nextMonday);
      db1.close();

      const db2 = new BarClubDb(tmpFile, { now: () => nextMonday });
      expect(db2.getSettings().weeklyProgressionMinDays).toBe(4);
      const u1Reopened = db2.listPublicUsers(nextMonday)[0];
      // Dropped to last completed historical target (6) and persisted hold across restart!
      expect(u1Reopened.targets.pull_ups.holdProgression).toBe(true);
      expect(u1Reopened.targets.pull_ups.baseline + u1Reopened.targets.pull_ups.earnedIncrement).toBe(6);
      expect(db2.getAllLogs().u1['2026-11-16'].am.exercises.pull_ups.target).toBe(6);
      db2.close();
    } finally {
      for (const f of [tmpFile, `${tmpFile}-wal`, `${tmpFile}-shm`]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    }
  });

  it('IDEA-008: unlocks badges permanently on session logs, supports pinning, Admin Badge Studio, manual 3D-print grants & physical status tracking', async () => {
    // 2026-12-01 12:50 Europe/Madrid (UTC+1 -> 11:50Z): AM block open (10 min before 13:00 lock -> BeReal Clutch!)
    const fixedNow = new Date('2026-12-01T11:50:00.000Z');
    const { db, baseUrl, close } = await startTestServer({ now: () => fixedNow });
    const api = async (
      route: string,
      opts: { method?: string; cookie?: string; body?: unknown } = {},
    ) => {
      const res = await fetch(`${baseUrl}${route}`, {
        method: opts.method ?? 'GET',
        headers: {
          ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
          ...(opts.cookie ? { Cookie: opts.cookie } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
      const data = await res.json();
      return { res, status: res.status, data };
    };

    try {
      // Register Admin (first user) and regular member
      const adminReg = await api('/api/auth/register', {
        method: 'POST',
        body: {
          username: 'admin_ru',
          password: 'password123',
          name: 'Ru Admin',
          role: 'Data Eng',
          color: '#1D5CE0',
        },
      });
      expect(adminReg.status).toBe(201);
      const adminCookie = extractCookie(adminReg.res);
      const adminBoard = adminReg.data as {
        currentUser: { id: string };
        badges: Array<{ id: string; isPhysical: boolean }>;
        userBadges: Array<{ userId: string; badgeId: string }>;
      };

      // Verify core physical 3D-print editions are seeded out of the box
      const physicalIds = adminBoard.badges.filter((b) => b.isPhysical).map((b) => b.id);
      expect(physicalIds).toEqual(
        expect.arrayContaining(['iron_month', 'sweep_10', 'century_club', 'founding_bar']),
      );

      const memberReg = await api('/api/auth/register', {
        method: 'POST',
        body: {
          username: 'alex_m',
          password: 'password123',
          name: 'Alex',
          role: 'Design',
          color: '#147D55',
        },
      });
      expect(memberReg.status).toBe(201);
      const memberCookie = extractCookie(memberReg.res);
      const memberId = (memberReg.data as { currentUser: { id: string } }).currentUser.id;

      // Logging first AM session unlocks `first_set` immediately in the response!
      const logRes = await api('/api/logs/2026-12-01/am', {
        method: 'PUT',
        cookie: memberCookie,
        body: { pull_ups: true, dead_hang: true, push_ups: true },
      });
      expect(logRes.status).toBe(200);
      const newlyUnlocked = (
        logRes.data as { newlyUnlockedBadges: Array<{ badgeId: string; editionNumber: number }> }
      ).newlyUnlockedBadges;
      expect(newlyUnlocked.some((b) => b.badgeId === 'first_set')).toBe(true);
      expect(newlyUnlocked.find((b) => b.badgeId === 'first_set')?.editionNumber).toBe(1);

      // Unchecking exercises must NEVER revoke an already-unlocked badge
      const uncheckRes = await api('/api/logs/2026-12-01/am', {
        method: 'PUT',
        cookie: memberCookie,
        body: { pull_ups: false, dead_hang: false, push_ups: false },
      });
      expect(uncheckRes.status).toBe(200);
      expect(db.listUserBadges(memberId).some((b) => b.badgeId === 'first_set')).toBe(true);

      // Member can pin an owned badge, but cannot pin an unowned badge
      const badPin = await api('/api/badges/pin', {
        method: 'PATCH',
        cookie: memberCookie,
        body: { badgeId: 'iron_month' },
      });
      expect(badPin.status).toBe(400);

      const goodPin = await api('/api/badges/pin', {
        method: 'PATCH',
        cookie: memberCookie,
        body: { badgeId: 'first_set' },
      });
      expect(goodPin.status).toBe(200);
      expect(
        (goodPin.data as { currentUser: { pinnedBadgeId: string } }).currentUser.pinnedBadgeId,
      ).toBe('first_set');

      // Non-admin is blocked from creating or granting badges
      const nonAdminCreate = await api('/api/badges', {
        method: 'POST',
        cookie: memberCookie,
        body: { name: 'Hack Badge', description: 'Nope', rule: { type: 'manual' } },
      });
      expect(nonAdminCreate.status).toBe(403);

      // Admin grants manual 3D-printed Founding Bar with engraved dedication -> enters print queue
      const grantRes = await api('/api/badges/founding_bar/grant', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          userId: memberId,
          dedication: 'First crew on the office bar!',
          physicalStatus: 'queued',
        },
      });
      expect(grantRes.status).toBe(200);
      const granted = (
        grantRes.data as {
          awarded: { editionNumber: number; dedication: string; physicalStatus: string };
        }
      ).awarded;
      expect(granted.editionNumber).toBe(1);
      expect(granted.dedication).toBe('First crew on the office bar!');
      expect(granted.physicalStatus).toBe('queued');

      // Admin advances physical print queue: queued -> handed_over
      const printedRes = await api(
        `/api/admin/user-badges/${encodeURIComponent(memberId)}/founding_bar/physical`,
        {
          method: 'PATCH',
          cookie: adminCookie,
          body: { status: 'handed_over' },
        },
      );
      expect(printedRes.status).toBe(200);
      const afterHandover = db.listUserBadges(memberId).find((b) => b.badgeId === 'founding_bar');
      expect(afterHandover?.physicalStatus).toBe('handed_over');

      // Re-log Alex's session so custom backfill test matches
      await api('/api/logs/2026-12-01/am', {
        method: 'PUT',
        cookie: memberCookie,
        body: { pull_ups: true, dead_hang: true, push_ups: true },
      });

      // Admin creates a custom date-range sprint badge with retroactive backfill enabled
      const customRes = await api('/api/badges', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          name: 'Dec 1 Opener',
          description: 'Log 1 set on December 1',
          shape: 'squircle',
          material: 'enamel_pm',
          icon: 'bolt',
          isPhysical: true,
          backfillExisting: true,
          rule: { type: 'date_range_sessions', startDate: '2026-12-01', endDate: '2026-12-01', min: 1 },
        },
      });
      expect(customRes.status).toBe(201);
      const customPayload = customRes.data as {
        createdBadge: { id: string; source: string; isPhysical: boolean };
        newlyAwardedCount: number;
      };
      expect(customPayload.createdBadge.source).toBe('custom');
      expect(customPayload.createdBadge.isPhysical).toBe(true);
      expect(customPayload.newlyAwardedCount).toBe(1);
      const backfilled = db
        .listUserBadges(memberId)
        .find((b) => b.badgeId === customPayload.createdBadge.id);
      expect(backfilled?.physicalStatus).toBe('queued');
    } finally {
      await close();
    }
  });

  it('IDEA-008: chronologically backfills earned badges & fair edition numbers (#01 before #02) on migration', () => {
    const tmpFile = path.join(
      os.tmpdir(),
      `bar-club-badges-backfill-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`,
    );
    try {
      const raw = new DatabaseSync(tmpFile);
      raw.exec(`
        CREATE TABLE club_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          club_name TEXT NOT NULL,
          schedule TEXT NOT NULL,
          streak_rule TEXT NOT NULL,
          required_exercises_per_session INTEGER NOT NULL,
          weekly_progression_min_days INTEGER NOT NULL,
          club_timezone TEXT NOT NULL,
          am_start TEXT NOT NULL,
          am_end TEXT NOT NULL,
          pm_start TEXT NOT NULL,
          pm_end TEXT NOT NULL,
          night_start TEXT NOT NULL,
          night_end TEXT NOT NULL,
          pull_ups_target INTEGER NOT NULL,
          hang_seconds_target INTEGER NOT NULL,
          push_ups_target INTEGER NOT NULL,
          invite_code TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          display_name TEXT NOT NULL,
          role TEXT NOT NULL,
          color TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          is_admin INTEGER NOT NULL,
          joined_at TEXT NOT NULL,
          hidden_exercise_ids TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        );
        CREATE TABLE exercises (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          unit TEXT NOT NULL,
          default_baseline INTEGER NOT NULL,
          weekly_increment INTEGER NOT NULL,
          icon TEXT NOT NULL,
          sort_order INTEGER NOT NULL,
          active INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE user_exercise_targets (
          user_id TEXT NOT NULL,
          exercise_id TEXT NOT NULL,
          baseline INTEGER NOT NULL,
          started_at TEXT NOT NULL,
          current_level INTEGER NOT NULL DEFAULT 0,
          earned_increment INTEGER NOT NULL DEFAULT 0,
          hold_progression INTEGER NOT NULL DEFAULT 0,
          last_evaluated_week TEXT NOT NULL DEFAULT '',
          last_leveled_up_week TEXT,
          PRIMARY KEY (user_id, exercise_id)
        );
        CREATE TABLE exercise_logs (
          user_id TEXT NOT NULL,
          date_key TEXT NOT NULL,
          slot TEXT NOT NULL,
          exercise_id TEXT NOT NULL,
          completed INTEGER NOT NULL DEFAULT 1,
          target_value INTEGER NOT NULL,
          completed_at TEXT NOT NULL,
          PRIMARY KEY (user_id, date_key, slot, exercise_id)
        );
        INSERT INTO club_settings VALUES (
          1, 'SPBarOffice', 'weekdays', 'full', 3, 3, 'Europe/Madrid',
          '06:00', '13:00', '13:00', '19:00', '19:00', '24:00',
          5, 60, 10, '', '2026-11-01T10:00:00Z'
        );
        INSERT INTO users VALUES
          ('u_early', 'early', 'Early', 'Ops', '#1D5CE0', 'scrypt$00$00', 1, '2026-11-01', '[]', '2026-11-01T10:00:00Z'),
          ('u_later', 'later', 'Later', 'Eng', '#147D55', 'scrypt$00$00', 0, '2026-11-01', '[]', '2026-11-01T10:00:00Z');
        INSERT INTO exercises VALUES
          ('pull_ups', 'Pull-ups', 'reps', 5, 1, 'pullup', 0, 1, '2026-11-01T10:00:00Z'),
          ('dead_hang', 'Dead Hang', 'seconds', 60, 5, 'hang', 1, 1, '2026-11-01T10:00:00Z'),
          ('push_ups', 'Push-ups', 'reps', 10, 1, 'pushup', 2, 1, '2026-11-01T10:00:00Z');
        INSERT INTO user_exercise_targets VALUES
          ('u_early', 'pull_ups', 5, '2026-11-01', 2, 2, 0, '2026-11-30', '2026-11-23'),
          ('u_later', 'pull_ups', 5, '2026-11-01', 0, 0, 0, '2026-11-30', NULL);
        -- u_early completes first session on Nov 10; u_later completes first session on Nov 15
        INSERT INTO exercise_logs VALUES
          ('u_early', '2026-11-10', 'am', 'pull_ups', 1, 5, '2026-11-10T09:00:00Z'),
          ('u_early', '2026-11-10', 'am', 'dead_hang', 1, 60, '2026-11-10T09:00:00Z'),
          ('u_early', '2026-11-10', 'am', 'push_ups', 1, 10, '2026-11-10T09:00:00Z'),
          ('u_later', '2026-11-15', 'am', 'pull_ups', 1, 5, '2026-11-15T09:00:00Z'),
          ('u_later', '2026-11-15', 'am', 'dead_hang', 1, 60, '2026-11-15T09:00:00Z'),
          ('u_later', '2026-11-15', 'am', 'push_ups', 1, 10, '2026-11-15T09:00:00Z');
      `);
      raw.close();

      const now = new Date('2026-12-01T10:00:00Z');
      const db = new BarClubDb(tmpFile, { now: () => now });
      const earlyBadges = db.listUserBadges('u_early');
      const laterBadges = db.listUserBadges('u_later');

      // Chronological edition serials: Early gets #01, Later gets #02!
      expect(earlyBadges.find((b) => b.badgeId === 'first_set')?.editionNumber).toBe(1);
      expect(laterBadges.find((b) => b.badgeId === 'first_set')?.editionNumber).toBe(2);
      // IDEA-007 progression badge backfilled for u_early (current_level = 2 >= 1)
      expect(earlyBadges.some((b) => b.badgeId === 'first_level_up')).toBe(true);
      expect(laterBadges.some((b) => b.badgeId === 'first_level_up')).toBe(false);
      db.close();
    } finally {
      for (const f of [tmpFile, `${tmpFile}-wal`, `${tmpFile}-shm`]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    }
  });
});
