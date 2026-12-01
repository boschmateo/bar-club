import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { BarClubDb } from './db.ts';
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

describe('Bar Club SQLite + Auth API', () => {
  let cleanup: (() => Promise<void>) | null = null;

  afterEach(async () => {
    if (cleanup) {
      await cleanup();
      cleanup = null;
    }
  });

  it('registers first user as admin, enforces login & invite code, and persists logs in SQLite', async () => {
    const srv = await startTestServer();
    cleanup = srv.close;

    // 1. Empty board starts with 0 users and unauthenticated spectator state
    const initialRes = await fetch(`${srv.baseUrl}/api/board`);
    expect(initialRes.status).toBe(200);
    const initial = (await initialRes.json()) as { members: unknown[]; currentUser: unknown };
    expect(initial.members).toHaveLength(0);
    expect(initial.currentUser).toBeNull();

    // 2. Unauthenticated log write is blocked
    const unauthLog = await fetch(`${srv.baseUrl}/api/logs/2026-12-01`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ am: { pullUps: true, hang: true, pushUps: true }, pm: {} }),
    });
    expect(unauthLog.status).toBe(401);

    // 3. First user registers -> becomes admin and receives HttpOnly cookie
    const regAdmin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'roger',
        password: 'secret-password',
        name: 'Roger',
        role: 'Data Eng',
        color: '#1D5CE0',
      }),
    });
    expect(regAdmin.status).toBe(201);
    const adminCookie = extractCookie(regAdmin);
    expect(adminCookie).toContain('bar_club_session=');
    const adminBoard = (await regAdmin.json()) as {
      currentUser: { id: string; username: string; isAdmin: boolean; passwordHash?: string };
      members: Array<{ passwordHash?: string }>;
    };
    expect(adminBoard.currentUser.isAdmin).toBe(true);
    expect(adminBoard.currentUser.passwordHash).toBeUndefined();
    expect(adminBoard.members[0].passwordHash).toBeUndefined();

    // 4. Admin sets an office join code
    const setCode = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ inviteCode: 'BAR2026', clubName: 'HQ Bar Club' }),
    });
    expect(setCode.status).toBe(200);

    // 5. Second user without join code is rejected (403); with code succeeds (201, non-admin)
    const badJoin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'maya',
        password: 'maya-password',
        name: 'Maya',
        inviteCode: 'WRONG',
      }),
    });
    expect(badJoin.status).toBe(403);

    const goodJoin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'maya',
        password: 'maya-password',
        name: 'Maya',
        inviteCode: 'BAR2026',
      }),
    });
    expect(goodJoin.status).toBe(201);
    const mayaCookie = extractCookie(goodJoin);
    const mayaBoard = (await goodJoin.json()) as {
      currentUser: { id: string; isAdmin: boolean };
    };
    expect(mayaBoard.currentUser.isAdmin).toBe(false);

    // 6. Non-admin cannot change club settings
    const forbiddenSettings = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: mayaCookie },
      body: JSON.stringify({ clubName: 'Hacked' }),
    });
    expect(forbiddenSettings.status).toBe(403);

    // 7. Maya logs AM session -> persists in SQLite
    const logRes = await fetch(`${srv.baseUrl}/api/logs/2026-12-01`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: mayaCookie },
      body: JSON.stringify({
        am: { pullUps: true, hang: true, pushUps: true },
        pm: { pullUps: true, hang: false, pushUps: false },
      }),
    });
    expect(logRes.status).toBe(200);

    const refreshed = (await (await fetch(`${srv.baseUrl}/api/board`)).json()) as {
      clubName: string;
      logs: Record<string, Record<string, { am: { pullUps: boolean; hang: boolean; pushUps: boolean } }>>;
    };
    expect(refreshed.clubName).toBe('HQ Bar Club');
    expect(refreshed.logs[mayaBoard.currentUser.id]['2026-12-01'].am.hang).toBe(true);

    // 8. Admin resets Maya's password -> invalidates old session, new password works
    const resetRes = await fetch(
      `${srv.baseUrl}/api/admin/users/${mayaBoard.currentUser.id}/reset-password`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ newPassword: 'new-maya-password' }),
      },
    );
    expect(resetRes.status).toBe(200);

    const oldSessionCheck = (await (
      await fetch(`${srv.baseUrl}/api/board`, { headers: { Cookie: mayaCookie } })
    ).json()) as { currentUser: unknown };
    expect(oldSessionCheck.currentUser).toBeNull();

    const reloginBad = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'maya', password: 'maya-password' }),
    });
    expect(reloginBad.status).toBe(401);

    const reloginGood = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'maya', password: 'new-maya-password' }),
    });
    expect(reloginGood.status).toBe(200);
  });
});
