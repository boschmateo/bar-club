import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SESSION_REFRESH_THRESHOLD_DAYS, SESSION_TTL_DAYS } from './auth.ts';
import type {
  BadgeCategory,
  BadgeDefinitionRecord,
  BadgeIconKind,
  BadgeMaterial,
  BadgeRule,
  BadgeShape,
  BadgeTier,
  PhysicalBadgeStatus,
  UserBadgeRecord,
} from './badges.ts';
import {
  BUILTIN_BADGES,
  evaluateUserBadgeRule,
  isBadgeCategory,
  isBadgeIconKind,
  isBadgeMaterial,
  isBadgeShape,
  isBadgeTier,
  isPhysicalBadgeStatus,
  validateBadgeRule,
} from './badges.ts';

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

export const DEFAULT_WEEKLY_PROGRESSION_DAYS = 3;
export const MIN_WEEKLY_PROGRESSION_DAYS = 1;
export const MAX_WEEKLY_PROGRESSION_DAYS = 7;

export type ProgressionAction = 'hold_last' | 'hold_current' | 'step_back' | 'resume';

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
  currentLevel: number;
  earnedIncrement: number;
  holdProgression: boolean;
  lastEvaluatedWeek: string; // YYYY-MM-DD (Monday)
  lastLeveledUpWeek: string | null; // YYYY-MM-DD (Monday) or null
  lastCompletedTarget: number | null;
  previousWeekCompletedTarget: number | null;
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
  weeklyProgressionMinDays: number;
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
  pinnedBadgeId?: string | null;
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
  weekly_progression_min_days?: number;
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
  pinned_badge_id?: string | null;
}

interface BadgeDefinitionRow {
  id: string;
  source: string;
  name: string;
  description: string;
  category: string;
  tier: string;
  shape: string;
  material: string;
  icon: string;
  rule_json: string;
  is_physical: number;
  sort_order: number;
  active: number;
  created_at: string;
}

interface UserBadgeRow {
  user_id: string;
  badge_id: string;
  edition_number: number;
  unlocked_at: string;
  granted_by: string | null;
  dedication: string;
  physical_status: string;
  physical_updated_at: string | null;
}

interface UserTargetRow {
  user_id: string;
  exercise_id: string;
  baseline: number;
  started_at: string;
  current_level?: number;
  earned_increment?: number;
  hold_progression?: number;
  last_evaluated_week?: string;
  last_leveled_up_week?: string | null;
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
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const mondayOffset = day === 0 ? 6 : day - 1;
  dt.setUTCDate(dt.getUTCDate() - mondayOffset);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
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

export function doesDayQualifyForRule(
  day: DayLog | undefined,
  activeExercises: readonly ExerciseDefinition[],
  streakRule: StreakRule,
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
): boolean {
  if (!day || activeExercises.length === 0) return false;
  const effectiveRequired = Math.min(
    clampInt(requiredExercisesPerSession, MIN_REQUIRED_EXERCISES, MAX_REQUIRED_EXERCISES),
    activeExercises.length,
  );
  if (effectiveRequired <= 0) return false;

  let completedSlots = 0;
  for (const slot of SESSION_PERIODS) {
    let completedCount = 0;
    for (const ex of activeExercises) {
      if (day[slot]?.exercises[ex.id]?.completed) {
        completedCount += 1;
      }
    }
    if (completedCount >= effectiveRequired) {
      completedSlots += 1;
    }
  }

  if (streakRule === 'full') return completedSlots === 3;
  if (streakRule === 'two') return completedSlots >= 2;
  return completedSlots >= 1;
}

export function countQualifyingDaysInWeek(
  userLogs: Record<string, DayLog> | undefined,
  activeExercises: readonly ExerciseDefinition[],
  weekMondayKey: string,
  streakRule: StreakRule,
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
  upToDateKey?: string,
): number {
  if (!userLogs || activeExercises.length === 0) return 0;
  let qualifyingDays = 0;
  for (let offset = 0; offset < 7; offset++) {
    const dayKey = shiftDateKey(weekMondayKey, offset);
    if (upToDateKey && dayKey > upToDateKey) break;
    if (doesDayQualifyForRule(userLogs[dayKey], activeExercises, streakRule, requiredExercisesPerSession)) {
      qualifyingDays += 1;
    }
  }
  return qualifyingDays;
}

export function resolveHoldLastState(input: {
  baseline: number;
  earnedIncrement: number;
  currentLevel: number;
  weeklyIncrement: number;
  lastLeveledUpWeek: string | null;
  currentWeekMon: string;
  previousWeekCompletedTarget: number | null;
  lastCompletedTarget: number | null;
}): {
  target: number;
  earnedIncrement: number;
  currentLevel: number;
  lastLeveledUpWeek: string | null;
  steppedBack: boolean;
} {
  const baseline = Math.max(1, input.baseline);
  const currentEarned = Math.max(0, input.earnedIncrement);
  const currentTarget = Math.max(1, baseline + currentEarned);

  let targetToHold = currentTarget;
  if (currentEarned > 0) {
    if (
      input.previousWeekCompletedTarget !== null &&
      input.previousWeekCompletedTarget > 0 &&
      input.previousWeekCompletedTarget < currentTarget
    ) {
      targetToHold = Math.max(baseline, input.previousWeekCompletedTarget);
    } else if (
      input.lastCompletedTarget !== null &&
      input.lastCompletedTarget > 0 &&
      input.lastCompletedTarget < currentTarget
    ) {
      targetToHold = Math.max(baseline, input.lastCompletedTarget);
    } else if (input.lastLeveledUpWeek === input.currentWeekMon && input.weeklyIncrement > 0) {
      targetToHold = Math.max(baseline, currentTarget - input.weeklyIncrement);
    }
  }

  const steppedBack = targetToHold < currentTarget;
  if (!steppedBack) {
    return {
      target: currentTarget,
      earnedIncrement: currentEarned,
      currentLevel: Math.max(0, input.currentLevel),
      lastLeveledUpWeek: input.lastLeveledUpWeek,
      steppedBack: false,
    };
  }

  const nextEarned = Math.max(0, targetToHold - baseline);
  const nextLevel =
    input.weeklyIncrement > 0
      ? Math.max(0, Math.round(nextEarned / input.weeklyIncrement))
      : nextEarned > 0
        ? Math.max(1, input.currentLevel - 1)
        : 0;
  const nextLeveledUpWeek =
    input.lastLeveledUpWeek === input.currentWeekMon ? null : input.lastLeveledUpWeek;

  return {
    target: Math.max(1, baseline + nextEarned),
    earnedIncrement: nextEarned,
    currentLevel: nextLevel,
    lastLeveledUpWeek: nextLeveledUpWeek,
    steppedBack: true,
  };
}

/**
 * Single source of truth for resolving an exercise target on the server.
 * Matches client `getUserExerciseTarget()` identically: uses persisted earned
 * progression (`earnedIncrement` / `currentLevel`) so targets never climb
 * blindly on missed weeks or while holding pace.
 */
export function computeTargetForDate(
  exercise: ExerciseDefinition,
  userTarget: Partial<UserExerciseTarget> | undefined,
  _fallbackJoinedAt: string,
  _dateKey: string,
): number {
  const baseline = userTarget?.baseline ?? exercise.defaultBaseline;
  const earnedIncrement =
    typeof userTarget?.earnedIncrement === 'number' && Number.isFinite(userTarget.earnedIncrement)
      ? Math.max(0, Math.round(userTarget.earnedIncrement))
      : typeof userTarget?.currentLevel === 'number' && Number.isFinite(userTarget.currentLevel)
        ? Math.max(0, Math.round(userTarget.currentLevel)) * Math.max(0, exercise.weeklyIncrement)
        : 0;
  return Math.max(1, baseline + earnedIncrement);
}

export interface BarClubDbOptions {
  now?: () => Date;
}

export class BarClubDb {
  private readonly db: DatabaseSync;
  private readonly getNow: () => Date;
  private closed = false;

