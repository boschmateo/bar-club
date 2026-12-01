import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { BarClubDb } from './db.ts';
import { createAppServer } from './app.ts';
import { PushService, getLocalClockInTimezone, isDueWindow } from './push.ts';

function extractCookie(res: Response): string {
  const header = res.headers.get('set-cookie') ?? '';
  return header.split(';')[0] ?? '';
}

describe('Web Push Reminders & Scheduler', () => {
  let cleanup: (() => Promise<void>) | null = null;

  afterEach(async () => {
    if (cleanup) {
      await cleanup();
      cleanup = null;
    }
  });

  it('persists VAPID keys, handles push subscriptions, sends smart due nudges once, and skips completed slots', async () => {
    const db = new BarClubDb(':memory:');
    const sentMessages: Array<{ endpoint: string; payload: { title: string; body: string; tag: string } }> = [];

    const pushService = new PushService(db, async (sub, rawPayload) => {
      sentMessages.push({
        endpoint: sub.endpoint,
        payload: JSON.parse(rawPayload) as { title: string; body: string; tag: string },
      });
    });

    const serverNow = new Date('2026-12-01T14:30:00Z'); // 15:30 Europe/Madrid (PM window)
    const server = createAppServer(db, { pushService, now: () => serverNow });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    cleanup = async () => {
      pushService.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    };

    // 1. Public VAPID key is available and persisted in SQLite
    const cfgRes = await fetch(`${baseUrl}/api/push/config`);
    expect(cfgRes.status).toBe(200);
    const cfg = (await cfgRes.json()) as { supported: boolean; vapidPublicKey: string };
    expect(cfg.supported).toBe(true);
    expect(cfg.vapidPublicKey.length).toBeGreaterThan(20);
    expect(db.getAppConfig('vapid_public_key')).toBe(cfg.vapidPublicKey);

    // 2. Register user and subscribe push endpoint
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'roger',
        password: 'secret-password',
        name: 'Roger',
        baselines: { pull_ups: 5, dead_hang: 60, push_ups: 10 },
      }),
    });
    const cookie = extractCookie(reg);

    const subRes = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        endpoint: 'https://web.push.apple.com/test-sub-1',
        keys: { p256dh: 'test-p256dh', auth: 'test-auth' },
        deviceLabel: 'iPhone Home Screen',
        timezone: 'Europe/Madrid',
      }),
    });
    expect(subRes.status).toBe(200);

    // 3. Test push works immediately
    const testRes = await fetch(`${baseUrl}/api/push/test`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(testRes.status).toBe(200);
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].payload.title).toContain('Reminders Active');

    // 4. Configure AM=10:30, PM=16:00, Night=21:00 in Europe/Madrid (UTC+1 in Dec)
    await fetch(`${baseUrl}/api/push/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        enabled: true,
        timezone: 'Europe/Madrid',
        amEnabled: true,
        amTime: '10:30',
        pmEnabled: true,
        pmTime: '16:00',
        nightEnabled: true,
        nightTime: '21:00',
        weekdaysOnly: true,
      }),
    });

    // Tuesday 2026-12-01 10:32 Europe/Madrid = 09:32 UTC -> AM reminder should fire with closing time
    const tuesdayAm = new Date('2026-12-01T09:32:00Z');
    const fired1 = await pushService.evaluateDueReminders(tuesdayAm);
    expect(fired1).toBe(1);
    expect(sentMessages).toHaveLength(2);
    expect(sentMessages[1].payload.title).toContain('Morning Set');
    expect(sentMessages[1].payload.body).toContain('Closes at 13:00');

    // Running again 1 minute later must NOT double-send
    const firedDup = await pushService.evaluateDueReminders(new Date('2026-12-01T09:33:00Z'));
    expect(firedDup).toBe(0);

    // Log PM complete during PM window (15:30 Madrid) -> PM reminder at 16:02 Madrid (15:02 UTC) must be skipped!
    const pmLogRes = await fetch(`${baseUrl}/api/logs/2026-12-01/pm`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ pull_ups: true, dead_hang: true, push_ups: true }),
    });
    expect(pmLogRes.status).toBe(200);
    const firedPmSkipped = await pushService.evaluateDueReminders(new Date('2026-12-01T15:02:00Z'));
    expect(firedPmSkipped).toBe(0);

    // Saturday 2026-12-05 10:32 Madrid (09:32 UTC) -> skipped because weekdaysOnly = true
    const firedWeekend = await pushService.evaluateDueReminders(new Date('2026-12-05T09:32:00Z'));
    expect(firedWeekend).toBe(0);
  });

  it('auto-removes expired 410 Gone push subscriptions', async () => {
    const db = new BarClubDb(':memory:');
    const pushService = new PushService(db, async () => {
      const err = new Error('Gone') as Error & { statusCode: number };
      err.statusCode = 410;
      throw err;
    });
    const user = db.createUser({
      username: 'maya',
      displayName: 'Maya',
      role: 'Design',
      color: '#D94B1F',
      passwordHash: 'scrypt$00$00',
    });
    db.upsertPushSubscription({
      userId: user.id,
      endpoint: 'https://web.push.apple.com/expired-sub',
      p256dh: 'k1',
      auth: 'a1',
    });
    expect(db.listUserPushSubscriptions(user.id)).toHaveLength(1);

    const summary = await pushService.sendTestNotification(user);
    expect(summary.sent).toBe(0);
    expect(summary.removed).toBe(1);
    expect(db.listUserPushSubscriptions(user.id)).toHaveLength(0);
    db.close();
  });

  it('evaluates local timezone clocks and due windows accurately', () => {
    const clock = getLocalClockInTimezone(new Date('2026-12-01T09:30:00Z'), 'Europe/Madrid');
    expect(clock.dateKey).toBe('2026-12-01');
    expect(clock.hhmm).toBe('10:30');
    expect(clock.weekday).toBe('Tue');
    expect(isDueWindow(630, 630, 10)).toBe(true);
    expect(isDueWindow(639, 630, 10)).toBe(true);
    expect(isDueWindow(640, 630, 10)).toBe(false);
    expect(isDueWindow(629, 630, 10)).toBe(false);
  });

  it('skips push nudges once requiredExercisesPerSession is met out of a larger catalog, and still nudges when below threshold', async () => {
    const db = new BarClubDb(':memory:');
    const sentMessages: Array<{ payload: { title: string; body: string; tag: string } }> = [];
    const pushService = new PushService(db, async (_sub, rawPayload) => {
      sentMessages.push({
        payload: JSON.parse(rawPayload) as { title: string; body: string; tag: string },
      });
    });

    try {
      // Expand catalog to 5 active workouts while requiredExercisesPerSession stays at default 3
      db.createExercise({
        name: 'Dips',
        unit: 'reps',
        defaultBaseline: 8,
        weeklyIncrement: 1,
        icon: 'dip',
      });
      db.createExercise({
        name: 'Plank',
        unit: 'seconds',
        defaultBaseline: 45,
        weeklyIncrement: 5,
        icon: 'plank',
      });
      expect(db.listExercises(false)).toHaveLength(5);
      expect(db.getSettings().requiredExercisesPerSession).toBe(3);

      const user = db.createUser({
        username: 'roger',
        displayName: 'Roger',
        role: 'Data Eng',
        color: '#1D5CE0',
        passwordHash: 'scrypt$00$00',
        forceAdmin: true,
      });

      db.upsertPushSubscription({
        userId: user.id,
        endpoint: 'https://web.push.apple.com/subset-test',
        p256dh: 'p256',
        auth: 'auth',
        timezone: 'Europe/Madrid',
      });
      db.upsertReminderPreferences(user.id, {
        enabled: true,
        timezone: 'Europe/Madrid',
        amEnabled: true,
        amTime: '10:30',
        pmEnabled: true,
        pmTime: '16:00',
        nightEnabled: true,
        nightTime: '21:00',
        weekdaysOnly: true,
      });

      // Log: AM has 2/3 (incomplete), PM has 3/3 (complete subset), Night has 4/3 (bonus complete)
      db.replaceUserDayLog(user, '2026-12-01', {
        am: { pull_ups: true, dips: true },
        pm: { dips: true, plank: true, push_ups: true },
        night: { pull_ups: true, dead_hang: true, dips: true, plank: true },
      });

      // 10:32 Madrid (09:32 UTC): AM has only 2/3 -> MUST send nudge including closing time
      const amSent = await pushService.evaluateDueReminders(new Date('2026-12-01T09:32:00Z'));
      expect(amSent).toBe(1);
      expect(sentMessages).toHaveLength(1);
      expect(sentMessages[0].payload.title).toContain('Morning Set');
      expect(sentMessages[0].payload.body).toContain('Closes at 13:00');
      expect(sentMessages[0].payload.body).toContain('1 more workout');

      // 16:02 Madrid (15:02 UTC): PM has 3 of 5 -> MUST skip!
      const pmSent = await pushService.evaluateDueReminders(new Date('2026-12-01T15:02:00Z'));
      expect(pmSent).toBe(0);

      // 21:02 Madrid (20:02 UTC): Night has 4 of 5 -> MUST skip!
      const nightSent = await pushService.evaluateDueReminders(new Date('2026-12-01T20:02:00Z'));
      expect(nightSent).toBe(0);

      // Lower requiredExercisesPerSession to 2 & customize closing times -> reflects custom closing time in copy
      db.updateSettings({
        requiredExercisesPerSession: 2,
        sessionWindows: {
          am: { start: '07:00', end: '12:15' },
          pm: { start: '13:00', end: '18:30' },
          night: { start: '19:30', end: '24:00' },
        },
      });
      db.replaceUserDayLog(user, '2026-12-02', {
        am: { dips: true, plank: true },
        pm: { dips: true },
        night: {},
      });

      const wedAmSkipped = await pushService.evaluateDueReminders(new Date('2026-12-02T09:32:00Z'));
      expect(wedAmSkipped).toBe(0);

      const wedPmSent = await pushService.evaluateDueReminders(new Date('2026-12-02T15:02:00Z'));
      expect(wedPmSent).toBe(1);
      expect(sentMessages[1].payload.body).toContain('Closes at 18:30');

      const wedNightSent = await pushService.evaluateDueReminders(new Date('2026-12-02T20:02:00Z'));
      expect(wedNightSent).toBe(1);
      expect(sentMessages[2].payload.body).toContain('Closes at 24:00');
    } finally {
      pushService.stop();
      db.close();
    }
  });

  it('sends push targets matching earned weekly progression, missed flat weeks, and held numbers (IDEA-007)', async () => {
    let clock = new Date('2026-11-30T09:00:00Z'); // Mon Nov 30, 10:00 Madrid
    const db = new BarClubDb(':memory:', { now: () => clock });
    const sentMessages: Array<{ payload: { title: string; body: string; tag: string } }> = [];
    const pushService = new PushService(db, async (_sub, rawPayload) => {
      sentMessages.push({
        payload: JSON.parse(rawPayload) as { title: string; body: string; tag: string },
      });
    });

    try {
      const user = db.createUser(
        {
          username: 'roger',
          displayName: 'Roger',
          role: 'Data Eng',
          color: '#1D5CE0',
          passwordHash: 'scrypt$00$00',
          forceAdmin: true,
          joinedAt: '2026-11-30',
          baselines: { pull_ups: 5, dead_hang: 60, push_ups: 10 },
        },
        clock,
      );
      db.upsertPushSubscription({
        userId: user.id,
        endpoint: 'https://web.push.apple.com/prog-push',
        p256dh: 'p256',
        auth: 'auth',
        timezone: 'Europe/Madrid',
      });
      db.upsertReminderPreferences(user.id, {
        enabled: true,
        timezone: 'Europe/Madrid',
        amEnabled: true,
        amTime: '10:30',
        pmEnabled: false,
        nightEnabled: false,
        weekdaysOnly: true,
      });

      const all3 = { pull_ups: true, dead_hang: true, push_ups: true };
      // Week 1 (Nov 30 - Dec 6): complete 3 qualifying days (meets default threshold 3)
      db.replaceUserDayLog(user, '2026-11-30', { am: all3, pm: all3, night: all3 }, clock);
      db.replaceUserDayLog(user, '2026-12-01', { am: all3, pm: all3, night: all3 }, clock);
      db.replaceUserDayLog(user, '2026-12-02', { am: all3, pm: all3, night: all3 }, clock);

      // Week 2 Monday (Dec 7, 10:32 Madrid = 09:32 UTC) -> earned +1/+5s/+1 -> 6x, 65s, 11x
      clock = new Date('2026-12-07T09:32:00Z');
      expect(await pushService.evaluateDueReminders(clock)).toBe(1);
      expect(sentMessages[0].payload.body).toContain('6× Pull-ups · 65s Dead Hang · 11× Push-ups');

      // Week 2 missed (0 logs!) -> Week 3 Monday (Dec 14, 10:32 Madrid) MUST stay flat at 6x, 65s, 11x!
      clock = new Date('2026-12-14T09:32:00Z');
      expect(await pushService.evaluateDueReminders(clock)).toBe(1);
      expect(sentMessages[1].payload.body).toContain('6× Pull-ups · 65s Dead Hang · 11× Push-ups');

      // User taps "Stay at last numbers" -> drops back to last completed (5x, 60s, 10x) and holds!
      db.updateUserProgression(user.id, { action: 'hold_last' }, clock);
      const testRes = await pushService.sendTestNotification(user, clock);
      expect(testRes.sent).toBe(1);
      expect(sentMessages[2].payload.body).toContain('5× Pull-ups · 60s Dead Hang · 10× Push-ups');
    } finally {
      pushService.stop();
      db.close();
    }
  });
});
