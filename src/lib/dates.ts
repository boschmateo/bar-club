/**
 * Local-timezone-safe date helpers (YYYY-MM-DD keys, Monday-first calendars).
 * Avoids Date.toISOString().slice(0, 10) UTC shift bugs.
 */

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

/** Users can log or modify today and up to 1 day back (yesterday). */
export const MAX_BACKFILL_DAYS = 1;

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
