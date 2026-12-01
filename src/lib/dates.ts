/**
 * Local-timezone-safe date helpers (YYYY-MM-DD keys, Monday-first calendars)
 * and live BeReal-style daily time-block evaluators.
 * Avoids Date.toISOString().slice(0, 10) UTC shift bugs.
 */

import type { SessionPeriod, SessionWindow, SessionWindows, SlotWindowStatus } from '../types';
import { SESSION_PERIODS } from '../types';

export const DEFAULT_CLUB_TIMEZONE = 'Europe/Madrid';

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

/** Final 30 minutes of a live block switch countdown to urgent accent with seconds. */
export const URGENT_WINDOW_MS = 30 * 60_000;

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayKey(now: Date = new Date()): string {
  return formatDateKey(now);
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDays(dateKey: string, delta: number): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + delta);
  return formatDateKey(date);
}

/**
 * Live BeReal mode: only today (0 backfill days) can be logged, and only
 * during the currently active time block.
 */
export const MAX_BACKFILL_DAYS = 0;

export function getMinEditableDateKey(
  todayKey: string,
  maxBackfillDays = MAX_BACKFILL_DAYS,
): string {
  return addDays(todayKey, -Math.max(0, Math.floor(maxBackfillDays)));
}

export function isEditableDate(dateKey: string, todayKey: string): boolean {
  return dateKey >= getMinEditableDateKey(todayKey) && dateKey <= todayKey;
}

