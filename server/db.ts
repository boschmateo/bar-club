import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SESSION_REFRESH_THRESHOLD_DAYS, SESSION_TTL_DAYS } from './auth.ts';

export const DEFAULT_CLUB_TIMEZONE = 'Europe/Madrid';

export type SessionPeriod = 'am' | 'pm' | 'night';
export const SESSION_PERIODS: readonly SessionPeriod[] = ['am', 'pm', 'night'];

export interface SessionWindow {
  start: string; // HH:MM (00:00..23:59)
  end: string; // HH:MM (00:01..24:00)
}

export type SessionWindows = Record<SessionPeriod, SessionWindow>;

export type SlotWindowStatus = 'closed' | 'open' | 'upcoming';

export interface EvaluatedSlotWindow {
  slot: SessionPeriod;
  start: string;
  end: string;
  startMinutes: number;
  endMinutes: number;
  status: SlotWindowStatus;
}

export interface EvaluatedDayWindows {
  todayKey: string;
  timezone: string;
  minutesSinceMidnight: number;
  secondsSinceMidnight: number;
  slots: Record<SessionPeriod, EvaluatedSlotWindow>;
  activeSlot: SessionPeriod | null;
  nextSlot: SessionPeriod | null;
}

export const DEFAULT_SESSION_WINDOWS: SessionWindows = {
  am: { start: '06:00', end: '13:00' },
  pm: { start: '13:00', end: '19:00' },
  night: { start: '19:00', end: '24:00' },
};

export const SLOT_DISPLAY_NAMES: Record<SessionPeriod, string> = {
  am: 'Morning AM',
  pm: 'Afternoon PM',
  night: 'Night',
};

export type StreakSchedule = 'weekdays' | 'everyday';
export type StreakRule = 'full' | 'two' | 'any';
export type ExerciseUnit = 'reps' | 'seconds';

export const EXERCISE_ICON_KINDS = [
  'pullup',
  'hang',
  'pushup',
  'dip',
  'squat',
  'plank',
  'lunge',
  'burpee',
  'core',
  'row',
  'muscleup',
  'jumprope',
  'cardio',
  'kettlebell',
  'stretch',
  'generic',
] as const;

export type ExerciseIconKind = (typeof EXERCISE_ICON_KINDS)[number];

const EXERCISE_ICON_SET = new Set<string>(EXERCISE_ICON_KINDS);

export function isExerciseIconKind(value: unknown): value is ExerciseIconKind {
  return typeof value === 'string' && EXERCISE_ICON_SET.has(value);
}

export const DEFAULT_REQUIRED_EXERCISES = 3;
export const MIN_REQUIRED_EXERCISES = 1;
export const MAX_REQUIRED_EXERCISES = 20;

export interface ExerciseDefinition {
  id: string;
  name: string;
  unit: ExerciseUnit;
  defaultBaseline: number;
  weeklyIncrement: number;
  icon: ExerciseIconKind;
  sortOrder: number;
  active: boolean;
}

export interface UserExerciseTarget {
  baseline: number;
  startedAt: string; // YYYY-MM-DD
}

export interface ExerciseLogEntry {
  completed: boolean;
  target: number;
  completedAt?: string;
}

export interface SessionLog {
  exercises: Record<string, ExerciseLogEntry>;
  completedAt?: string;
}

export interface DayLog {
  am: SessionLog;
  pm: SessionLog;
  night: SessionLog;
}

export interface ClubSettingsRecord {
  clubName: string;
  schedule: StreakSchedule;
  streakRule: StreakRule;
  requiredExercisesPerSession: number;
  clubTimezone: string;
  sessionWindows: SessionWindows;
  hasInviteCode: boolean;
  inviteCode?: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  username: string;
  name: string;
  role: string;
  color: string;
  isAdmin: boolean;
  joinedAt: string;
  targets: Record<string, UserExerciseTarget>;
  hiddenExerciseIds: string[];
}

export interface InternalUser extends PublicUser {
  passwordHash: string;
}

export interface SessionLookupResult {
  user: PublicUser;
  expiresAt: string;
  refreshed: boolean;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  userId: string;
  p256dh: string;
  auth: string;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt: string;
}

export interface ReminderPreferences {
  enabled: boolean;
  timezone: string;
  amEnabled: boolean;
  amTime: string; // HH:MM
  pmEnabled: boolean;
  pmTime: string; // HH:MM
  nightEnabled: boolean;
  nightTime: string; // HH:MM
  weekdaysOnly: boolean;
}

interface SettingsRow {
  club_name: string;
  schedule: string;
  streak_rule: string;
  required_exercises_per_session?: number;
  club_timezone?: string;
  am_start?: string;
  am_end?: string;
  pm_start?: string;
  pm_end?: string;
  night_start?: string;
  night_end?: string;
  pull_ups_target?: number;
  hang_seconds_target?: number;
  push_ups_target?: number;
  invite_code: string;
  updated_at: string;
}

interface ExerciseRow {
  id: string;
  name: string;
  unit: string;
  default_baseline: number;
  weekly_increment: number;
  icon: string;
  sort_order: number;
  active: number;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: string;
  color: string;
  password_hash: string;
  is_admin: number;
  joined_at: string;
  hidden_exercise_ids?: string;
}

interface UserTargetRow {
  user_id: string;
  exercise_id: string;
  baseline: number;
  started_at: string;
}

interface ExerciseLogRow {
  user_id: string;
  date_key: string;
  slot: string;
  exercise_id: string;
  completed: number;
  target_value: number;
  completed_at: string;
}

interface LegacyDailyLogRow {
  user_id: string;
  date_key: string;
  am_pull_ups: number;
  am_hang: number;
  am_push_ups: number;
  am_completed_at: string | null;
  pm_pull_ups: number;
  pm_hang: number;
  pm_push_ups: number;
  pm_completed_at: string | null;
  updated_at: string;
}

export const DEFAULT_EXERCISES: Array<{
  id: string;
  name: string;
  unit: ExerciseUnit;
  defaultBaseline: number;
  weeklyIncrement: number;
  icon: ExerciseIconKind;
  sortOrder: number;
}> = [
  {
    id: 'pull_ups',
    name: 'Pull-ups',
    unit: 'reps',
    defaultBaseline: 5,
    weeklyIncrement: 1,
    icon: 'pullup',
    sortOrder: 0,
  },
  {
    id: 'dead_hang',
    name: 'Dead Hang',
    unit: 'seconds',
    defaultBaseline: 60,
    weeklyIncrement: 5,
    icon: 'hang',
    sortOrder: 1,
  },
  {
    id: 'push_ups',
    name: 'Push-ups',
    unit: 'reps',
    defaultBaseline: 10,
    weeklyIncrement: 1,
    icon: 'pushup',
    sortOrder: 2,
  },
];

