import * as webPushNs from 'web-push';
import type {
  BarClubDb,
  ExerciseDefinition,
  PublicUser,
  ReminderPreferences,
  SessionPeriod,
} from './db.ts';
import { SESSION_PERIODS, computeTargetForDate } from './db.ts';

type WebPushApi = typeof import('web-push');
const webPush: WebPushApi =
  ((webPushNs as unknown as { default?: WebPushApi }).default ?? (webPushNs as unknown as WebPushApi));

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
}

export interface SendSummary {
  sent: number;
  failed: number;
  removed: number;
}

interface LocalClock {
  dateKey: string; // YYYY-MM-DD
  weekday: string; // Mon..Sun
  hhmm: string; // HH:MM (24h)
  minutesSinceMidnight: number;
}

const DEFAULT_VAPID_SUBJECT = 'https://spbaroffice.2-29-16-182.sslip.io';

export function getLocalClockInTimezone(date: Date, timeZone: string): LocalClock {
  let safeTz = timeZone;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: safeTz }).format(date);
  } catch {
    safeTz = 'UTC';
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  const year = map.get('year') ?? '2026';
  const month = map.get('month') ?? '01';
  const day = map.get('day') ?? '01';
  const weekday = map.get('weekday') ?? 'Mon';
  const rawHour = map.get('hour') ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = map.get('minute') ?? '00';

  const hNum = Number(hour);
  const mNum = Number(minute);
  return {
    dateKey: `${year}-${month}-${day}`,
    weekday,
    hhmm: `${hour}:${minute}`,
    minutesSinceMidnight: hNum * 60 + mNum,
  };
}

export function parseHhMmToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isDueWindow(
  currentMinutes: number,
  scheduledMinutes: number,
  windowMinutes = 10,
): boolean {
  const diff = currentMinutes - scheduledMinutes;
  return diff >= 0 && diff < windowMinutes;
}

const SLOT_TITLES: Record<SessionPeriod, string> = {
  am: 'Morning Set (AM)',
  pm: 'Afternoon Set (PM)',
  night: 'Night Set',
};

function getVisibleExercisesForPush(
  activeExercises: ExerciseDefinition[],
  hiddenExerciseIds: readonly string[],
  requiredCount: number,
): ExerciseDefinition[] {
  if (hiddenExerciseIds.length === 0) return activeExercises;
  const hiddenSet = new Set(hiddenExerciseIds);
  const visible = activeExercises.filter((ex) => !hiddenSet.has(ex.id));
  if (visible.length >= requiredCount) return visible;
  const missing = requiredCount - visible.length;
  const backfill = activeExercises.filter((ex) => hiddenSet.has(ex.id)).slice(0, missing);
  const ids = new Set([...visible.map((e) => e.id), ...backfill.map((e) => e.id)]);
  return activeExercises.filter((ex) => ids.has(ex.id));
}

function formatTargetsLine(
  user: PublicUser,
  activeExercises: ExerciseDefinition[],
  dateKey: string,
  maxItems = 4,
): string {
  const shown = activeExercises.slice(0, maxItems);
  const summary = shown
    .map((ex) => {
      const target = computeTargetForDate(ex, user.targets[ex.id], user.joinedAt, dateKey);
      return ex.unit === 'seconds' ? `${target}s ${ex.name}` : `${target}× ${ex.name}`;
    })
    .join(' · ');
  const extra = activeExercises.length - shown.length;
  return extra > 0 ? `${summary} +${extra} more` : summary;
}

export type PushTransport = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<void>;

export class PushService {
  private readonly db: BarClubDb;
  private readonly keys: VapidKeys;
  private readonly transport: PushTransport;
  private timer: NodeJS.Timeout | null = null;
  private runningTick = false;

  constructor(db: BarClubDb, customTransport?: PushTransport) {
    this.db = db;
    this.keys = this.loadOrGenerateVapidKeys();

    if (customTransport) {
      this.transport = customTransport;
    } else {
      webPush.setVapidDetails(this.keys.subject, this.keys.publicKey, this.keys.privateKey);
      this.transport = async (subscription, payload) => {
        await webPush.sendNotification(subscription, payload, { TTL: 3600 });
      };
    }
  }

  private loadOrGenerateVapidKeys(): VapidKeys {
    const subject = (process.env.VAPID_SUBJECT ?? DEFAULT_VAPID_SUBJECT).trim();
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
    if (envPub && envPriv) {
      return { publicKey: envPub, privateKey: envPriv, subject };
    }

    const storedPub = this.db.getAppConfig('vapid_public_key');
    const storedPriv = this.db.getAppConfig('vapid_private_key');
    if (storedPub && storedPriv) {
      return { publicKey: storedPub, privateKey: storedPriv, subject };
    }

    const generated = webPush.generateVAPIDKeys();
    this.db.setAppConfig('vapid_public_key', generated.publicKey);
    this.db.setAppConfig('vapid_private_key', generated.privateKey);
    return {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject,
    };
  }

  getPublicKey(): string {
    return this.keys.publicKey;
  }

  async sendToUser(userId: string, payload: PushPayload): Promise<SendSummary> {
    const subs = this.db.listUserPushSubscriptions(userId);
    const summary: SendSummary = { sent: 0, failed: 0, removed: 0 };
    const serialized = JSON.stringify(payload);

    for (const sub of subs) {
      try {
        await this.transport(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          serialized,
        );
        summary.sent += 1;
        this.db.touchPushSubscription(sub.endpoint);
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          this.db.deletePushSubscription(userId, sub.endpoint);
          summary.removed += 1;
        } else {
          summary.failed += 1;
          console.error('[spbaroffice] push delivery failed:', statusCode || err);
        }
      }
    }