export function isLockedPastDate(dateKey: string, todayKey: string): boolean {
  return dateKey < getMinEditableDateKey(todayKey);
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

export function resolveSessionWindows(
  windows?: Partial<SessionWindows> | null,
): SessionWindows {
  if (!windows) return DEFAULT_SESSION_WINDOWS;
  const candidate: SessionWindows = {
    am: windows.am ?? DEFAULT_SESSION_WINDOWS.am,
    pm: windows.pm ?? DEFAULT_SESSION_WINDOWS.pm,
    night: windows.night ?? DEFAULT_SESSION_WINDOWS.night,
  };
  const checked = validateSessionWindows(candidate);
  return checked.ok ? checked.windows : DEFAULT_SESSION_WINDOWS;
}

export interface ClockParts {
  dateKey: string;
  timezone: string;
  hours: number;
  minutes: number;
  seconds: number;
  ms: number;
  minutesSinceMidnight: number;
  msSinceMidnight: number;
}

export function getClockPartsInTimezone(
  now: Date = new Date(),
  timeZone?: string,
): ClockParts {
  const safeTz =
    typeof timeZone === 'string' && isValidTimezone(timeZone)
      ? timeZone.trim()
      : DEFAULT_CLUB_TIMEZONE;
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
  const ms = now.getMilliseconds();
  const minutesSinceMidnight = hours * 60 + minutes;
  const msSinceMidnight = (minutesSinceMidnight * 60 + seconds) * 1000 + ms;

  return {
    dateKey: `${year}-${month}-${day}`,
    timezone: safeTz,
    hours,
    minutes,
    seconds,
    ms,
    minutesSinceMidnight,
    msSinceMidnight,
  };
}

export function getTodayKeyInTimezone(
  now: Date = new Date(),
  timeZone?: string,
): string {
  return getClockPartsInTimezone(now, timeZone).dateKey;
}

export interface SlotWindowState {
  slot: SessionPeriod;
  start: string;
  end: string;
  startMinutes: number;
  endMinutes: number;
  status: SlotWindowStatus;
  /** For 'open': ms until block closes. For 'upcoming': ms until block opens. For 'closed': 0. */
  remainingMs: number;
  /** True when status === 'open' and <= 30 minutes remain. */
  isUrgent: boolean;
}

export interface NextOpeningInfo {
  slot: SessionPeriod;
  start: string;
  tomorrow: boolean;
  msUntilOpen: number;
}

export interface DayWindowSchedule {
  todayKey: string;
  timezone: string;
  minutesSinceMidnight: number;
  msSinceMidnight: number;
  slots: Record<SessionPeriod, SlotWindowState>;
  activeSlot: SessionPeriod | null;
  nextSlot: SessionPeriod | null;
  nextOpening: NextOpeningInfo;
}

const DAY_MS = 86_400_000;

export function evaluateDayWindows(
  now: Date = new Date(),
  windows?: Partial<SessionWindows> | null,
  timeZone?: string,
): DayWindowSchedule {
  const clock = getClockPartsInTimezone(now, timeZone);
  const resolved = resolveSessionWindows(windows);
  const slots = {} as Record<SessionPeriod, SlotWindowState>;
  let activeSlot: SessionPeriod | null = null;
  let nextSlot: SessionPeriod | null = null;

  for (const slot of SESSION_PERIODS) {
    const win = resolved[slot];
    const startMinutes = parseTimeToMinutes(win.start, false) ?? 0;
    const endMinutes = parseTimeToMinutes(win.end, true) ?? 1440;
    const startMs = startMinutes * 60_000;
    const endMs = endMinutes * 60_000;

    let status: SlotWindowStatus;
    let remainingMs = 0;
    let isUrgent = false;

    if (clock.msSinceMidnight < startMs) {
      status = 'upcoming';
      remainingMs = startMs - clock.msSinceMidnight;
      if (nextSlot === null) nextSlot = slot;
    } else if (clock.msSinceMidnight >= endMs) {
      status = 'closed';
    } else {
      status = 'open';
      activeSlot = slot;
      remainingMs = endMs - clock.msSinceMidnight;
      isUrgent = remainingMs <= URGENT_WINDOW_MS;
    }

    slots[slot] = {
      slot,
      start: win.start,
      end: win.end,
      startMinutes,
      endMinutes,
      status,
      remainingMs,
      isUrgent,
    };
  }

  const nextOpening: NextOpeningInfo = nextSlot
    ? {
        slot: nextSlot,
        start: slots[nextSlot].start,
        tomorrow: false,
        msUntilOpen: slots[nextSlot].remainingMs,
      }
    : {
        slot: 'am',
        start: slots.am.start,
        tomorrow: true,
        msUntilOpen: Math.max(0, DAY_MS - clock.msSinceMidnight) + slots.am.startMinutes * 60_000,
      };

  return {
    todayKey: clock.dateKey,
    timezone: clock.timezone,
    minutesSinceMidnight: clock.minutesSinceMidnight,
    msSinceMidnight: clock.msSinceMidnight,
    slots,
    activeSlot,
    nextSlot,
    nextOpening,
  };
}

export function getSlotStateForDate(
  dateKey: string,
  slot: SessionPeriod,
  schedule: DayWindowSchedule,
): SlotWindowState {
  const base = schedule.slots[slot];
  if (dateKey < schedule.todayKey) {
    return { ...base, status: 'closed', remainingMs: 0, isUrgent: false };
  }
  if (dateKey > schedule.todayKey) {
    return { ...base, status: 'upcoming', remainingMs: 0, isUrgent: false };
  }
  return base;
}

export function isSlotEditableNow(
  dateKey: string,
  slot: SessionPeriod,
  schedule: DayWindowSchedule,
): boolean {
  return dateKey === schedule.todayKey && schedule.slots[slot].status === 'open';
}

export function formatSlotLockReason(
  dateKey: string,
  slot: SessionPeriod,
  schedule: DayWindowSchedule,
): string {
  if (dateKey > schedule.todayKey) {
    return 'Cannot log future dates.';
  }
  if (dateKey < schedule.todayKey) {
    return "You can only log workouts during today's active time block.";
  }
  const info = schedule.slots[slot];
  const label = SLOT_DISPLAY_NAMES[slot];
  if (info.status === 'closed') {
    return `${label} closed at ${info.end} and can no longer be changed.`;
  }
  if (info.status === 'upcoming') {
    return `${label} opens at ${info.start}.`;
  }
  return `${label} is open until ${info.end}.`;
}

export function formatWindowRange(win: SessionWindow): string {
  return `${win.start}–${win.end}`;
}

export function getReminderTimeRelation(
  hhmm: string,
  win: SessionWindow,
): 'before' | 'inside' | 'after' | 'invalid' {
  const timeMin = parseTimeToMinutes(hhmm, false);
  const startMin = parseTimeToMinutes(win.start, false);
  const endMin = parseTimeToMinutes(win.end, true);
  if (timeMin === null || startMin === null || endMin === null) return 'invalid';
  if (timeMin < startMin) return 'before';
  if (timeMin >= endMin) return 'after';
  return 'inside';
}

export function isTimeInsideWindow(hhmm: string, win: SessionWindow): boolean {
  return getReminderTimeRelation(hhmm, win) === 'inside';
}

export function formatCountdown(
  ms: number,
  options: { showSecondsUnderMs?: number } = {},
): string {
  if (ms <= 0) return '0s';
  const threshold = options.showSecondsUnderMs ?? URGENT_WINDOW_MS;
  if (ms <= threshold) {
    const totalSec = Math.max(1, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins > 0) {
      return `${mins}m ${String(secs).padStart(2, '0')}s`;
    }
    return `${secs}s`;
  }
  const totalMin = Math.ceil(ms / 60_000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${mins}m`;
}

export function isWeekendKey(dateKey: string): boolean {
  const day = parseDateKey(dateKey).getDay();
  return day === 0 || day === 6;
}

export function getWeekdayIndexMondayFirst(dateKey: string): number {
  const day = parseDateKey(dateKey).getDay();
  return day === 0 ? 6 : day - 1;
}

export function getStartOfWeekKey(dateKey: string): string {
  const offset = getWeekdayIndexMondayFirst(dateKey);
  return addDays(dateKey, -offset);
}

export function getStartOfMonthKey(year: number, monthIndex: number): string {
  return formatDateKey(new Date(year, monthIndex, 1, 12, 0, 0, 0));
}

export function getDaysInMonth(year: number, monthIndex: number): string[] {
  const days: string[] = [];
  const total = new Date(year, monthIndex + 1, 0).getDate();
  for (let d = 1; d <= total; d++) {
    days.push(formatDateKey(new Date(year, monthIndex, d, 12, 0, 0, 0)));
  }
  return days;
}

export interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
}

/**
 * Generates a Monday-first 35- or 42-cell grid for a month view.
 */
export function getMonthCalendarGrid(year: number, monthIndex: number): CalendarCell[] {
  const firstKey = getStartOfMonthKey(year, monthIndex);
  const leading = getWeekdayIndexMondayFirst(firstKey);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = leading + daysInMonth <= 35 ? 35 : 42;
  const startKey = addDays(firstKey, -leading);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dateKey = addDays(startKey, i);
    const parsed = parseDateKey(dateKey);
    cells.push({
      dateKey,
      dayNumber: parsed.getDate(),
      inCurrentMonth: parsed.getMonth() === monthIndex && parsed.getFullYear() === year,
      isWeekend: isWeekendKey(dateKey),
    });
  }
  return cells;
}

export function getDateRangeKeys(startKey: string, endKey: string): string[] {
  if (startKey > endKey) return [];
  const keys: string[] = [];
  let cursor = startKey;
  while (cursor <= endKey) {
    keys.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return keys;
}

export function getRecentWorkdays(todayKey: string, count: number, includeWeekends: boolean): string[] {
  const result: string[] = [];
  let cursor = todayKey;
  while (result.length < count) {
    if (includeWeekends || !isWeekendKey(cursor)) {
      result.unshift(cursor);
    }
    cursor = addDays(cursor, -1);
  }
  return result;
}

export function formatLongDate(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatShortDate(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatMonthHeading(year: number, monthIndex: number): string {
  const date = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatWeekdayShort(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date);
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return '0m';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remSeconds = seconds % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return remSeconds > 0 ? `${minutes}m ${remSeconds}s` : `${minutes}m`;
  }
  return `${remSeconds}s`;
}