export function getLocalTodayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimezone(tz: string): boolean {
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function parseTimeToMinutes(value: string, allowEndOfDay = false): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (allowEndOfDay && trimmed === '24:00') return 1440;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function validateSessionWindows(
  windows: SessionWindows,
): { ok: true; windows: SessionWindows } | { ok: false; error: string } {
  const parsed = {} as Record<
    SessionPeriod,
    { start: string; end: string; startMin: number; endMin: number }
  >;

  for (const slot of SESSION_PERIODS) {
    const label = SLOT_DISPLAY_NAMES[slot];
    const win = windows[slot];
    if (!win || typeof win.start !== 'string' || typeof win.end !== 'string') {
      return { ok: false, error: `${label} start and end times are required.` };
    }
    const start = win.start.trim();
    const end = win.end.trim();
    const startMin = parseTimeToMinutes(start, false);
    if (startMin === null) {
      return { ok: false, error: `${label} start time must be in 24-hour HH:MM format.` };
    }
    const endMin = parseTimeToMinutes(end, true);
    if (endMin === null || endMin === 0) {
      return {
        ok: false,
        error: `${label} end time must be in 24-hour HH:MM format (up to 24:00).`,
      };
    }
    if (startMin >= endMin) {
      return { ok: false, error: `${label} end time must be after its start time.` };
    }
    parsed[slot] = { start, end, startMin, endMin };
  }

  if (parsed.am.endMin > parsed.pm.startMin) {
    return {
      ok: false,
      error: `Afternoon PM must start at or after Morning AM ends (${parsed.am.end}).`,
    };
  }
  if (parsed.pm.endMin > parsed.night.startMin) {
    return {
      ok: false,
      error: `Night must start at or after Afternoon PM ends (${parsed.pm.end}).`,
    };
  }

  return {
    ok: true,
    windows: {
      am: { start: parsed.am.start, end: parsed.am.end },
      pm: { start: parsed.pm.start, end: parsed.pm.end },
      night: { start: parsed.night.start, end: parsed.night.end },
    },
  };
}

export function getClockInTimezone(
  now: Date,
  timeZone: string,
): {
  dateKey: string;
  timezone: string;
  hours: number;
  minutes: number;
  seconds: number;
  minutesSinceMidnight: number;
  secondsSinceMidnight: number;
} {
  const safeTz = isValidTimezone(timeZone) ? timeZone.trim() : DEFAULT_CLUB_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const year = map.get('year') ?? String(now.getUTCFullYear());
  const month = map.get('month') ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = map.get('day') ?? String(now.getUTCDate()).padStart(2, '0');
  const rawHour = map.get('hour') ?? '00';
  const hours = Number(rawHour === '24' ? '00' : rawHour);
  const minutes = Number(map.get('minute') ?? '00');
  const seconds = Number(map.get('second') ?? '00');
  const minutesSinceMidnight = hours * 60 + minutes;
  const secondsSinceMidnight = minutesSinceMidnight * 60 + seconds;
  return {
    dateKey: `${year}-${month}-${day}`,
    timezone: safeTz,
    hours,
    minutes,
    seconds,
    minutesSinceMidnight,
    secondsSinceMidnight,
  };
}

export function getDateKeyInTimezone(now: Date, timeZone: string): string {
  return getClockInTimezone(now, timeZone).dateKey;
}

export function evaluateSessionWindows(
  now: Date,
  windows: SessionWindows,
  timeZone: string,
): EvaluatedDayWindows {
  const clock = getClockInTimezone(now, timeZone);
  const validated = validateSessionWindows(windows);
  const effective = validated.ok ? validated.windows : DEFAULT_SESSION_WINDOWS;

  const slots = {} as Record<SessionPeriod, EvaluatedSlotWindow>;
  let activeSlot: SessionPeriod | null = null;
  let nextSlot: SessionPeriod | null = null;

  for (const slot of SESSION_PERIODS) {
    const win = effective[slot];
    const startMinutes = parseTimeToMinutes(win.start, false) ?? 0;
    const endMinutes = parseTimeToMinutes(win.end, true) ?? 1440;
    const startSec = startMinutes * 60;
    const endSec = endMinutes * 60;

    let status: SlotWindowStatus;
    if (clock.secondsSinceMidnight < startSec) {
      status = 'upcoming';
      if (nextSlot === null) nextSlot = slot;
    } else if (clock.secondsSinceMidnight >= endSec) {
      status = 'closed';
    } else {
      status = 'open';
      activeSlot = slot;
    }

    slots[slot] = {
      slot,
      start: win.start,
      end: win.end,
      startMinutes,
      endMinutes,
      status,
    };
  }

  return {
    todayKey: clock.dateKey,
    timezone: clock.timezone,
    minutesSinceMidnight: clock.minutesSinceMidnight,
    secondsSinceMidnight: clock.secondsSinceMidnight,
    slots,
    activeSlot,
    nextSlot,
  };
}

export function formatSlotLockError(slot: SessionPeriod, evaluated: EvaluatedDayWindows): string {
  const info = evaluated.slots[slot];
  const label = SLOT_DISPLAY_NAMES[slot];
  if (info.status === 'closed') {
    return `${label} closed at ${info.end} and can no longer be changed.`;
  }
  if (info.status === 'upcoming') {
    return `${label} opens at ${info.start}.`;
  }
  return "You can only log workouts during today's active time block.";
}

export function formatNoActiveWindowError(evaluated: EvaluatedDayWindows): string {
  if (evaluated.nextSlot) {
    const nextInfo = evaluated.slots[evaluated.nextSlot];
    return `${SLOT_DISPLAY_NAMES[evaluated.nextSlot]} opens at ${nextInfo.start}.`;
  }
  return `Night closed at ${evaluated.slots.night.end} and can no longer be changed.`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getStartOfWeekKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  const day = dt.getDay();
  const mondayOffset = day === 0 ? 6 : day - 1;
  dt.setDate(dt.getDate() - mondayOffset);
  return getLocalTodayKey(dt);
}

export function getWeeksElapsed(startedAt: string, dateKey: string): number {
  const startMon = getStartOfWeekKey(startedAt);
  const targetMon = getStartOfWeekKey(dateKey);
  const [sy, sm, sd] = startMon.split('-').map(Number);
  const [ty, tm, td] = targetMon.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const diffDays = Math.round((targetMs - startMs) / 86_400_000);
  return Math.max(0, Math.floor(diffDays / 7));
}

export function computeTargetForDate(
  exercise: ExerciseDefinition,
  userTarget: UserExerciseTarget | undefined,
  fallbackJoinedAt: string,
  dateKey: string,
): number {
  const baseline = userTarget?.baseline ?? exercise.defaultBaseline;
  const startedAt = userTarget?.startedAt ?? fallbackJoinedAt;
  const weeks = getWeeksElapsed(startedAt, dateKey);
  return Math.max(1, baseline + weeks * exercise.weeklyIncrement);
}

export class BarClubDb {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  private migrate(): void {
    const nowIso = new Date().toISOString();

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS club_settings (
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

      CREATE TABLE IF NOT EXISTS users (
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

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS exercises (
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

      CREATE TABLE IF NOT EXISTS user_exercise_targets (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
        baseline INTEGER NOT NULL,
        started_at TEXT NOT NULL,
        PRIMARY KEY (user_id, exercise_id)
      );

      CREATE TABLE IF NOT EXISTS exercise_logs (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date_key TEXT NOT NULL,
        slot TEXT NOT NULL CHECK (slot IN ('am', 'pm', 'night')),
        exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
        completed INTEGER NOT NULL DEFAULT 1,
        target_value INTEGER NOT NULL,
        completed_at TEXT NOT NULL,
        PRIMARY KEY (user_id, date_key, slot, exercise_id)
      );

      CREATE INDEX IF NOT EXISTS idx_exercise_logs_date ON exercise_logs(date_key);
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS app_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        device_label TEXT NOT NULL DEFAULT 'Device',
        created_at TEXT NOT NULL,
        last_used_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reminder_preferences (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        enabled INTEGER NOT NULL DEFAULT 1,
        timezone TEXT NOT NULL DEFAULT 'Europe/Madrid',
        am_enabled INTEGER NOT NULL DEFAULT 1,
        am_time TEXT NOT NULL DEFAULT '10:30',
        pm_enabled INTEGER NOT NULL DEFAULT 1,
        pm_time TEXT NOT NULL DEFAULT '16:00',
        night_enabled INTEGER NOT NULL DEFAULT 1,
        night_time TEXT NOT NULL DEFAULT '21:00',
        weekdays_only INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reminder_deliveries (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date_key TEXT NOT NULL,
        slot TEXT NOT NULL CHECK (slot IN ('am', 'pm', 'night')),
        sent_at TEXT NOT NULL,
        PRIMARY KEY (user_id, date_key, slot)
      );

      CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);
    `);

    // Idempotent, non-destructive migration for existing production databases
    const settingsCols = this.db
      .prepare('PRAGMA table_info(club_settings)')
      .all() as unknown as Array<{ name: string }>;
    const settingsMigrations: Array<[string, string]> = [
      [
        'required_exercises_per_session',
        `ALTER TABLE club_settings ADD COLUMN required_exercises_per_session INTEGER NOT NULL DEFAULT ${DEFAULT_REQUIRED_EXERCISES};`,
      ],
      [
        'club_timezone',
        `ALTER TABLE club_settings ADD COLUMN club_timezone TEXT NOT NULL DEFAULT '${DEFAULT_CLUB_TIMEZONE}';`,
      ],
      [
        'am_start',
        `ALTER TABLE club_settings ADD COLUMN am_start TEXT NOT NULL DEFAULT '${DEFAULT_SESSION_WINDOWS.am.start}';`,
      ],
      [
        'am_end',
        `ALTER TABLE club_settings ADD COLUMN am_end TEXT NOT NULL DEFAULT '${DEFAULT_SESSION_WINDOWS.am.end}';`,
      ],
      [
        'pm_start',
        `ALTER TABLE club_settings ADD COLUMN pm_start TEXT NOT NULL DEFAULT '${DEFAULT_SESSION_WINDOWS.pm.start}';`,
      ],
      [
        'pm_end',
        `ALTER TABLE club_settings ADD COLUMN pm_end TEXT NOT NULL DEFAULT '${DEFAULT_SESSION_WINDOWS.pm.end}';`,
      ],
      [
        'night_start',
        `ALTER TABLE club_settings ADD COLUMN night_start TEXT NOT NULL DEFAULT '${DEFAULT_SESSION_WINDOWS.night.start}';`,
      ],
      [
        'night_end',
        `ALTER TABLE club_settings ADD COLUMN night_end TEXT NOT NULL DEFAULT '${DEFAULT_SESSION_WINDOWS.night.end}';`,
      ],
    ];
    for (const [col, sql] of settingsMigrations) {
      if (!settingsCols.some((c) => c.name === col)) {
        this.db.exec(sql);
      }
    }

    const userCols = this.db
      .prepare('PRAGMA table_info(users)')
      .all() as unknown as Array<{ name: string }>;
    if (!userCols.some((c) => c.name === 'hidden_exercise_ids')) {
      this.db.exec(
        "ALTER TABLE users ADD COLUMN hidden_exercise_ids TEXT NOT NULL DEFAULT '[]';",
      );
    }

    const existingSettings = this.db.prepare('SELECT * FROM club_settings WHERE id = 1').get() as
      | SettingsRow
      | undefined;

    if (!existingSettings) {
      this.db
        .prepare(
          `INSERT INTO club_settings
            (id, club_name, schedule, streak_rule, required_exercises_per_session, club_timezone, am_start, am_end, pm_start, pm_end, night_start, night_end, pull_ups_target, hang_seconds_target, push_ups_target, invite_code, updated_at)
           VALUES (1, 'SPBarOffice', 'weekdays', 'full', ?, ?, ?, ?, ?, ?, ?, ?, 5, 60, 10, '', ?)`,
        )
        .run(
          DEFAULT_REQUIRED_EXERCISES,
          DEFAULT_CLUB_TIMEZONE,
          DEFAULT_SESSION_WINDOWS.am.start,
          DEFAULT_SESSION_WINDOWS.am.end,
          DEFAULT_SESSION_WINDOWS.pm.start,
          DEFAULT_SESSION_WINDOWS.pm.end,
          DEFAULT_SESSION_WINDOWS.night.start,
          DEFAULT_SESSION_WINDOWS.night.end,
          nowIso,
        );
    }

    // Seed default exercises if table is empty (inheriting any customized legacy club targets)
    const exCount = this.db.prepare('SELECT COUNT(*) AS count FROM exercises').get() as unknown as {
      count: number;
    };
    if (Number(exCount.count) === 0) {
      const legacyTargets: Record<string, number> = {
        pull_ups: existingSettings?.pull_ups_target ?? 5,
        dead_hang: existingSettings?.hang_seconds_target ?? 60,
        push_ups: existingSettings?.push_ups_target ?? 10,
      };
      const insertEx = this.db.prepare(
        `INSERT INTO exercises
          (id, name, unit, default_baseline, weekly_increment, icon, sort_order, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      );
      for (const ex of DEFAULT_EXERCISES) {
        insertEx.run(
          ex.id,
          ex.name,
          ex.unit,
          legacyTargets[ex.id] ?? ex.defaultBaseline,
          ex.weeklyIncrement,
          ex.icon,
          ex.sortOrder,
          nowIso,
        );
      }
    }

    // Ensure every existing user has user_exercise_targets rows for active exercises
    const users = this.db
      .prepare('SELECT id, joined_at FROM users')
      .all() as unknown as Array<{ id: string; joined_at: string }>;
    const exercises = this.listExercises(false);
    const insertTarget = this.db.prepare(
      `INSERT OR IGNORE INTO user_exercise_targets (user_id, exercise_id, baseline, started_at)
       VALUES (?, ?, ?, ?)`,
    );
    for (const user of users) {
      for (const ex of exercises) {
        insertTarget.run(user.id, ex.id, ex.defaultBaseline, user.joined_at);
      }
    }

    // Migrate legacy v1 `daily_logs` rows seamlessly if that table exists
    const legacyTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'daily_logs'")
      .get();
    if (legacyTable) {
      const existingNewLogs = this.db
        .prepare('SELECT COUNT(*) AS count FROM exercise_logs')
        .get() as unknown as { count: number };
      if (Number(existingNewLogs.count) === 0) {
        const legacyRows = this.db
          .prepare('SELECT * FROM daily_logs')
          .all() as unknown as LegacyDailyLogRow[];
        const byId = new Map(exercises.map((e) => [e.id, e]));
        const insertLog = this.db.prepare(
          `INSERT OR IGNORE INTO exercise_logs
            (user_id, date_key, slot, exercise_id, completed, target_value, completed_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`,
        );

        for (const row of legacyRows) {
          const pairs: Array<[SessionPeriod, string, number, string | null]> = [
            ['am', 'pull_ups', row.am_pull_ups, row.am_completed_at],
            ['am', 'dead_hang', row.am_hang, row.am_completed_at],
            ['am', 'push_ups', row.am_push_ups, row.am_completed_at],
            ['pm', 'pull_ups', row.pm_pull_ups, row.pm_completed_at],
            ['pm', 'dead_hang', row.pm_hang, row.pm_completed_at],
            ['pm', 'push_ups', row.pm_push_ups, row.pm_completed_at],
          ];
          for (const [slot, exId, flag, doneAt] of pairs) {
            if (flag === 1 && byId.has(exId)) {
              insertLog.run(
                row.user_id,
                row.date_key,
                slot,
                exId,
                byId.get(exId)!.defaultBaseline,
                doneAt ?? row.updated_at ?? nowIso,
              );
            }
          }
        }
      }
      this.db.exec('DROP TABLE daily_logs;');
    }
  }

  getSettings(includeInviteCode = false): ClubSettingsRecord {
    const row = this.db
      .prepare('SELECT * FROM club_settings WHERE id = 1')
      .get() as unknown as SettingsRow;

    const streakRule: StreakRule =
      row.streak_rule === 'any' || row.streak_rule === 'two' ? row.streak_rule : 'full';
    const requiredExercisesPerSession = clampInt(
      Number(row.required_exercises_per_session ?? DEFAULT_REQUIRED_EXERCISES),
      MIN_REQUIRED_EXERCISES,
      MAX_REQUIRED_EXERCISES,
    );
    const clubTimezone =
      typeof row.club_timezone === 'string' && isValidTimezone(row.club_timezone)
        ? row.club_timezone.trim()
        : DEFAULT_CLUB_TIMEZONE;
    const rawWindows: SessionWindows = {
      am: {
        start: row.am_start ?? DEFAULT_SESSION_WINDOWS.am.start,
        end: row.am_end ?? DEFAULT_SESSION_WINDOWS.am.end,
      },
      pm: {
        start: row.pm_start ?? DEFAULT_SESSION_WINDOWS.pm.start,
        end: row.pm_end ?? DEFAULT_SESSION_WINDOWS.pm.end,
      },
      night: {
        start: row.night_start ?? DEFAULT_SESSION_WINDOWS.night.start,
        end: row.night_end ?? DEFAULT_SESSION_WINDOWS.night.end,
      },
    };
    const validatedWindows = validateSessionWindows(rawWindows);
    const sessionWindows = validatedWindows.ok
      ? validatedWindows.windows
      : DEFAULT_SESSION_WINDOWS;

    const record: ClubSettingsRecord = {
      clubName: row.club_name,
      schedule: row.schedule === 'everyday' ? 'everyday' : 'weekdays',
      streakRule,
      requiredExercisesPerSession,
      clubTimezone,
      sessionWindows,
      hasInviteCode: row.invite_code.trim().length > 0,
      updatedAt: row.updated_at,
    };

    if (includeInviteCode) {
      record.inviteCode = row.invite_code;
    }
    return record;
  }

  getInviteCode(): string {
    const row = this.db
      .prepare('SELECT invite_code FROM club_settings WHERE id = 1')
      .get() as unknown as { invite_code: string };
    return row.invite_code.trim();
  }

  updateSettings(patch: {
    clubName?: string;
    schedule?: StreakSchedule;
    streakRule?: StreakRule;
    requiredExercisesPerSession?: number;
    clubTimezone?: string;
    sessionWindows?: SessionWindows;
    inviteCode?: string;
  }): ClubSettingsRecord {
    const current = this.getSettings(true);
    const clubName = (patch.clubName ?? current.clubName).trim().slice(0, 40) || 'SPBarOffice';
    const schedule: StreakSchedule =
      patch.schedule === 'everyday' || patch.schedule === 'weekdays'
        ? patch.schedule
        : current.schedule;
    const streakRule: StreakRule =
      patch.streakRule === 'any' || patch.streakRule === 'two' || patch.streakRule === 'full'
        ? patch.streakRule
        : current.streakRule;
    const requiredExercisesPerSession =
      patch.requiredExercisesPerSession !== undefined &&
      Number.isFinite(patch.requiredExercisesPerSession)
        ? clampInt(
            patch.requiredExercisesPerSession,
            MIN_REQUIRED_EXERCISES,
            MAX_REQUIRED_EXERCISES,
          )
        : current.requiredExercisesPerSession;
    let clubTimezone = current.clubTimezone;
    if (patch.clubTimezone !== undefined) {
      if (!isValidTimezone(patch.clubTimezone)) {
        throw new Error('INVALID_CLUB_TIMEZONE');
      }
      clubTimezone = patch.clubTimezone.trim();
    }
    let sessionWindows = current.sessionWindows;
    if (patch.sessionWindows !== undefined) {
      const validated = validateSessionWindows(patch.sessionWindows);
      if (!validated.ok) {
        throw new Error(`INVALID_SESSION_WINDOWS:${validated.error}`);
      }
      sessionWindows = validated.windows;
    }
    const inviteCode =
      patch.inviteCode !== undefined
        ? patch.inviteCode.trim().slice(0, 40)
        : (current.inviteCode ?? '');
    const updatedAt = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE club_settings
         SET club_name = ?,
             schedule = ?,
             streak_rule = ?,
             required_exercises_per_session = ?,
             club_timezone = ?,
             am_start = ?,
             am_end = ?,
             pm_start = ?,
             pm_end = ?,
             night_start = ?,
             night_end = ?,
             invite_code = ?,
             updated_at = ?
         WHERE id = 1`,
      )
      .run(
        clubName,
        schedule,
        streakRule,
        requiredExercisesPerSession,
        clubTimezone,
        sessionWindows.am.start,
        sessionWindows.am.end,
        sessionWindows.pm.start,
        sessionWindows.pm.end,
        sessionWindows.night.start,
        sessionWindows.night.end,
        inviteCode,
        updatedAt,
      );

    return this.getSettings(true);
  }

  listExercises(includeInactive = true): ExerciseDefinition[] {
    const query = includeInactive
      ? 'SELECT * FROM exercises ORDER BY sort_order ASC, created_at ASC'
      : 'SELECT * FROM exercises WHERE active = 1 ORDER BY sort_order ASC, created_at ASC';
    const rows = this.db.prepare(query).all() as unknown as ExerciseRow[];
    return rows.map(mapExerciseRow);
  }

  getExerciseById(id: string): ExerciseDefinition | null {
    const row = this.db
      .prepare('SELECT * FROM exercises WHERE id = ?')
      .get(id) as unknown as ExerciseRow | undefined;
    return row ? mapExerciseRow(row) : null;
  }

  createExercise(input: {
    name: string;
    unit: ExerciseUnit;
    defaultBaseline: number;
    weeklyIncrement: number;
    icon?: ExerciseIconKind;
  }): ExerciseDefinition {
    const cleanName = input.name.trim().slice(0, 32);
    const baseSlug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'exercise';

    let id = baseSlug;
    let suffix = 2;
    while (this.getExerciseById(id)) {
      id = `${baseSlug}_${suffix++}`;
    }

    const maxOrderRow = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM exercises')
      .get() as unknown as { max_order: number };
    const sortOrder = Number(maxOrderRow.max_order) + 1;

    const unit: ExerciseUnit = input.unit === 'seconds' ? 'seconds' : 'reps';
    const defaultBaseline = clampInt(input.defaultBaseline, 1, 600);
    const weeklyIncrement = clampInt(input.weeklyIncrement, 0, 120);
    const icon: ExerciseIconKind = isExerciseIconKind(input.icon)
      ? input.icon
      : unit === 'seconds'
        ? 'hang'
        : 'generic';
    const nowIso = new Date().toISOString();
    const todayKey = getLocalTodayKey();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO exercises
            (id, name, unit, default_baseline, weekly_increment, icon, sort_order, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        )
        .run(id, cleanName, unit, defaultBaseline, weeklyIncrement, icon, sortOrder, nowIso);

      // Seed existing users with this new exercise starting this week
      const users = this.db.prepare('SELECT id FROM users').all() as unknown as Array<{ id: string }>;
      const insertTarget = this.db.prepare(
        `INSERT OR IGNORE INTO user_exercise_targets (user_id, exercise_id, baseline, started_at)
         VALUES (?, ?, ?, ?)`,
      );
      for (const u of users) {
        insertTarget.run(u.id, id, defaultBaseline, todayKey);
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      id,
      name: cleanName,
      unit,
      defaultBaseline,
      weeklyIncrement,
      icon,
      sortOrder,
      active: true,
    };
  }

  updateExercise(
    id: string,
    patch: {
      name?: string;
      unit?: ExerciseUnit;
      defaultBaseline?: number;
      weeklyIncrement?: number;
      icon?: ExerciseIconKind;
      sortOrder?: number;
      active?: boolean;
    },
  ): ExerciseDefinition | null {
    const existing = this.getExerciseById(id);
    if (!existing) return null;

    const name = (patch.name ?? existing.name).trim().slice(0, 32) || existing.name;
    const unit: ExerciseUnit =
      patch.unit === 'seconds' || patch.unit === 'reps' ? patch.unit : existing.unit;
    const defaultBaseline = clampInt(patch.defaultBaseline ?? existing.defaultBaseline, 1, 600);
    const weeklyIncrement = clampInt(patch.weeklyIncrement ?? existing.weeklyIncrement, 0, 120);
    const icon: ExerciseIconKind = isExerciseIconKind(patch.icon) ? patch.icon : existing.icon;
    const sortOrder =
      patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder)
        ? clampInt(patch.sortOrder, 0, 1000)
        : existing.sortOrder;
    const active = patch.active !== undefined ? patch.active : existing.active;

    // Prevent archiving the last remaining active exercise
    if (!active && existing.active) {
      const activeCount = this.listExercises(false).length;
      if (activeCount <= 1) {
        throw new Error('LAST_ACTIVE_EXERCISE');
      }
    }

    const restoring = active && !existing.active;
    const todayKey = getLocalTodayKey();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE exercises
           SET name = ?, unit = ?, default_baseline = ?, weekly_increment = ?, icon = ?, sort_order = ?, active = ?
           WHERE id = ?`,
        )
        .run(name, unit, defaultBaseline, weeklyIncrement, icon, sortOrder, active ? 1 : 0, id);

      // When restoring an archived workout, seed any members who joined while it was archived
      if (restoring) {
        const users = this.db.prepare('SELECT id FROM users').all() as unknown as Array<{ id: string }>;
        const insertTarget = this.db.prepare(
          `INSERT OR IGNORE INTO user_exercise_targets (user_id, exercise_id, baseline, started_at)
           VALUES (?, ?, ?, ?)`,
        );
        for (const u of users) {
          insertTarget.run(u.id, id, defaultBaseline, todayKey);
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getExerciseById(id);
  }

  countUsers(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM users').get() as unknown as {
      count: number;
    };
    return Number(row.count);
  }

  private getAllUserTargetsMap(): Map<string, Record<string, UserExerciseTarget>> {
    const rows = this.db
      .prepare('SELECT user_id, exercise_id, baseline, started_at FROM user_exercise_targets')
      .all() as unknown as UserTargetRow[];

    const map = new Map<string, Record<string, UserExerciseTarget>>();
    for (const row of rows) {
      let entry = map.get(row.user_id);
      if (!entry) {
        entry = {};
        map.set(row.user_id, entry);
      }
      entry[row.exercise_id] = {
        baseline: row.baseline,
        startedAt: row.started_at,
      };
    }
    return map;
  }

  getUserTargets(userId: string): Record<string, UserExerciseTarget> {
    const rows = this.db
      .prepare('SELECT exercise_id, baseline, started_at FROM user_exercise_targets WHERE user_id = ?')
      .all(userId) as unknown as Array<Omit<UserTargetRow, 'user_id'>>;
    const targets: Record<string, UserExerciseTarget> = {};
    for (const row of rows) {
      targets[row.exercise_id] = { baseline: row.baseline, startedAt: row.started_at };
    }
    return targets;
  }

  listPublicUsers(): PublicUser[] {
    const rows = this.db
      .prepare(
        `SELECT id, username, display_name, role, color, is_admin, joined_at, hidden_exercise_ids
         FROM users
         ORDER BY created_at ASC`,
      )
      .all() as unknown as Omit<UserRow, 'password_hash'>[];

    const targetMap = this.getAllUserTargetsMap();
    return rows.map((row) => ({
      id: row.id,
      username: row.username,
      name: row.display_name,
      role: row.role,
      color: row.color,
      isAdmin: row.is_admin === 1,
      joinedAt: row.joined_at,
      targets: targetMap.get(row.id) ?? {},
      hiddenExerciseIds: parseHiddenExerciseIds(row.hidden_exercise_ids),
    }));
  }

  private sanitizeAndValidateHiddenExercises(rawIds: readonly string[]): string[] {
    const allExercises = this.listExercises(true);
    const activeExercises = allExercises.filter((ex) => ex.active);
    const knownIds = new Set(allExercises.map((ex) => ex.id));
    const uniqueClean = Array.from(
      new Set(rawIds.filter((id): id is string => typeof id === 'string' && knownIds.has(id))),
    );
    const hiddenSet = new Set(uniqueClean);
    const settings = this.getSettings(false);
    const minVisible = Math.min(
      Math.max(MIN_REQUIRED_EXERCISES, settings.requiredExercisesPerSession),
      activeExercises.length,
    );
    const visibleActiveCount = activeExercises.filter((ex) => !hiddenSet.has(ex.id)).length;
    if (visibleActiveCount < minVisible) {
      throw new Error(`MIN_VISIBLE_EXERCISES:${minVisible}`);
    }
    return uniqueClean;
  }

  getUserByUsername(username: string): InternalUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(username) as unknown as UserRow | undefined;
    return row ? this.mapInternalUser(row) : null;
  }

  getUserById(id: string): InternalUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as UserRow | undefined;
    return row ? this.mapInternalUser(row) : null;
  }

  createUser(input: {
    id?: string;
    username: string;
    displayName: string;
    role: string;
    color: string;
    passwordHash: string;
    joinedAt?: string;
    forceAdmin?: boolean;
    baselines?: Record<string, number>;
    hiddenExerciseIds?: string[];
  }): PublicUser {
    const nowIso = new Date().toISOString();
    const joinedAt = input.joinedAt ?? getLocalTodayKey();
    const id = input.id ?? `u_${crypto.randomBytes(6).toString('hex')}`;
    const activeExercises = this.listExercises(false);
    const hiddenExerciseIds = input.hiddenExerciseIds
      ? this.sanitizeAndValidateHiddenExercises(input.hiddenExerciseIds)
      : [];

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existingCount = this.countUsers();
      const isAdmin = input.forceAdmin || existingCount === 0 ? 1 : 0;

      this.db
        .prepare(
          `INSERT INTO users
            (id, username, display_name, role, color, password_hash, is_admin, joined_at, hidden_exercise_ids, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.username,
          input.displayName.trim().slice(0, 32),
          input.role.trim().slice(0, 28) || 'Office',
          input.color,
          input.passwordHash,
          isAdmin,
          joinedAt,
          JSON.stringify(hiddenExerciseIds),
          nowIso,
        );

      const insertTarget = this.db.prepare(
        `INSERT INTO user_exercise_targets (user_id, exercise_id, baseline, started_at)
         VALUES (?, ?, ?, ?)`,
      );
      const targets: Record<string, UserExerciseTarget> = {};
      for (const ex of activeExercises) {
        const chosen = input.baselines?.[ex.id];
        const baseline =
          typeof chosen === 'number' && Number.isFinite(chosen)
            ? clampInt(chosen, 1, 600)
            : ex.defaultBaseline;
        insertTarget.run(id, ex.id, baseline, joinedAt);
        targets[ex.id] = { baseline, startedAt: joinedAt };
      }

      this.db.exec('COMMIT');

      return {
        id,
        username: input.username,
        name: input.displayName.trim().slice(0, 32),
        role: input.role.trim().slice(0, 28) || 'Office',
        color: input.color,
        isAdmin: isAdmin === 1,
        joinedAt,
        targets,
        hiddenExerciseIds,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateUserProfile(
    userId: string,
    patch: {
      displayName?: string;
      role?: string;
      color?: string;
      passwordHash?: string;
      baselines?: Record<string, number>;
      hiddenExerciseIds?: string[];
    },
  ): PublicUser | null {
    const existing = this.getUserById(userId);
    if (!existing) return null;

    const displayName = (patch.displayName ?? existing.name).trim().slice(0, 32) || existing.name;
    const role = (patch.role ?? existing.role).trim().slice(0, 28) || 'Office';
    const color = patch.color ?? existing.color;
    const passwordHash = patch.passwordHash ?? existing.passwordHash;
    const hiddenExerciseIds =
      patch.hiddenExerciseIds !== undefined
        ? this.sanitizeAndValidateHiddenExercises(patch.hiddenExerciseIds)
        : existing.hiddenExerciseIds;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE users
           SET display_name = ?, role = ?, color = ?, password_hash = ?, hidden_exercise_ids = ?
           WHERE id = ?`,
        )
        .run(
          displayName,
          role,
          color,
          passwordHash,
          JSON.stringify(hiddenExerciseIds),
          userId,
        );

      if (patch.baselines) {
        const exercises = this.listExercises(true);
        const validIds = new Set(exercises.map((e) => e.id));
        const upsertTarget = this.db.prepare(
          `INSERT INTO user_exercise_targets (user_id, exercise_id, baseline, started_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, exercise_id) DO UPDATE SET
             baseline = excluded.baseline`,
        );
        for (const [exId, val] of Object.entries(patch.baselines)) {
          if (!validIds.has(exId) || typeof val !== 'number' || !Number.isFinite(val)) continue;
          upsertTarget.run(userId, exId, clampInt(val, 1, 600), existing.joinedAt);
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      id: existing.id,
      username: existing.username,
      name: displayName,
      role,
      color,
      isAdmin: existing.isAdmin,
      joinedAt: existing.joinedAt,
      targets: this.getUserTargets(userId),
      hiddenExerciseIds,
    };
  }

  resetUserPassword(userId: string, passwordHash: string): boolean {
    const res = this.db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(passwordHash, userId);
    if (res.changes > 0) {
      this.deleteUserSessions(userId);
      return true;
    }
    return false;
  }

  deleteUser(userId: string): boolean {
    const res = this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return res.changes > 0;
  }

  createSession(userId: string, tokenHash: string, now: Date = new Date()): string {
    const expiresIso = new Date(
      now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    this.db
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(tokenHash, userId, now.toISOString(), expiresIso);
    return expiresIso;
  }

  getSession(tokenHash: string, now: Date = new Date()): SessionLookupResult | null {
    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const row = this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.role, u.color, u.is_admin, u.joined_at, u.hidden_exercise_ids, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as unknown as (Omit<UserRow, 'password_hash'> & { expires_at: string }) | undefined;

    if (!row) return null;
    if (row.expires_at <= nowIso) {
      this.deleteSession(tokenHash);
      return null;
    }

    let expiresAt = row.expires_at;
    let refreshed = false;
    const expiresMs = Date.parse(row.expires_at);
    const refreshThreshold = nowMs + SESSION_REFRESH_THRESHOLD_DAYS * 24 * 60 * 60 * 1000;
    if (Number.isNaN(expiresMs) || expiresMs < refreshThreshold) {
      expiresAt = new Date(nowMs + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
      this.db
        .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
        .run(expiresAt, tokenHash);
      refreshed = true;
    }

    return {
      user: {
        id: row.id,
        username: row.username,
        name: row.display_name,
        role: row.role,
        color: row.color,
        isAdmin: row.is_admin === 1,
        joinedAt: row.joined_at,
        targets: this.getUserTargets(row.id),
        hiddenExerciseIds: parseHiddenExerciseIds(row.hidden_exercise_ids),
      },
      expiresAt,
      refreshed,
    };
  }

  getSessionUser(tokenHash: string, now: Date = new Date()): PublicUser | null {
    return this.getSession(tokenHash, now)?.user ?? null;
  }

  countActiveSessions(now: Date = new Date()): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM sessions WHERE expires_at > ?')
      .get(now.toISOString()) as unknown as { count: number };
    return Number(row.count);
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteUserSessions(userId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  pruneExpiredSessions(now: Date = new Date()): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
  }

  getAllLogs(): Record<string, Record<string, DayLog>> {
    const rows = this.db
      .prepare(
        `SELECT user_id, date_key, slot, exercise_id, completed, target_value, completed_at
         FROM exercise_logs
         WHERE completed = 1`,
      )
      .all() as unknown as ExerciseLogRow[];

    const logs: Record<string, Record<string, DayLog>> = {};
    for (const row of rows) {
      const slot = row.slot as SessionPeriod;
      if (slot !== 'am' && slot !== 'pm' && slot !== 'night') continue;

      if (!logs[row.user_id]) logs[row.user_id] = {};
      if (!logs[row.user_id][row.date_key]) {
        logs[row.user_id][row.date_key] = createEmptyDayLog();
      }
      const session = logs[row.user_id][row.date_key][slot];
      session.exercises[row.exercise_id] = {
        completed: true,
        target: row.target_value,
        completedAt: row.completed_at,
      };
      if (!session.completedAt || row.completed_at > session.completedAt) {
        session.completedAt = row.completed_at;
      }
    }
    return logs;
  }

  getUserDayLog(userId: string, dateKey: string): DayLog {
    const rows = this.db
      .prepare(
        `SELECT slot, exercise_id, completed, target_value, completed_at
         FROM exercise_logs
         WHERE user_id = ? AND date_key = ? AND completed = 1`,
      )
      .all(userId, dateKey) as unknown as Array<Omit<ExerciseLogRow, 'user_id' | 'date_key'>>;

    const day = createEmptyDayLog();
    for (const row of rows) {
      const slot = row.slot as SessionPeriod;
      if (slot !== 'am' && slot !== 'pm' && slot !== 'night') continue;
      day[slot].exercises[row.exercise_id] = {
        completed: true,
        target: row.target_value,
        completedAt: row.completed_at,
      };
      if (!day[slot].completedAt || row.completed_at > day[slot].completedAt) {
        day[slot].completedAt = row.completed_at;
      }
    }
    return day;
  }

  /**
   * Replaces a user's logged exercises for a single daily time block (am, pm, or night)
   * without ever touching or deleting logs in the other two blocks.
   */
  replaceUserSlotLog(
    user: PublicUser,
    dateKey: string,
    slot: SessionPeriod,
    checks: Record<string, boolean>,
    now: Date = new Date(),
  ): DayLog {
    const exercises = this.listExercises(true);
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const existing = this.getUserDayLog(user.id, dateKey);
    const nowIso = now.toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('DELETE FROM exercise_logs WHERE user_id = ? AND date_key = ? AND slot = ?')
        .run(user.id, dateKey, slot);

      const insertStmt = this.db.prepare(
        `INSERT INTO exercise_logs
          (user_id, date_key, slot, exercise_id, completed, target_value, completed_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
      );

      for (const [exId, isChecked] of Object.entries(checks)) {
        if (!isChecked) continue;
        const ex = byId.get(exId);
        if (!ex) continue;

        const prevEntry = existing[slot].exercises[exId];
        const targetValue =
          prevEntry?.completed && prevEntry.target > 0
            ? prevEntry.target
            : computeTargetForDate(ex, user.targets[exId], user.joinedAt, dateKey);
        const completedAt = prevEntry?.completedAt ?? nowIso;

        insertStmt.run(user.id, dateKey, slot, exId, targetValue, completedAt);
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getUserDayLog(user.id, dateKey);
  }

  /**
   * Replaces a user's logged exercises for a given date across AM, PM, and Night.
   * Snapshots each exercise's progressive weekly target at log time so historical
   * volume stays accurate even if baselines change later.
   */
  replaceUserDayLog(
    user: PublicUser,
    dateKey: string,
    payload: Record<SessionPeriod, Record<string, boolean>>,
  ): DayLog {
    const exercises = this.listExercises(true);
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const existing = this.getUserDayLog(user.id, dateKey);
    const nowIso = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('DELETE FROM exercise_logs WHERE user_id = ? AND date_key = ?')
        .run(user.id, dateKey);

      const insertStmt = this.db.prepare(
        `INSERT INTO exercise_logs
          (user_id, date_key, slot, exercise_id, completed, target_value, completed_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
      );

      for (const slot of SESSION_PERIODS) {
        const checks = payload[slot] ?? {};
        for (const [exId, isChecked] of Object.entries(checks)) {
          if (!isChecked) continue;
          const ex = byId.get(exId);
          if (!ex) continue;

          // Keep previously logged snapshot if already completed on that slot, else compute this week's target
          const prevEntry = existing[slot].exercises[exId];
          const targetValue =
            prevEntry?.completed && prevEntry.target > 0
              ? prevEntry.target
              : computeTargetForDate(ex, user.targets[exId], user.joinedAt, dateKey);
          const completedAt = prevEntry?.completedAt ?? nowIso;

          insertStmt.run(user.id, dateKey, slot, exId, targetValue, completedAt);
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getUserDayLog(user.id, dateKey);
  }

  // --- App config (VAPID keys, etc.) & Web Push Reminders ---

  getAppConfig(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM app_config WHERE key = ?')
      .get(key) as unknown as { value: string } | undefined;
    return row ? row.value : null;
  }

  setAppConfig(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO app_config (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  upsertPushSubscription(input: {
    userId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    deviceLabel?: string;
    timezone?: string;
  }): void {
    const nowIso = new Date().toISOString();
    const label = (input.deviceLabel ?? 'Device').trim().slice(0, 60) || 'Device';

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, device_label, created_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(endpoint) DO UPDATE SET
             user_id = excluded.user_id,
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             device_label = excluded.device_label,
             last_used_at = excluded.last_used_at`,
        )
        .run(input.endpoint, input.userId, input.p256dh, input.auth, label, nowIso, nowIso);

      // Ensure reminder_preferences row exists for this user with detected timezone
      const existingPrefs = this.db
        .prepare('SELECT user_id FROM reminder_preferences WHERE user_id = ?')
        .get(input.userId);
      if (!existingPrefs) {
        const tz = sanitizeTimezone(input.timezone ?? 'Europe/Madrid');
        this.db
          .prepare(
            `INSERT INTO reminder_preferences
              (user_id, enabled, timezone, am_enabled, am_time, pm_enabled, pm_time, night_enabled, night_time, weekdays_only, updated_at)
             VALUES (?, 1, ?, 1, '10:30', 1, '16:00', 1, '21:00', 1, ?)`,
          )
          .run(input.userId, tz, nowIso);
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  deletePushSubscription(userId: string, endpoint: string): boolean {
    const res = this.db
      .prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
      .run(userId, endpoint);
    return res.changes > 0;
  }

  touchPushSubscription(endpoint: string): void {
    this.db
      .prepare('UPDATE push_subscriptions SET last_used_at = ? WHERE endpoint = ?')
      .run(new Date().toISOString(), endpoint);
  }

  listUserPushSubscriptions(userId: string): PushSubscriptionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT endpoint, user_id, p256dh, auth, device_label, created_at, last_used_at
         FROM push_subscriptions
         WHERE user_id = ?
         ORDER BY created_at DESC`,
      )
      .all(userId) as unknown as Array<{
      endpoint: string;
      user_id: string;
      p256dh: string;
      auth: string;
      device_label: string;
      created_at: string;
      last_used_at: string;
    }>;

    return rows.map((r) => ({
      endpoint: r.endpoint,
      userId: r.user_id,
      p256dh: r.p256dh,
      auth: r.auth,
      deviceLabel: r.device_label,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
    }));
  }

  listUsersWithPushSubscriptions(): PublicUser[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT u.id, u.username, u.display_name, u.role, u.color, u.is_admin, u.joined_at, u.hidden_exercise_ids
         FROM users u
         JOIN push_subscriptions ps ON ps.user_id = u.id`,
      )
      .all() as unknown as Array<Omit<UserRow, 'password_hash'>>;

    const targetMap = this.getAllUserTargetsMap();
    return rows.map((row) => ({
      id: row.id,
      username: row.username,
      name: row.display_name,
      role: row.role,
      color: row.color,
      isAdmin: row.is_admin === 1,
      joinedAt: row.joined_at,
      targets: targetMap.get(row.id) ?? {},
      hiddenExerciseIds: parseHiddenExerciseIds(row.hidden_exercise_ids),
    }));
  }

  getUserSavedTimezone(userId: string): string | null {
    const row = this.db
      .prepare('SELECT timezone FROM reminder_preferences WHERE user_id = ?')
      .get(userId) as unknown as { timezone: string } | undefined;
    if (!row || !isValidTimezone(row.timezone)) return null;
    return row.timezone.trim();
  }

  getReminderPreferences(userId: string): ReminderPreferences {
    const row = this.db
      .prepare('SELECT * FROM reminder_preferences WHERE user_id = ?')
      .get(userId) as unknown as
      | {
          enabled: number;
          timezone: string;
          am_enabled: number;
          am_time: string;
          pm_enabled: number;
          pm_time: string;
          night_enabled: number;
          night_time: string;
          weekdays_only: number;
        }
      | undefined;

    if (!row) {
      return {
        enabled: true,
        timezone: 'Europe/Madrid',
        amEnabled: true,
        amTime: '10:30',
        pmEnabled: true,
        pmTime: '16:00',
        nightEnabled: true,
        nightTime: '21:00',
        weekdaysOnly: true,
      };
    }

    return {
      enabled: row.enabled === 1,
      timezone: row.timezone,
      amEnabled: row.am_enabled === 1,
      amTime: row.am_time,
      pmEnabled: row.pm_enabled === 1,
      pmTime: row.pm_time,
      nightEnabled: row.night_enabled === 1,
      nightTime: row.night_time,
      weekdaysOnly: row.weekdays_only === 1,
    };
  }

  upsertReminderPreferences(
    userId: string,
    patch: Partial<ReminderPreferences>,
  ): ReminderPreferences {
    const current = this.getReminderPreferences(userId);
    const next: ReminderPreferences = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
      timezone:
        typeof patch.timezone === 'string' && patch.timezone.trim()
          ? sanitizeTimezone(patch.timezone)
          : current.timezone,
      amEnabled: patch.amEnabled !== undefined ? Boolean(patch.amEnabled) : current.amEnabled,
      amTime: sanitizeHhMm(patch.amTime, current.amTime),
      pmEnabled: patch.pmEnabled !== undefined ? Boolean(patch.pmEnabled) : current.pmEnabled,
      pmTime: sanitizeHhMm(patch.pmTime, current.pmTime),
      nightEnabled:
        patch.nightEnabled !== undefined ? Boolean(patch.nightEnabled) : current.nightEnabled,
      nightTime: sanitizeHhMm(patch.nightTime, current.nightTime),
      weekdaysOnly:
        patch.weekdaysOnly !== undefined ? Boolean(patch.weekdaysOnly) : current.weekdaysOnly,
    };

    this.db
      .prepare(
        `INSERT INTO reminder_preferences
          (user_id, enabled, timezone, am_enabled, am_time, pm_enabled, pm_time, night_enabled, night_time, weekdays_only, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           enabled = excluded.enabled,
           timezone = excluded.timezone,
           am_enabled = excluded.am_enabled,
           am_time = excluded.am_time,
           pm_enabled = excluded.pm_enabled,
           pm_time = excluded.pm_time,
           night_enabled = excluded.night_enabled,
           night_time = excluded.night_time,
           weekdays_only = excluded.weekdays_only,
           updated_at = excluded.updated_at`,
      )
      .run(
        userId,
        next.enabled ? 1 : 0,
        next.timezone,
        next.amEnabled ? 1 : 0,
        next.amTime,
        next.pmEnabled ? 1 : 0,
        next.pmTime,
        next.nightEnabled ? 1 : 0,
        next.nightTime,
        next.weekdaysOnly ? 1 : 0,
        new Date().toISOString(),
      );

    return next;
  }

  hasReminderBeenSent(userId: string, dateKey: string, slot: SessionPeriod): boolean {
    const row = this.db
      .prepare(
        'SELECT 1 AS found FROM reminder_deliveries WHERE user_id = ? AND date_key = ? AND slot = ?',
      )
      .get(userId, dateKey, slot);
    return Boolean(row);
  }

  recordReminderSent(userId: string, dateKey: string, slot: SessionPeriod): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO reminder_deliveries (user_id, date_key, slot, sent_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(userId, dateKey, slot, new Date().toISOString());
  }

  private mapInternalUser(row: UserRow): InternalUser {
    return {
      id: row.id,
      username: row.username,
      name: row.display_name,
      role: row.role,
      color: row.color,
      passwordHash: row.password_hash,
      isAdmin: row.is_admin === 1,
      joinedAt: row.joined_at,
      targets: this.getUserTargets(row.id),
      hiddenExerciseIds: parseHiddenExerciseIds(row.hidden_exercise_ids),
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore checkpoint errors for in-memory or already-closed DBs
    }
    this.db.close();
  }
}

export function createEmptyDayLog(): DayLog {
  return {
    am: { exercises: {} },
    pm: { exercises: {} },
    night: { exercises: {} },
  };
}

function mapExerciseRow(row: ExerciseRow): ExerciseDefinition {
  const icon: ExerciseIconKind = isExerciseIconKind(row.icon) ? row.icon : 'generic';
  return {
    id: row.id,
    name: row.name,
    unit: row.unit === 'seconds' ? 'seconds' : 'reps',
    defaultBaseline: row.default_baseline,
    weeklyIncrement: row.weekly_increment,
    icon,
    sortOrder: row.sort_order,
    active: row.active === 1,
  };
}

function parseHiddenExerciseIds(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)),
    );
  } catch {
    return [];
  }
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sanitizeHhMm(value: string | undefined, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(trimmed) ? trimmed : fallback;
}

function sanitizeTimezone(tz: string): string {
  const trimmed = tz.trim().slice(0, 64);
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).format(new Date());
    return trimmed;
  } catch {
    return 'Europe/Madrid';
  }
}