    return summary;
  }

  async sendTestNotification(user: PublicUser, now: Date = new Date()): Promise<SendSummary> {
    this.db.syncWeeklyProgression(now);
    const settings = this.db.getSettings(false);
    const activeExercises = this.db.listExercises(false);
    const freshUser = this.db.getUserById(user.id, now) ?? user;
    const todayKey = getLocalClockInTimezone(
      now,
      this.db.getReminderPreferences(user.id).timezone,
    ).dateKey;
    const requiredCount = Math.min(
      Math.max(1, settings.requiredExercisesPerSession),
      activeExercises.length,
    );
    const visibleExercises = getVisibleExercisesForPush(
      activeExercises,
      freshUser.hiddenExerciseIds,
      requiredCount,
    );
    const targetSummary = formatTargetsLine(freshUser, visibleExercises, todayKey);
    const body =
      visibleExercises.length > requiredCount
        ? `Lock-screen nudges are working! Pick any ${requiredCount} of ${visibleExercises.length} per set: ${targetSummary}`
        : `Lock-screen nudges are working! Your targets: ${targetSummary}`;

    return this.sendToUser(user.id, {
      title: `${settings.clubName} · Reminders Active`,
      body,
      tag: 'spbaroffice-test',
      url: '/',
    });
  }

  async evaluateDueReminders(now: Date = new Date()): Promise<number> {
    this.db.syncWeeklyProgression(now);
    const settings = this.db.getSettings(false);
    const activeExercises = this.db.listExercises(false);
    if (activeExercises.length === 0) return 0;

    const requiredCount = Math.min(
      Math.max(1, settings.requiredExercisesPerSession),
      activeExercises.length,
    );

    const candidates = this.db.listUsersWithPushSubscriptions(now);
    let totalNotified = 0;

    for (const user of candidates) {
      const prefs = this.db.getReminderPreferences(user.id);
      if (!prefs.enabled) continue;

      const clock = getLocalClockInTimezone(now, prefs.timezone);
      const isWeekend = clock.weekday === 'Sat' || clock.weekday === 'Sun';
      if (prefs.weekdaysOnly && isWeekend) continue;

      const dayLog = this.db.getUserDayLog(user.id, clock.dateKey);

      for (const slot of SESSION_PERIODS) {
        const slotConfig = getSlotReminderConfig(prefs, slot);
        if (!slotConfig.enabled) continue;

        const schedMinutes = parseHhMmToMinutes(slotConfig.time);
        if (schedMinutes === null) continue;
        if (!isDueWindow(clock.minutesSinceMidnight, schedMinutes, 10)) continue;

        // Skip if already sent for this (user, date, slot)
        if (this.db.hasReminderBeenSent(user.id, clock.dateKey, slot)) continue;

        // Smart nudge: skip once user has completed at least requiredCount active exercises for this slot!
        let completedCount = 0;
        for (const ex of activeExercises) {
          if (dayLog[slot].exercises[ex.id]?.completed === true) {
            completedCount += 1;
          }
        }
        if (completedCount >= requiredCount) continue;

        const remaining = requiredCount - completedCount;
        const visibleExercises = getVisibleExercisesForPush(
          activeExercises,
          user.hiddenExerciseIds,
          requiredCount,
        );
        const targetsLine = formatTargetsLine(user, visibleExercises, clock.dateKey);
        const closingTime = settings.sessionWindows[slot].end;
        const closingPrefix = `Closes at ${closingTime} — `;
        let body: string;
        if (visibleExercises.length > requiredCount) {
          body =
            completedCount > 0
              ? `${closingPrefix}${remaining} more workout${remaining === 1 ? '' : 's'} to finish (${completedCount}/${requiredCount} done) · ${targetsLine}`
              : `${closingPrefix}pick any ${requiredCount} of ${visibleExercises.length}: ${targetsLine}`;
        } else {
          body =
            slot === 'night'
              ? `${closingPrefix}finish your day strong: ${targetsLine}`
              : `${closingPrefix}time to hit the bar: ${targetsLine}`;
        }

        const res = await this.sendToUser(user.id, {
          title: `${settings.clubName} · ${SLOT_TITLES[slot]}`,
          body,
          tag: `spbaroffice-${clock.dateKey}-${slot}`,
          url: '/',
        });

        if (res.sent > 0) {
          this.db.recordReminderSent(user.id, clock.dateKey, slot);
          totalNotified += 1;
        }
      }
    }

    return totalNotified;
  }

  startScheduler(intervalMs = 30_000): void {
    if (this.timer) return;
    const run = async () => {
      if (this.runningTick) return;
      this.runningTick = true;
      try {
        await this.evaluateDueReminders(new Date());
      } catch (err) {
        console.error('[spbaroffice] reminder tick error:', err);
      } finally {
        this.runningTick = false;
      }
    };
    this.timer = setInterval(() => void run(), intervalMs);
    this.timer.unref();
    // Run one initial check shortly after startup
    const boot = setTimeout(() => void run(), 4_000);
    boot.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

function getSlotReminderConfig(
  prefs: ReminderPreferences,
  slot: SessionPeriod,
): { enabled: boolean; time: string } {
  if (slot === 'am') return { enabled: prefs.amEnabled, time: prefs.amTime };
  if (slot === 'pm') return { enabled: prefs.pmEnabled, time: prefs.pmTime };
  return { enabled: prefs.nightEnabled, time: prefs.nightTime };
}
