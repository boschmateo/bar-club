import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BarClubDb, computeTargetForDate, getWeeksElapsed } from './db.ts';
import type { AppServerOptions } from './app.ts';
import { createAppServer } from './app.ts';

async function startTestServer(options: AppServerOptions & { dbPath?: string } = {}) {
  const { dbPath = ':memory:', ...serverOptions } = options;
  const db = new BarClubDb(dbPath);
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
    const srv = await startTestServer({ now: () => new Date('2026-12-01T12:00:00Z') });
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

  it('restricts PUT /api/logs/:dateKey to today and yesterday with timezone safety (IDEA-001)', async () => {
    // 2026-12-01 23:30 UTC -> 2026-12-02 00:30 in Europe/Madrid, 2026-12-01 18:30 in America/New_York
    const fixedNow = new Date('2026-12-01T23:30:00Z');
    const srv = await startTestServer({ now: () => fixedNow });
    cleanup = srv.close;

    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'runner',
        password: 'runner-password',
        name: 'Runner',
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractCookie(regRes);
    const body = JSON.stringify({ am: { pull_ups: true }, pm: {}, night: {} });

    // Default club timezone (Europe/Madrid): local today is 2026-12-02, yesterday is 2026-12-01
    const madridToday = await fetch(`${srv.baseUrl}/api/logs/2026-12-02`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(madridToday.status).toBe(200);

    const madridYesterday = await fetch(`${srv.baseUrl}/api/logs/2026-12-01`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(madridYesterday.status).toBe(200);

    const madridTwoDaysAgo = await fetch(`${srv.baseUrl}/api/logs/2026-11-30`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(madridTwoDaysAgo.status).toBe(400);
    expect(((await madridTwoDaysAgo.json()) as { error: string }).error).toBe(
      'You can only edit logs for today and yesterday.',
    );

    const madridTomorrow = await fetch(`${srv.baseUrl}/api/logs/2026-12-03`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(madridTomorrow.status).toBe(400);
    expect(((await madridTomorrow.json()) as { error: string }).error).toBe(
      'Cannot log future dates.',
    );

    // Invalid calendar date (Feb 31) rejected cleanly
    const invalidDate = await fetch(`${srv.baseUrl}/api/logs/2026-02-31`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(invalidDate.status).toBe(400);

    // Saved reminder_preferences timezone (America/New_York): local today is 2026-12-01, yesterday is 2026-11-30
    const prefRes = await fetch(`${srv.baseUrl}/api/push/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ timezone: 'America/New_York' }),
    });
    expect(prefRes.status).toBe(200);

    const nyYesterday = await fetch(`${srv.baseUrl}/api/logs/2026-11-30`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(nyYesterday.status).toBe(200);

    const nyTwoDaysAgo = await fetch(`${srv.baseUrl}/api/logs/2026-11-29`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(nyTwoDaysAgo.status).toBe(400);
    expect(((await nyTwoDaysAgo.json()) as { error: string }).error).toBe(
      'You can only edit logs for today and yesterday.',
    );

    const nyTomorrow = await fetch(`${srv.baseUrl}/api/logs/2026-12-02`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(nyTomorrow.status).toBe(400);
    expect(((await nyTomorrow.json()) as { error: string }).error).toBe(
      'Cannot log future dates.',
    );

    // Client X-Timezone header overrides cleanly when valid, and falls back when invalid
    const tokyoToday = await fetch(`${srv.baseUrl}/api/logs/2026-12-02`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        'X-Timezone': 'Asia/Tokyo',
      },
      body,
    });
    expect(tokyoToday.status).toBe(200);

    const invalidTzHeaderFallback = await fetch(`${srv.baseUrl}/api/logs/2026-12-02`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        'X-Timezone': 'Not/A_Real_Zone',
      },
      body,
    });
    // Falls back to saved America/New_York where 2026-12-02 is tomorrow
    expect(invalidTzHeaderFallback.status).toBe(400);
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
    currentTime = new Date('2026-12-06T12:00:00Z');
    const logRes = await fetch(`${srv2.baseUrl}/api/logs/2026-12-06`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ am: { pull_ups: true }, pm: {}, night: {} }),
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
});