  constructor(dbPath: string, options: BarClubDbOptions = {}) {
    this.getNow = options.now ?? (() => new Date());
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
    const nowDate = this.getNow();
    const nowIso = nowDate.toISOString();

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS club_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        club_name TEXT NOT NULL DEFAULT 'SPBarOffice',
        schedule TEXT NOT NULL DEFAULT 'weekdays',
        streak_rule TEXT NOT NULL DEFAULT 'full',
        required_exercises_per_session INTEGER NOT NULL DEFAULT 3,
        weekly_progression_min_days INTEGER NOT NULL DEFAULT 3,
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
        current_level INTEGER NOT NULL DEFAULT 0,
        earned_increment INTEGER NOT NULL DEFAULT 0,
        hold_progression INTEGER NOT NULL DEFAULT 0,
        last_evaluated_week TEXT NOT NULL DEFAULT '',
        last_leveled_up_week TEXT,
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

      CREATE TABLE IF NOT EXISTS badge_definitions (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL DEFAULT 'builtin',
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'special',
        tier TEXT NOT NULL DEFAULT 'bronze',
        shape TEXT NOT NULL DEFAULT 'coin',
        material TEXT NOT NULL DEFAULT 'bronze',
        icon TEXT NOT NULL DEFAULT 'trophy',
        rule_json TEXT NOT NULL DEFAULT '{"type":"manual"}',
        is_physical INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_badges (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        badge_id TEXT NOT NULL REFERENCES badge_definitions(id) ON DELETE CASCADE,
        edition_number INTEGER NOT NULL DEFAULT 1,
        unlocked_at TEXT NOT NULL,
        granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        dedication TEXT NOT NULL DEFAULT '',
        physical_status TEXT NOT NULL DEFAULT 'none',
        physical_updated_at TEXT,
        PRIMARY KEY (user_id, badge_id)
      );

      CREATE INDEX IF NOT EXISTS idx_user_badges_badge ON user_badges(badge_id, edition_number);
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
        'weekly_progression_min_days',
        `ALTER TABLE club_settings ADD COLUMN weekly_progression_min_days INTEGER NOT NULL DEFAULT ${DEFAULT_WEEKLY_PROGRESSION_DAYS};`,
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
    if (!userCols.some((c) => c.name === 'pinned_badge_id')) {
      this.db.exec('ALTER TABLE users ADD COLUMN pinned_badge_id TEXT;');
    }

    const targetCols = this.db
      .prepare('PRAGMA table_info(user_exercise_targets)')
      .all() as unknown as Array<{ name: string }>;
    const hadProgressionColumns = targetCols.some((c) => c.name === 'last_evaluated_week');
    const targetMigrations: Array<[string, string]> = [
      [
        'current_level',
        'ALTER TABLE user_exercise_targets ADD COLUMN current_level INTEGER NOT NULL DEFAULT 0;',
      ],
      [
        'earned_increment',
        'ALTER TABLE user_exercise_targets ADD COLUMN earned_increment INTEGER NOT NULL DEFAULT 0;',
      ],
      [
        'hold_progression',
        'ALTER TABLE user_exercise_targets ADD COLUMN hold_progression INTEGER NOT NULL DEFAULT 0;',
      ],
      [
        'last_evaluated_week',
        "ALTER TABLE user_exercise_targets ADD COLUMN last_evaluated_week TEXT NOT NULL DEFAULT '';",
      ],
      [
        'last_leveled_up_week',
        'ALTER TABLE user_exercise_targets ADD COLUMN last_leveled_up_week TEXT;',
      ],
    ];
    for (const [col, sql] of targetMigrations) {
      if (!targetCols.some((c) => c.name === col)) {
        this.db.exec(sql);
      }
    }

    const existingSettings = this.db.prepare('SELECT * FROM club_settings WHERE id = 1').get() as
      | SettingsRow
      | undefined;

    if (!existingSettings) {
      this.db
        .prepare(
          `INSERT INTO club_settings
            (id, club_name, schedule, streak_rule, required_exercises_per_session, weekly_progression_min_days, club_timezone, am_start, am_end, pm_start, pm_end, night_start, night_end, pull_ups_target, hang_seconds_target, push_ups_target, invite_code, updated_at)
           VALUES (1, 'SPBarOffice', 'weekdays', 'full', ?, ?, ?, ?, ?, ?, ?, ?, ?, 5, 60, 10, '', ?)`,
        )
        .run(
          DEFAULT_REQUIRED_EXERCISES,
          DEFAULT_WEEKLY_PROGRESSION_DAYS,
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

    const migratedSettings = this.getSettings(false);
    const todayKey = getDateKeyInTimezone(nowDate, migratedSettings.clubTimezone);
    const currentWeekMon = getStartOfWeekKey(todayKey);

    // Smooth one-time backfill for existing pre-IDEA-007 target rows so active targets
    // stay continuous on deploy (no sudden target drops or jumps) while historical
    // exercise_logs.target_value snapshots remain completely untouched.
    const uninitializedRows = this.db
      .prepare(
        `SELECT user_id, exercise_id, baseline, started_at
         FROM user_exercise_targets
         WHERE last_evaluated_week = ''`,
      )
      .all() as unknown as Array<{
      user_id: string;
      exercise_id: string;
      baseline: number;
      started_at: string;
    }>;

    if (uninitializedRows.length > 0) {
      const allExMap = new Map(this.listExercises(true).map((e) => [e.id, e]));
      const updateTarget = this.db.prepare(
        `UPDATE user_exercise_targets
         SET current_level = ?, earned_increment = ?, hold_progression = 0, last_evaluated_week = ?, last_leveled_up_week = NULL
         WHERE user_id = ? AND exercise_id = ?`,
      );
      for (const row of uninitializedRows) {
        const ex = allExMap.get(row.exercise_id);
        const startMon = isValidDateKey(row.started_at)
          ? getStartOfWeekKey(row.started_at)
          : currentWeekMon;
        const weeks =
          !hadProgressionColumns && isValidDateKey(row.started_at)
            ? getWeeksElapsed(row.started_at, todayKey)
            : 0;
        const inc = ex && ex.weeklyIncrement > 0 ? ex.weeklyIncrement : 0;
        const level = inc > 0 ? weeks : 0;
        const earned = inc > 0 ? weeks * inc : 0;
        const evalWeek = currentWeekMon >= startMon ? currentWeekMon : startMon;
        updateTarget.run(level, earned, evalWeek, row.user_id, row.exercise_id);
      }
    }

    // Ensure every existing user has user_exercise_targets rows for active exercises
    const users = this.db
      .prepare('SELECT id, joined_at FROM users')
      .all() as unknown as Array<{ id: string; joined_at: string }>;
    const exercises = this.listExercises(false);
    const insertTarget = this.db.prepare(
      `INSERT OR IGNORE INTO user_exercise_targets
        (user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week)
       VALUES (?, ?, ?, ?, 0, 0, 0, ?, NULL)`,
    );
    for (const user of users) {
      const startMon = isValidDateKey(user.joined_at)
        ? getStartOfWeekKey(user.joined_at)
        : currentWeekMon;
      const evalWeek = currentWeekMon >= startMon ? currentWeekMon : startMon;
      for (const ex of exercises) {
        insertTarget.run(user.id, ex.id, ex.defaultBaseline, user.joined_at, evalWeek);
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

    // Seed built-in badge catalog idempotently without overwriting Admin customizations
    const seedBadge = this.db.prepare(
      `INSERT OR IGNORE INTO badge_definitions
        (id, source, name, description, category, tier, shape, material, icon, rule_json, is_physical, sort_order, active, created_at)
       VALUES (?, 'builtin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    );
    for (const b of BUILTIN_BADGES) {
      seedBadge.run(
        b.id,
        b.name,
        b.description,
        b.category,
        b.tier,
        b.shape,
        b.material,
        b.icon,
        JSON.stringify(b.rule),
        b.isPhysical ? 1 : 0,
        b.sortOrder,
        nowIso,
      );
    }

    // One-time chronological backfill of earned badges for existing historical logs
    const backfillDone = this.getAppConfig('badges_backfill_v1');
    if (!backfillDone) {
      this.backfillAllBadges(nowDate);
      this.setAppConfig('badges_backfill_v1', nowIso);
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
    const weeklyProgressionMinDays = clampInt(
      Number(row.weekly_progression_min_days ?? DEFAULT_WEEKLY_PROGRESSION_DAYS),
      MIN_WEEKLY_PROGRESSION_DAYS,
      MAX_WEEKLY_PROGRESSION_DAYS,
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
      weeklyProgressionMinDays,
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

  updateSettings(
    patch: {
      clubName?: string;
      schedule?: StreakSchedule;
      streakRule?: StreakRule;
      requiredExercisesPerSession?: number;
      weeklyProgressionMinDays?: number;
      clubTimezone?: string;
      sessionWindows?: SessionWindows;
      inviteCode?: string;
    },
    now: Date = this.getNow(),
  ): ClubSettingsRecord {
    // Finalize any already-finished prior weeks under the previous rule before applying rule changes
    if (
      patch.weeklyProgressionMinDays !== undefined ||
      patch.streakRule !== undefined ||
      patch.requiredExercisesPerSession !== undefined ||
      patch.clubTimezone !== undefined
    ) {
      this.syncWeeklyProgression(now);
    }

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
    const weeklyProgressionMinDays =
      patch.weeklyProgressionMinDays !== undefined &&
      Number.isFinite(patch.weeklyProgressionMinDays)
        ? clampInt(
            patch.weeklyProgressionMinDays,
            MIN_WEEKLY_PROGRESSION_DAYS,
            MAX_WEEKLY_PROGRESSION_DAYS,
          )
        : current.weeklyProgressionMinDays;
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
    const updatedAt = now.toISOString();

    this.db
      .prepare(
        `UPDATE club_settings
         SET club_name = ?,
             schedule = ?,
             streak_rule = ?,
             required_exercises_per_session = ?,
             weekly_progression_min_days = ?,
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
        weeklyProgressionMinDays,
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

  /**
   * Lazily and atomically evaluates Monday weekly progression rollovers up through
   * the current week in `clubTimezone`. Fast-paths to a single query during the week
   * when all users are already synced.
   */
  syncWeeklyProgression(now: Date = this.getNow()): void {
    const settings = this.getSettings(false);
    const todayKey = getDateKeyInTimezone(now, settings.clubTimezone);
    this.syncWeeklyProgressionForDateKey(todayKey);
  }

  syncWeeklyProgressionForDateKey(targetDateKey: string): void {
    if (!isValidDateKey(targetDateKey)) return;
    const targetWeekMon = getStartOfWeekKey(targetDateKey);

    const pending = this.db
      .prepare(
        `SELECT 1 AS found
         FROM user_exercise_targets
         WHERE last_evaluated_week < ?
         LIMIT 1`,
      )
      .get(targetWeekMon);
    if (!pending) return;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const settings = this.getSettings(false);
      const allExercises = this.listExercises(true);
      const activeExercises = allExercises.filter((e) => e.active);
      const exById = new Map(allExercises.map((e) => [e.id, e]));

      const staleRows = this.db
        .prepare(
          `SELECT user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week
           FROM user_exercise_targets
           WHERE last_evaluated_week < ?`,
        )
        .all(targetWeekMon) as unknown as UserTargetRow[];

      if (staleRows.length === 0) {
        this.db.exec('COMMIT');
        return;
      }

      const rowsByUser = new Map<string, UserTargetRow[]>();
      for (const row of staleRows) {
        let list = rowsByUser.get(row.user_id);
        if (!list) {
          list = [];
          rowsByUser.set(row.user_id, list);
        }
        list.push(row);
      }

      const selectLogsStmt = this.db.prepare(
        `SELECT date_key, slot, exercise_id, target_value, completed_at
         FROM exercise_logs
         WHERE user_id = ? AND completed = 1 AND date_key >= ? AND date_key < ?`,
      );
      const updateRowStmt = this.db.prepare(
        `UPDATE user_exercise_targets
         SET current_level = ?, earned_increment = ?, last_evaluated_week = ?, last_leveled_up_week = ?
         WHERE user_id = ? AND exercise_id = ?`,
      );

      for (const [userId, rows] of rowsByUser.entries()) {
        const states = rows.map((row) => {
          const rawWeek = row.last_evaluated_week && isValidDateKey(row.last_evaluated_week)
            ? row.last_evaluated_week
            : isValidDateKey(row.started_at)
              ? row.started_at
              : targetWeekMon;
          return {
            exerciseId: row.exercise_id,
            currentLevel: Math.max(0, Number(row.current_level ?? 0)),
            earnedIncrement: Math.max(0, Number(row.earned_increment ?? 0)),
            holdProgression: Number(row.hold_progression ?? 0) === 1,
            evaluatedWeek: getStartOfWeekKey(rawWeek),
            lastLeveledUpWeek: row.last_leveled_up_week ?? null,
          };
        });

        let earliestWeek = targetWeekMon;
        for (const st of states) {
          if (st.evaluatedWeek < earliestWeek) {
            earliestWeek = st.evaluatedWeek;
          }
        }

        if (earliestWeek < targetWeekMon) {
          const logRows = selectLogsStmt.all(userId, earliestWeek, targetWeekMon) as unknown as Array<{
            date_key: string;
            slot: string;
            exercise_id: string;
            target_value: number;
            completed_at: string;
          }>;

          const userLogs: Record<string, DayLog> = {};
          for (const lr of logRows) {
            const slot = lr.slot as SessionPeriod;
            if (slot !== 'am' && slot !== 'pm' && slot !== 'night') continue;
            if (!userLogs[lr.date_key]) {
              userLogs[lr.date_key] = createEmptyDayLog();
            }
            userLogs[lr.date_key][slot].exercises[lr.exercise_id] = {
              completed: true,
              target: lr.target_value,
              completedAt: lr.completed_at,
            };
          }

          let weekMon = earliestWeek;
          while (weekMon < targetWeekMon) {
            const nextWeekMon = shiftDateKey(weekMon, 7);
            const qualifyingDays = countQualifyingDaysInWeek(
              userLogs,
              activeExercises,
              weekMon,
              settings.streakRule,
              settings.requiredExercisesPerSession,
            );
            const earnedStepUp = qualifyingDays >= settings.weeklyProgressionMinDays;

            for (const st of states) {
              if (st.evaluatedWeek !== weekMon) continue;
              const ex = exById.get(st.exerciseId);
              if (earnedStepUp && !st.holdProgression && ex && ex.active && ex.weeklyIncrement > 0) {
                st.earnedIncrement += ex.weeklyIncrement;
                st.currentLevel += 1;
                st.lastLeveledUpWeek = nextWeekMon;
              }
              st.evaluatedWeek = nextWeekMon;
            }

            weekMon = nextWeekMon;
          }
        }

        for (const st of states) {
          updateRowStmt.run(
            st.currentLevel,
            st.earnedIncrement,
            st.evaluatedWeek,
            st.lastLeveledUpWeek,
            userId,
            st.exerciseId,
          );
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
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

  createExercise(
    input: {
      name: string;
      unit: ExerciseUnit;
      defaultBaseline: number;
      weeklyIncrement: number;
      icon?: ExerciseIconKind;
    },
    now: Date = this.getNow(),
  ): ExerciseDefinition {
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
    const nowIso = now.toISOString();
    const settings = this.getSettings(false);
    const todayKey = getDateKeyInTimezone(now, settings.clubTimezone);
    const currentWeekMon = getStartOfWeekKey(todayKey);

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
        `INSERT OR IGNORE INTO user_exercise_targets
          (user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week)
         VALUES (?, ?, ?, ?, 0, 0, 0, ?, NULL)`,
      );
      for (const u of users) {
        insertTarget.run(u.id, id, defaultBaseline, todayKey, currentWeekMon);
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
    now: Date = this.getNow(),
  ): ExerciseDefinition | null {
    const existing = this.getExerciseById(id);
    if (!existing) return null;

    if (patch.weeklyIncrement !== undefined || patch.active !== undefined) {
      this.syncWeeklyProgression(now);
    }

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
    const settings = this.getSettings(false);
    const todayKey = getDateKeyInTimezone(now, settings.clubTimezone);
    const currentWeekMon = getStartOfWeekKey(todayKey);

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
          `INSERT OR IGNORE INTO user_exercise_targets
            (user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week)
           VALUES (?, ?, ?, ?, 0, 0, 0, ?, NULL)`,
        );
        for (const u of users) {
          insertTarget.run(u.id, id, defaultBaseline, todayKey, currentWeekMon);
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

  private getLatestCompletedTargetsMap(
    currentWeekMon: string,
    userId?: string,
  ): {
    latestAny: Map<string, number>;
    latestBeforeWeek: Map<string, number>;
  } {
    const rows = userId
      ? (this.db
          .prepare(
            `SELECT user_id, exercise_id, date_key, target_value
             FROM exercise_logs
             WHERE user_id = ? AND completed = 1 AND target_value > 0
             ORDER BY date_key DESC, completed_at DESC`,
          )
          .all(userId) as unknown as Array<{
          user_id: string;
          exercise_id: string;
          date_key: string;
          target_value: number;
        }>)
      : (this.db
          .prepare(
            `SELECT user_id, exercise_id, date_key, target_value
             FROM exercise_logs
             WHERE completed = 1 AND target_value > 0
             ORDER BY date_key DESC, completed_at DESC`,
          )
          .all() as unknown as Array<{
          user_id: string;
          exercise_id: string;
          date_key: string;
          target_value: number;
        }>);

    const latestAny = new Map<string, number>();
    const latestBeforeWeek = new Map<string, number>();

    for (const row of rows) {
      const key = `${row.user_id}:${row.exercise_id}`;
      if (!latestAny.has(key)) {
        latestAny.set(key, row.target_value);
      }
      if (row.date_key < currentWeekMon && !latestBeforeWeek.has(key)) {
        latestBeforeWeek.set(key, row.target_value);
      }
    }

    return { latestAny, latestBeforeWeek };
  }

  private getCurrentWeekMondayKey(now: Date = this.getNow()): string {
    const settings = this.getSettings(false);
    return getStartOfWeekKey(getDateKeyInTimezone(now, settings.clubTimezone));
  }

  private getAllUserTargetsMap(now: Date = this.getNow()): Map<string, Record<string, UserExerciseTarget>> {
    const currentWeekMon = this.getCurrentWeekMondayKey(now);
    const rows = this.db
      .prepare(
        `SELECT user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week
         FROM user_exercise_targets`,
      )
      .all() as unknown as UserTargetRow[];

    const { latestAny, latestBeforeWeek } = this.getLatestCompletedTargetsMap(currentWeekMon);
    const map = new Map<string, Record<string, UserExerciseTarget>>();
    for (const row of rows) {
      let entry = map.get(row.user_id);
      if (!entry) {
        entry = {};
        map.set(row.user_id, entry);
      }
      const key = `${row.user_id}:${row.exercise_id}`;
      entry[row.exercise_id] = {
        baseline: row.baseline,
        startedAt: row.started_at,
        currentLevel: Math.max(0, Number(row.current_level ?? 0)),
        earnedIncrement: Math.max(0, Number(row.earned_increment ?? 0)),
        holdProgression: Number(row.hold_progression ?? 0) === 1,
        lastEvaluatedWeek: row.last_evaluated_week || getStartOfWeekKey(row.started_at),
        lastLeveledUpWeek: row.last_leveled_up_week ?? null,
        lastCompletedTarget: latestAny.get(key) ?? null,
        previousWeekCompletedTarget: latestBeforeWeek.get(key) ?? null,
      };
    }
    return map;
  }

  getUserTargets(userId: string, now: Date = this.getNow()): Record<string, UserExerciseTarget> {
    const currentWeekMon = this.getCurrentWeekMondayKey(now);
    const rows = this.db
      .prepare(
        `SELECT exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week
         FROM user_exercise_targets
         WHERE user_id = ?`,
      )
      .all(userId) as unknown as Array<Omit<UserTargetRow, 'user_id'>>;
    const { latestAny, latestBeforeWeek } = this.getLatestCompletedTargetsMap(currentWeekMon, userId);
    const targets: Record<string, UserExerciseTarget> = {};
    for (const row of rows) {
      const key = `${userId}:${row.exercise_id}`;
      targets[row.exercise_id] = {
        baseline: row.baseline,
        startedAt: row.started_at,
        currentLevel: Math.max(0, Number(row.current_level ?? 0)),
        earnedIncrement: Math.max(0, Number(row.earned_increment ?? 0)),
        holdProgression: Number(row.hold_progression ?? 0) === 1,
        lastEvaluatedWeek: row.last_evaluated_week || getStartOfWeekKey(row.started_at),
        lastLeveledUpWeek: row.last_leveled_up_week ?? null,
        lastCompletedTarget: latestAny.get(key) ?? null,
        previousWeekCompletedTarget: latestBeforeWeek.get(key) ?? null,
      };
    }
    return targets;
  }

  listPublicUsers(now: Date = this.getNow()): PublicUser[] {
    const rows = this.db
      .prepare(
        `SELECT id, username, display_name, role, color, is_admin, joined_at, hidden_exercise_ids, pinned_badge_id
         FROM users
         ORDER BY created_at ASC`,
      )
      .all() as unknown as Omit<UserRow, 'password_hash'>[];

    const targetMap = this.getAllUserTargetsMap(now);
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
      pinnedBadgeId: row.pinned_badge_id ?? null,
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

  getUserByUsername(username: string, now: Date = this.getNow()): InternalUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(username) as unknown as UserRow | undefined;
    return row ? this.mapInternalUser(row, now) : null;
  }

  getUserById(id: string, now: Date = this.getNow()): InternalUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as UserRow | undefined;
    return row ? this.mapInternalUser(row, now) : null;
  }

  createUser(
    input: {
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
    },
    now: Date = this.getNow(),
  ): PublicUser {
    const nowIso = now.toISOString();
    const settings = this.getSettings(false);
    const joinedAt = input.joinedAt ?? getDateKeyInTimezone(now, settings.clubTimezone);
    const startWeekMon = getStartOfWeekKey(joinedAt);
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
        `INSERT INTO user_exercise_targets
          (user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week)
         VALUES (?, ?, ?, ?, 0, 0, 0, ?, NULL)`,
      );
      const targets: Record<string, UserExerciseTarget> = {};
      for (const ex of activeExercises) {
        const chosen = input.baselines?.[ex.id];
        const baseline =
          typeof chosen === 'number' && Number.isFinite(chosen)
            ? clampInt(chosen, 1, 600)
            : ex.defaultBaseline;
        insertTarget.run(id, ex.id, baseline, joinedAt, startWeekMon);
        targets[ex.id] = {
          baseline,
          startedAt: joinedAt,
          currentLevel: 0,
          earnedIncrement: 0,
          holdProgression: false,
          lastEvaluatedWeek: startWeekMon,
          lastLeveledUpWeek: null,
          lastCompletedTarget: null,
          previousWeekCompletedTarget: null,
        };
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
        pinnedBadgeId: null,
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
    now: Date = this.getNow(),
  ): PublicUser | null {
    this.syncWeeklyProgression(now);
    const existing = this.getUserById(userId, now);
    if (!existing) return null;

    const displayName = (patch.displayName ?? existing.name).trim().slice(0, 32) || existing.name;
    const role = (patch.role ?? existing.role).trim().slice(0, 28) || 'Office';
    const color = patch.color ?? existing.color;
    const passwordHash = patch.passwordHash ?? existing.passwordHash;
    const hiddenExerciseIds =
      patch.hiddenExerciseIds !== undefined
        ? this.sanitizeAndValidateHiddenExercises(patch.hiddenExerciseIds)
        : existing.hiddenExerciseIds;
    const currentWeekMon = this.getCurrentWeekMondayKey(now);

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
          `INSERT INTO user_exercise_targets
            (user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week)
           VALUES (?, ?, ?, ?, 0, 0, 0, ?, NULL)
           ON CONFLICT(user_id, exercise_id) DO UPDATE SET
             baseline = excluded.baseline`,
        );
        for (const [exId, val] of Object.entries(patch.baselines)) {
          if (!validIds.has(exId) || typeof val !== 'number' || !Number.isFinite(val)) continue;
          upsertTarget.run(userId, exId, clampInt(val, 1, 600), existing.joinedAt, currentWeekMon);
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
      targets: this.getUserTargets(userId, now),
      hiddenExerciseIds,
      pinnedBadgeId: existing.pinnedBadgeId ?? null,
    };
  }

  /**
   * Lets a member hold/step back to their last completed numbers, step down one
   * increment, or resume earned Monday progression — either globally across all
   * active workouts or for one specific exercise.
   */
  updateUserProgression(
    userId: string,
    input: {
      action: ProgressionAction;
      exerciseId?: string;
    },
    now: Date = this.getNow(),
  ): PublicUser | null {
    this.syncWeeklyProgression(now);
    const existing = this.getUserById(userId, now);
    if (!existing) return null;

    const settings = this.getSettings(false);
    const todayKey = getDateKeyInTimezone(now, settings.clubTimezone);
    const currentWeekMon = getStartOfWeekKey(todayKey);

    let targetExercises: ExerciseDefinition[];
    if (input.exerciseId) {
      const ex = this.getExerciseById(input.exerciseId);
      if (!ex) {
        throw new Error('EXERCISE_NOT_FOUND');
      }
      targetExercises = [ex];
    } else {
      const activeExercises = this.listExercises(false);
      targetExercises =
        input.action === 'resume'
          ? activeExercises
          : activeExercises.filter((ex) => {
              const t = existing.targets[ex.id];
              return ex.weeklyIncrement > 0 || (t && (t.earnedIncrement > 0 || t.holdProgression));
            });
    }

    const { latestAny, latestBeforeWeek } = this.getLatestCompletedTargetsMap(
      currentWeekMon,
      userId,
    );

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const ensureRow = this.db.prepare(
        `INSERT OR IGNORE INTO user_exercise_targets
          (user_id, exercise_id, baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week)
         VALUES (?, ?, ?, ?, 0, 0, 0, ?, NULL)`,
      );
      const selectRow = this.db.prepare(
        `SELECT baseline, started_at, current_level, earned_increment, hold_progression, last_evaluated_week, last_leveled_up_week
         FROM user_exercise_targets
         WHERE user_id = ? AND exercise_id = ?`,
      );
      const updateRow = this.db.prepare(
        `UPDATE user_exercise_targets
         SET current_level = ?, earned_increment = ?, hold_progression = ?, last_evaluated_week = ?, last_leveled_up_week = ?
         WHERE user_id = ? AND exercise_id = ?`,
      );

      for (const ex of targetExercises) {
        ensureRow.run(userId, ex.id, ex.defaultBaseline, existing.joinedAt, currentWeekMon);
        const row = selectRow.get(userId, ex.id) as unknown as Omit<UserTargetRow, 'user_id' | 'exercise_id'>;

        const baseline = row.baseline;
        const currentLevel = Math.max(0, Number(row.current_level ?? 0));
        const earnedIncrement = Math.max(0, Number(row.earned_increment ?? 0));
        const lastEvaluatedWeek =
          row.last_evaluated_week && row.last_evaluated_week >= currentWeekMon
            ? row.last_evaluated_week
            : currentWeekMon;
        const lastLeveledUpWeek = row.last_leveled_up_week ?? null;
        const key = `${userId}:${ex.id}`;
        const lastCompletedTarget = latestAny.get(key) ?? null;
        const previousWeekCompletedTarget = latestBeforeWeek.get(key) ?? null;

        if (input.action === 'resume') {
          updateRow.run(
            currentLevel,
            earnedIncrement,
            0,
            lastEvaluatedWeek,
            lastLeveledUpWeek,
            userId,
            ex.id,
          );
        } else if (input.action === 'hold_current') {
          updateRow.run(
            currentLevel,
            earnedIncrement,
            1,
            lastEvaluatedWeek,
            lastLeveledUpWeek,
            userId,
            ex.id,
          );
        } else if (input.action === 'hold_last') {
          const resolved = resolveHoldLastState({
            baseline,
            earnedIncrement,
            currentLevel,
            weeklyIncrement: ex.weeklyIncrement,
            lastLeveledUpWeek,
            currentWeekMon,
            previousWeekCompletedTarget,
            lastCompletedTarget,
          });
          updateRow.run(
            resolved.currentLevel,
            resolved.earnedIncrement,
            1,
            lastEvaluatedWeek,
            resolved.lastLeveledUpWeek,
            userId,
            ex.id,
          );
        } else {
          // step_back: drop 1 weekly increment (floored at baseline) and hold
          const step = ex.weeklyIncrement > 0 ? ex.weeklyIncrement : 1;
          const nextEarned = Math.max(0, earnedIncrement - step);
          const nextLevel =
            ex.weeklyIncrement > 0
              ? Math.max(0, Math.round(nextEarned / ex.weeklyIncrement))
              : Math.max(0, currentLevel - 1);
          const nextLeveledUpWeek =
            lastLeveledUpWeek === currentWeekMon ? null : lastLeveledUpWeek;
          updateRow.run(
            nextLevel,
            nextEarned,
            1,
            lastEvaluatedWeek,
            nextLeveledUpWeek,
            userId,
            ex.id,
          );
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
      name: existing.name,
      role: existing.role,
      color: existing.color,
      isAdmin: existing.isAdmin,
      joinedAt: existing.joinedAt,
      targets: this.getUserTargets(userId, now),
      hiddenExerciseIds: existing.hiddenExerciseIds,
      pinnedBadgeId: existing.pinnedBadgeId ?? null,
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
        `SELECT u.id, u.username, u.display_name, u.role, u.color, u.is_admin, u.joined_at, u.hidden_exercise_ids, u.pinned_badge_id, s.expires_at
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
        targets: this.getUserTargets(row.id, now),
        hiddenExerciseIds: parseHiddenExerciseIds(row.hidden_exercise_ids),
        pinnedBadgeId: row.pinned_badge_id ?? null,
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
    now: Date = this.getNow(),
  ): DayLog {
    this.syncWeeklyProgression(now);
    const exercises = this.listExercises(true);
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const freshTargets = this.getUserTargets(user.id, now);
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
            : computeTargetForDate(ex, freshTargets[exId] ?? user.targets[exId], user.joinedAt, dateKey);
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
   * Snapshots each exercise's earned weekly target at log time so historical
   * volume stays accurate even if baselines or progression rules change later.
   */
  replaceUserDayLog(
    user: PublicUser,
    dateKey: string,
    payload: Record<SessionPeriod, Record<string, boolean>>,
    now: Date = this.getNow(),
  ): DayLog {
    this.syncWeeklyProgressionForDateKey(dateKey);
    const exercises = this.listExercises(true);
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const freshTargets = this.getUserTargets(user.id, now);
    const existing = this.getUserDayLog(user.id, dateKey);
    const nowIso = now.toISOString();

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
              : computeTargetForDate(ex, freshTargets[exId] ?? user.targets[exId], user.joinedAt, dateKey);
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

  listUsersWithPushSubscriptions(now: Date = this.getNow()): PublicUser[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT u.id, u.username, u.display_name, u.role, u.color, u.is_admin, u.joined_at, u.hidden_exercise_ids, u.pinned_badge_id
         FROM users u
         JOIN push_subscriptions ps ON ps.user_id = u.id`,
      )
      .all() as unknown as Array<Omit<UserRow, 'password_hash'>>;

    const targetMap = this.getAllUserTargetsMap(now);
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
      pinnedBadgeId: row.pinned_badge_id ?? null,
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

  // --- Collectible 3D Badges & Physical 3D-Print Tracking (IDEA-008) ---

  listBadgeDefinitions(includeInactive = true): BadgeDefinitionRecord[] {
    const query = includeInactive
      ? 'SELECT * FROM badge_definitions ORDER BY sort_order ASC, created_at ASC'
      : 'SELECT * FROM badge_definitions WHERE active = 1 ORDER BY sort_order ASC, created_at ASC';
    const rows = this.db.prepare(query).all() as unknown as BadgeDefinitionRow[];
    return rows.map(mapBadgeDefinitionRow);
  }

  getBadgeDefinitionById(id: string): BadgeDefinitionRecord | null {
    const row = this.db
      .prepare('SELECT * FROM badge_definitions WHERE id = ?')
      .get(id) as unknown as BadgeDefinitionRow | undefined;
    return row ? mapBadgeDefinitionRow(row) : null;
  }

  listAllUserBadges(): UserBadgeRecord[] {
    const rows = this.db
      .prepare(
        `SELECT user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at
         FROM user_badges
         ORDER BY unlocked_at DESC, edition_number ASC`,
      )
      .all() as unknown as UserBadgeRow[];
    return rows.map(mapUserBadgeRow);
  }

  listUserBadges(userId: string): UserBadgeRecord[] {
    const rows = this.db
      .prepare(
        `SELECT user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at
         FROM user_badges
         WHERE user_id = ?
         ORDER BY unlocked_at DESC, edition_number ASC`,
      )
      .all(userId) as unknown as UserBadgeRow[];
    return rows.map(mapUserBadgeRow);
  }

  createBadgeDefinition(
    input: {
      name: string;
      description: string;
      category?: BadgeCategory;
      tier?: BadgeTier;
      shape?: BadgeShape;
      material?: BadgeMaterial;
      icon?: BadgeIconKind;
      rule: BadgeRule;
      isPhysical?: boolean;
      backfillExisting?: boolean;
    },
    now: Date = this.getNow(),
  ): { badge: BadgeDefinitionRecord; newlyAwardedCount: number } {
    const cleanName = input.name.trim().slice(0, 36);
    if (!cleanName) throw new Error('BADGE_NAME_REQUIRED');
    const cleanDesc = input.description.trim().slice(0, 160) || cleanName;
    const validatedRule = validateBadgeRule(input.rule);
    if (!validatedRule.ok) {
      throw new Error(`INVALID_BADGE_RULE:${validatedRule.error}`);
    }

    const baseSlug =
      `custom_${cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'badge'}`;
    let id = baseSlug;
    let suffix = 2;
    while (this.getBadgeDefinitionById(id)) {
      id = `${baseSlug}_${suffix++}`;
    }

    const maxOrderRow = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM badge_definitions')
      .get() as unknown as { max_order: number };
    const sortOrder = Number(maxOrderRow.max_order) + 10;

    const category: BadgeCategory = isBadgeCategory(input.category)
      ? input.category
      : validatedRule.rule.type === 'manual'
        ? 'special'
        : 'volume';
    const isPhysical = Boolean(input.isPhysical);
    const tier: BadgeTier = isBadgeTier(input.tier)
      ? input.tier
      : isPhysical
        ? 'physical'
        : 'silver';
    const shape: BadgeShape = isBadgeShape(input.shape)
      ? input.shape
      : validatedRule.rule.type === 'manual'
        ? 'shield'
        : 'coin';
    const material: BadgeMaterial = isBadgeMaterial(input.material)
      ? input.material
      : isPhysical
        ? 'pla_obsidian'
        : 'gold';
    const icon: BadgeIconKind = isBadgeIconKind(input.icon) ? input.icon : 'trophy';
    const nowIso = now.toISOString();

    this.db
      .prepare(
        `INSERT INTO badge_definitions
          (id, source, name, description, category, tier, shape, material, icon, rule_json, is_physical, sort_order, active, created_at)
         VALUES (?, 'custom', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        id,
        cleanName,
        cleanDesc,
        category,
        tier,
        shape,
        material,
        icon,
        JSON.stringify(validatedRule.rule),
        isPhysical ? 1 : 0,
        sortOrder,
        nowIso,
      );

    const badge = this.getBadgeDefinitionById(id)!;
    let newlyAwardedCount = 0;
    if (input.backfillExisting && badge.rule.type !== 'manual') {
      newlyAwardedCount = this.backfillBadgeForAllUsers(badge, now);
    }

    return { badge, newlyAwardedCount };
  }

  updateBadgeDefinition(
    id: string,
    patch: {
      name?: string;
      description?: string;
      category?: BadgeCategory;
      tier?: BadgeTier;
      shape?: BadgeShape;
      material?: BadgeMaterial;
      icon?: BadgeIconKind;
      rule?: BadgeRule;
      isPhysical?: boolean;
      active?: boolean;
    },
  ): BadgeDefinitionRecord | null {
    const existing = this.getBadgeDefinitionById(id);
    if (!existing) return null;

    const name =
      patch.name !== undefined ? patch.name.trim().slice(0, 36) || existing.name : existing.name;
    const description =
      patch.description !== undefined
        ? patch.description.trim().slice(0, 160) || existing.description
        : existing.description;
    const category = isBadgeCategory(patch.category) ? patch.category : existing.category;
    const tier = isBadgeTier(patch.tier) ? patch.tier : existing.tier;
    const shape = isBadgeShape(patch.shape) ? patch.shape : existing.shape;
    const material = isBadgeMaterial(patch.material) ? patch.material : existing.material;
    const icon = isBadgeIconKind(patch.icon) ? patch.icon : existing.icon;
    const isPhysical = patch.isPhysical !== undefined ? Boolean(patch.isPhysical) : existing.isPhysical;
    const active = patch.active !== undefined ? Boolean(patch.active) : existing.active;

    let rule = existing.rule;
    if (patch.rule !== undefined) {
      const validated = validateBadgeRule(patch.rule);
      if (!validated.ok) throw new Error(`INVALID_BADGE_RULE:${validated.error}`);
      rule = validated.rule;
    }

    this.db
      .prepare(
        `UPDATE badge_definitions
         SET name = ?, description = ?, category = ?, tier = ?, shape = ?, material = ?, icon = ?, rule_json = ?, is_physical = ?, active = ?
         WHERE id = ?`,
      )
      .run(
        name,
        description,
        category,
        tier,
        shape,
        material,
        icon,
        JSON.stringify(rule),
        isPhysical ? 1 : 0,
        active ? 1 : 0,
        id,
      );

    return this.getBadgeDefinitionById(id);
  }

  private insertUserBadgeUnlocked(
    input: {
      userId: string;
      badgeId: string;
      isPhysical: boolean;
      unlockedAt: string;
      grantedBy?: string | null;
      dedication?: string;
      physicalStatus?: PhysicalBadgeStatus;
    },
  ): UserBadgeRecord | null {
    const existing = this.db
      .prepare('SELECT 1 AS found FROM user_badges WHERE user_id = ? AND badge_id = ?')
      .get(input.userId, input.badgeId);
    if (existing) return null;

    const nextEditionRow = this.db
      .prepare('SELECT COALESCE(MAX(edition_number), 0) + 1 AS next_ed FROM user_badges WHERE badge_id = ?')
      .get(input.badgeId) as unknown as { next_ed: number };
    const editionNumber = Math.max(1, Number(nextEditionRow.next_ed));
    const physicalStatus: PhysicalBadgeStatus = input.physicalStatus
      ? input.physicalStatus
      : input.isPhysical
        ? 'queued'
        : 'none';
    const physicalUpdatedAt = physicalStatus !== 'none' ? input.unlockedAt : null;
    const dedication = (input.dedication ?? '').trim().slice(0, 90);

    this.db
      .prepare(
        `INSERT OR IGNORE INTO user_badges
          (user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.userId,
        input.badgeId,
        editionNumber,
        input.unlockedAt,
        input.grantedBy ?? null,
        dedication,
        physicalStatus,
        physicalUpdatedAt,
      );

    const row = this.db
      .prepare(
        `SELECT user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at
         FROM user_badges
         WHERE user_id = ? AND badge_id = ?`,
      )
      .get(input.userId, input.badgeId) as unknown as UserBadgeRow | undefined;
    return row ? mapUserBadgeRow(row) : null;
  }

  /**
   * Evaluates all active automatic badges for one member and permanently records
   * any newly unlocked achievements (never revoking previously earned badges).
   */
  evaluateAndAwardUserBadges(userId: string, now: Date = this.getNow()): UserBadgeRecord[] {
    const user = this.getUserById(userId, now);
    if (!user) return [];

    const settings = this.getSettings(false);
    const todayKey = getDateKeyInTimezone(now, settings.clubTimezone);
    const exercises = this.listExercises(true);
    const definitions = this.listBadgeDefinitions(false).filter((b) => b.rule.type !== 'manual');
    const existingIds = new Set(this.listUserBadges(userId).map((ub) => ub.badgeId));
    const pendingDefs = definitions.filter((b) => !existingIds.has(b.id));
    if (pendingDefs.length === 0) return [];

    const allLogs = this.getAllLogs();
    const userLogs = allLogs[userId] ?? {};
    const nowIso = now.toISOString();
    const unlocked: UserBadgeRecord[] = [];

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const def of pendingDefs) {
        const evalRes = evaluateUserBadgeRule(
          def.rule,
          user,
          userLogs,
          exercises,
          settings,
          todayKey,
        );
        if (!evalRes.qualified) continue;
        const inserted = this.insertUserBadgeUnlocked({
          userId,
          badgeId: def.id,
          isPhysical: def.isPhysical,
          unlockedAt: nowIso,
        });
        if (inserted) unlocked.push(inserted);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return unlocked;
  }

  private backfillBadgeForAllUsers(badge: BadgeDefinitionRecord, now: Date): number {
    if (badge.rule.type === 'manual') return 0;
    const settings = this.getSettings(false);
    const todayKey = getDateKeyInTimezone(now, settings.clubTimezone);
    const exercises = this.listExercises(true);
    const users = this.listPublicUsers(now);
    const allLogs = this.getAllLogs();

    const qualifiers: Array<{ userId: string; dateKey: string; joinedAt: string }> = [];
    for (const user of users) {
      const res = evaluateUserBadgeRule(
        badge.rule,
        user,
        allLogs[user.id] ?? {},
        exercises,
        settings,
        todayKey,
      );
      if (res.qualified) {
        qualifiers.push({
          userId: user.id,
          dateKey: res.achievedDateKey ?? todayKey,
          joinedAt: user.joinedAt,
        });
      }
    }
    if (qualifiers.length === 0) return 0;

    // Sort chronologically so whoever earned it earliest receives Edition #01
    qualifiers.sort(
      (a, b) => a.dateKey.localeCompare(b.dateKey) || a.joinedAt.localeCompare(b.joinedAt),
    );

    let count = 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of qualifiers) {
        const unlockedIso = `${q.dateKey}T12:00:00.000Z`;
        const inserted = this.insertUserBadgeUnlocked({
          userId: q.userId,
          badgeId: badge.id,
          isPhysical: badge.isPhysical,
          unlockedAt: unlockedIso,
        });
        if (inserted) count += 1;
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return count;
  }

  backfillAllBadges(now: Date = this.getNow()): number {
    const definitions = this.listBadgeDefinitions(false).filter((b) => b.rule.type !== 'manual');
    let total = 0;
    for (const def of definitions) {
      total += this.backfillBadgeForAllUsers(def, now);
    }
    return total;
  }

  grantManualBadge(
    input: {
      badgeId: string;
      userId: string;
      grantedBy: string;
      dedication?: string;
      physicalStatus?: PhysicalBadgeStatus;
    },
    now: Date = this.getNow(),
  ): UserBadgeRecord {
    const badge = this.getBadgeDefinitionById(input.badgeId);
    if (!badge) throw new Error('BADGE_NOT_FOUND');
    const targetUser = this.getUserById(input.userId, now);
    if (!targetUser) throw new Error('USER_NOT_FOUND');

    const nowIso = now.toISOString();
    const desiredStatus: PhysicalBadgeStatus = isPhysicalBadgeStatus(input.physicalStatus)
      ? input.physicalStatus
      : badge.isPhysical
        ? 'queued'
        : 'none';

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db
        .prepare(
          `SELECT user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at
           FROM user_badges
           WHERE user_id = ? AND badge_id = ?`,
        )
        .get(input.userId, input.badgeId) as unknown as UserBadgeRow | undefined;

      if (existing) {
        const cleanDedication =
          input.dedication !== undefined ? input.dedication.trim().slice(0, 90) : existing.dedication;
        this.db
          .prepare(
            `UPDATE user_badges
             SET dedication = ?, physical_status = ?, physical_updated_at = ?
             WHERE user_id = ? AND badge_id = ?`,
          )
          .run(cleanDedication, desiredStatus, nowIso, input.userId, input.badgeId);
        this.db.exec('COMMIT');
        const updated = this.db
          .prepare(
            `SELECT user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at
             FROM user_badges
             WHERE user_id = ? AND badge_id = ?`,
          )
          .get(input.userId, input.badgeId) as unknown as UserBadgeRow;
        return mapUserBadgeRow(updated);
      }

      const inserted = this.insertUserBadgeUnlocked({
        userId: input.userId,
        badgeId: input.badgeId,
        isPhysical: badge.isPhysical,
        unlockedAt: nowIso,
        grantedBy: input.grantedBy,
        dedication: input.dedication,
        physicalStatus: desiredStatus,
      });
      this.db.exec('COMMIT');
      if (!inserted) throw new Error('BADGE_GRANT_FAILED');
      return inserted;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateUserBadgePhysicalStatus(
    userId: string,
    badgeId: string,
    status: PhysicalBadgeStatus,
    dedication?: string,
    now: Date = this.getNow(),
  ): UserBadgeRecord | null {
    if (!isPhysicalBadgeStatus(status)) throw new Error('INVALID_PHYSICAL_STATUS');
    const existing = this.db
      .prepare(
        `SELECT user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at
         FROM user_badges
         WHERE user_id = ? AND badge_id = ?`,
      )
      .get(userId, badgeId) as unknown as UserBadgeRow | undefined;
    if (!existing) return null;

    const nextDedication =
      dedication !== undefined ? dedication.trim().slice(0, 90) : existing.dedication;
    const nowIso = now.toISOString();
    this.db
      .prepare(
        `UPDATE user_badges
         SET physical_status = ?, dedication = ?, physical_updated_at = ?
         WHERE user_id = ? AND badge_id = ?`,
      )
      .run(status, nextDedication, nowIso, userId, badgeId);

    const row = this.db
      .prepare(
        `SELECT user_id, badge_id, edition_number, unlocked_at, granted_by, dedication, physical_status, physical_updated_at
         FROM user_badges
         WHERE user_id = ? AND badge_id = ?`,
      )
      .get(userId, badgeId) as unknown as UserBadgeRow;
    return mapUserBadgeRow(row);
  }

  setPinnedBadge(userId: string, badgeId: string | null): PublicUser | null {
    const existing = this.getUserById(userId);
    if (!existing) return null;

    if (badgeId !== null) {
      const owned = this.db
        .prepare('SELECT 1 AS found FROM user_badges WHERE user_id = ? AND badge_id = ?')
        .get(userId, badgeId);
      if (!owned) throw new Error('BADGE_NOT_OWNED');
    }

    this.db
      .prepare('UPDATE users SET pinned_badge_id = ? WHERE id = ?')
      .run(badgeId, userId);

    return {
      ...existing,
      pinnedBadgeId: badgeId,
    };
  }

  private mapInternalUser(row: UserRow, now: Date = this.getNow()): InternalUser {
    return {
      id: row.id,
      username: row.username,
      name: row.display_name,
      role: row.role,
      color: row.color,
      passwordHash: row.password_hash,
      isAdmin: row.is_admin === 1,
      joinedAt: row.joined_at,
      targets: this.getUserTargets(row.id, now),
      hiddenExerciseIds: parseHiddenExerciseIds(row.hidden_exercise_ids),
      pinnedBadgeId: row.pinned_badge_id ?? null,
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

function mapBadgeDefinitionRow(row: BadgeDefinitionRow): BadgeDefinitionRecord {
  let parsedRule: BadgeRule = { type: 'manual' };
  try {
    const raw: unknown = JSON.parse(row.rule_json);
    const validated = validateBadgeRule(raw);
    if (validated.ok) parsedRule = validated.rule;
  } catch {
    parsedRule = { type: 'manual' };
  }

  return {
    id: row.id,
    source: row.source === 'custom' ? 'custom' : 'builtin',
    name: row.name,
    description: row.description,
    category: isBadgeCategory(row.category) ? row.category : 'special',
    tier: isBadgeTier(row.tier) ? row.tier : 'bronze',
    shape: isBadgeShape(row.shape) ? row.shape : 'coin',
    material: isBadgeMaterial(row.material) ? row.material : 'bronze',
    icon: isBadgeIconKind(row.icon) ? row.icon : 'trophy',
    rule: parsedRule,
    isPhysical: row.is_physical === 1,
    sortOrder: row.sort_order,
    active: row.active === 1,
    createdAt: row.created_at,
  };
}

function mapUserBadgeRow(row: UserBadgeRow): UserBadgeRecord {
  return {
    userId: row.user_id,
    badgeId: row.badge_id,
    editionNumber: Math.max(1, Number(row.edition_number ?? 1)),
    unlockedAt: row.unlocked_at,
    grantedBy: row.granted_by ?? null,
    dedication: row.dedication ?? '',
    physicalStatus: isPhysicalBadgeStatus(row.physical_status) ? row.physical_status : 'none',
    physicalUpdatedAt: row.physical_updated_at ?? null,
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
