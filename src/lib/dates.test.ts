import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SESSION_WINDOWS,
  MAX_BACKFILL_DAYS,
  addDays,
  evaluateDayWindows,
  formatCountdown,
  formatSlotLockReason,
  getMinEditableDateKey,
  getReminderTimeRelation,
  getSlotStateForDate,
  isEditableDate,
  isLockedPastDate,
  isSlotEditableNow,
  isTimeInsideWindow,
  parseTimeToMinutes,
  validateSessionWindows,
} from './dates';

describe('live BeReal date & time-block helpers (IDEA-010)', () => {
  it('allows editing today only (0 backfill days), locking yesterday, older dates, and future dates', () => {
    const today = '2026-12-01';
    const yesterday = '2026-11-30';
    const twoDaysAgo = '2026-11-29';
    const monthAgo = '2026-11-01';
    const tomorrow = '2026-12-02';

    expect(MAX_BACKFILL_DAYS).toBe(0);
    expect(getMinEditableDateKey(today)).toBe(today);

    expect(isEditableDate(today, today)).toBe(true);
    expect(isEditableDate(yesterday, today)).toBe(false);
    expect(isEditableDate(twoDaysAgo, today)).toBe(false);
    expect(isEditableDate(monthAgo, today)).toBe(false);
    expect(isEditableDate(tomorrow, today)).toBe(false);

    expect(isLockedPastDate(today, today)).toBe(false);
    expect(isLockedPastDate(yesterday, today)).toBe(true);
    expect(isLockedPastDate(twoDaysAgo, today)).toBe(true);
    expect(isLockedPastDate(monthAgo, today)).toBe(true);
    expect(isLockedPastDate(tomorrow, today)).toBe(false);
  });

  it('handles year and leap-year boundaries cleanly with zero backfill', () => {
    expect(isEditableDate('2027-01-01', '2027-01-01')).toBe(true);
    expect(isEditableDate('2026-12-31', '2027-01-01')).toBe(false);
    expect(isLockedPastDate('2026-12-31', '2027-01-01')).toBe(true);

    expect(isEditableDate('2028-03-01', '2028-03-01')).toBe(true);
    expect(isEditableDate('2028-02-29', '2028-03-01')).toBe(false);
    expect(isLockedPastDate('2028-02-29', '2028-03-01')).toBe(true);
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('parses HH:MM times and handles 24:00 end-of-day safely', () => {
    expect(parseTimeToMinutes('00:00', false)).toBe(0);
    expect(parseTimeToMinutes('06:30', false)).toBe(390);
    expect(parseTimeToMinutes('23:59', false)).toBe(1439);
    expect(parseTimeToMinutes('24:00', false)).toBeNull();
    expect(parseTimeToMinutes('24:00', true)).toBe(1440);
    expect(parseTimeToMinutes('24:01', true)).toBeNull();
    expect(parseTimeToMinutes('6:00', false)).toBeNull();
    expect(parseTimeToMinutes('12:60', false)).toBeNull();
  });

  it('validates ordered, non-overlapping time blocks and allows optional gaps', () => {
    expect(validateSessionWindows(DEFAULT_SESSION_WINDOWS)).toEqual({
      ok: true,
      windows: DEFAULT_SESSION_WINDOWS,
    });

    const withGaps = {
      am: { start: '08:00', end: '12:00' },
      pm: { start: '13:00', end: '18:00' },
      night: { start: '19:30', end: '23:30' },
    };
    expect(validateSessionWindows(withGaps)).toEqual({ ok: true, windows: withGaps });

    // Start >= end
    const inverted = validateSessionWindows({
      am: { start: '13:00', end: '13:00' },
      pm: { start: '13:00', end: '19:00' },
      night: { start: '19:00', end: '24:00' },
    });
    expect(inverted.ok).toBe(false);

    // Overlap AM -> PM
    const overlapAmPm = validateSessionWindows({
      am: { start: '06:00', end: '13:30' },
      pm: { start: '13:00', end: '19:00' },
      night: { start: '19:00', end: '24:00' },
    });
    expect(overlapAmPm.ok).toBe(false);

    // Overlap PM -> Night
    const overlapPmNight = validateSessionWindows({
      am: { start: '06:00', end: '13:00' },
      pm: { start: '13:00', end: '19:15' },
      night: { start: '19:00', end: '24:00' },
    });
    expect(overlapPmNight.ok).toBe(false);

    // Invalid format
    const badFormat = validateSessionWindows({
      am: { start: '06:00', end: '13:00' },
      pm: { start: '13:00', end: '19:00' },
      night: { start: '19:00', end: '25:00' },
    });
    expect(badFormat.ok).toBe(false);
  });

  it('evaluates live, closed, upcoming, urgent, gap, and midnight 24:00 transitions in club timezone', () => {
    // Europe/Madrid in December is UTC+1
    // 05:30 Madrid (04:30 UTC) -> before AM opens
    const beforeAm = evaluateDayWindows(
      new Date('2026-12-01T04:30:00Z'),
      DEFAULT_SESSION_WINDOWS,
      'Europe/Madrid',
    );
    expect(beforeAm.todayKey).toBe('2026-12-01');
    expect(beforeAm.activeSlot).toBeNull();
    expect(beforeAm.nextSlot).toBe('am');
    expect(beforeAm.slots.am.status).toBe('upcoming');
    expect(beforeAm.slots.pm.status).toBe('upcoming');
    expect(beforeAm.slots.night.status).toBe('upcoming');
    expect(beforeAm.nextOpening).toMatchObject({
      slot: 'am',
      start: '06:00',
      tomorrow: false,
      msUntilOpen: 30 * 60_000,
    });

    // 10:46:00 Madrid (09:46:00 UTC) -> AM open with 2h 14m left, non-urgent
    const midAm = evaluateDayWindows(
      new Date('2026-12-01T09:46:00Z'),
      DEFAULT_SESSION_WINDOWS,
      'Europe/Madrid',
    );
    expect(midAm.activeSlot).toBe('am');
    expect(midAm.slots.am.status).toBe('open');
    expect(midAm.slots.am.isUrgent).toBe(false);
    expect(formatCountdown(midAm.slots.am.remainingMs)).toBe('2h 14m');
    expect(midAm.slots.pm.status).toBe('upcoming');
    expect(midAm.slots.night.status).toBe('upcoming');
    expect(isSlotEditableNow('2026-12-01', 'am', midAm)).toBe(true);
    expect(isSlotEditableNow('2026-12-01', 'pm', midAm)).toBe(true);
    expect(isSlotEditableNow('2026-11-30', 'am', midAm)).toBe(true);
    expect(isSlotEditableNow('2026-12-02', 'am', midAm)).toBe(false);

    // 12:45:38 Madrid (11:45:38 UTC) -> AM urgent with 14m 22s left
    const urgentAm = evaluateDayWindows(
      new Date('2026-12-01T11:45:38Z'),
      DEFAULT_SESSION_WINDOWS,
      'Europe/Madrid',
    );
    expect(urgentAm.activeSlot).toBe('am');
    expect(urgentAm.slots.am.isUrgent).toBe(true);
    expect(formatCountdown(urgentAm.slots.am.remainingMs)).toBe('14m 22s');

    // Exact boundary 13:00:00 Madrid (12:00:00 UTC) -> AM closed, PM immediately open
    const exactBoundary = evaluateDayWindows(
      new Date('2026-12-01T12:00:00Z'),
      DEFAULT_SESSION_WINDOWS,
      'Europe/Madrid',
    );
    expect(exactBoundary.activeSlot).toBe('pm');
    expect(exactBoundary.slots.am.status).toBe('closed');
    expect(exactBoundary.slots.pm.status).toBe('open');
    expect(exactBoundary.slots.night.status).toBe('upcoming');
    expect(formatSlotLockReason('2026-12-01', 'am', exactBoundary)).toBe(
      'Morning AM closed at 13:00 and can no longer be changed.',
    );
    expect(formatSlotLockReason('2026-12-01', 'night', exactBoundary)).toBe(
      'Night opens at 19:00.',
    );

    // Midnight 24:00 boundary: 23:59:59 Madrid (22:59:59 UTC) -> Night still open with 1s left
    const lastSecond = evaluateDayWindows(
      new Date('2026-12-01T22:59:59Z'),
      DEFAULT_SESSION_WINDOWS,
      'Europe/Madrid',
    );
    expect(lastSecond.todayKey).toBe('2026-12-01');
    expect(lastSecond.activeSlot).toBe('night');
    expect(lastSecond.slots.night.status).toBe('open');
    expect(lastSecond.slots.night.isUrgent).toBe(true);
    expect(formatCountdown(lastSecond.slots.night.remainingMs)).toBe('1s');

    // 1 second later: 00:00:00 Madrid (23:00:00 UTC) -> new day 2026-12-02, Dec 1 permanently closed
    const midnight = evaluateDayWindows(
      new Date('2026-12-01T23:00:00Z'),
      DEFAULT_SESSION_WINDOWS,
      'Europe/Madrid',
    );
    expect(midnight.todayKey).toBe('2026-12-02');
    expect(midnight.activeSlot).toBeNull();
    expect(midnight.nextSlot).toBe('am');
    expect(getSlotStateForDate('2026-12-01', 'night', midnight).status).toBe('closed');
    expect(isSlotEditableNow('2026-12-01', 'night', midnight)).toBe(true);
  });

  it('handles between-block gaps and after-hours (night end < 24:00) cleanly', () => {
    const gapWindows = {
      am: { start: '08:00', end: '12:00' },
      pm: { start: '13:00', end: '18:00' },
      night: { start: '19:00', end: '23:00' },
    };

    // 12:30 Madrid (11:30 UTC) -> gap between AM and PM
    const gap = evaluateDayWindows(new Date('2026-12-01T11:30:00Z'), gapWindows, 'Europe/Madrid');
    expect(gap.activeSlot).toBeNull();
    expect(gap.nextSlot).toBe('pm');
    expect(gap.slots.am.status).toBe('closed');
    expect(gap.slots.pm.status).toBe('upcoming');
    expect(gap.slots.night.status).toBe('upcoming');
    expect(gap.nextOpening).toMatchObject({
      slot: 'pm',
      start: '13:00',
      tomorrow: false,
      msUntilOpen: 30 * 60_000,
    });

    // 23:15 Madrid (22:15 UTC) -> after Night closed at 23:00 -> next opening is tomorrow AM
    const afterHours = evaluateDayWindows(
      new Date('2026-12-01T22:15:00Z'),
      gapWindows,
      'Europe/Madrid',
    );
    expect(afterHours.activeSlot).toBeNull();
    expect(afterHours.nextSlot).toBeNull();
    expect(afterHours.slots.am.status).toBe('closed');
    expect(afterHours.slots.pm.status).toBe('closed');
    expect(afterHours.slots.night.status).toBe('closed');
    expect(afterHours.nextOpening).toMatchObject({
      slot: 'am',
      start: '08:00',
      tomorrow: true,
    });
  });

  it('checks reminder times against configured block windows accurately', () => {
    expect(getReminderTimeRelation('05:59', { start: '06:00', end: '13:00' })).toBe('before');
    expect(getReminderTimeRelation('06:00', { start: '06:00', end: '13:00' })).toBe('inside');
    expect(getReminderTimeRelation('10:30', { start: '06:00', end: '13:00' })).toBe('inside');
    expect(getReminderTimeRelation('13:00', { start: '06:00', end: '13:00' })).toBe('after');
    expect(getReminderTimeRelation('23:59', { start: '19:00', end: '24:00' })).toBe('inside');
    expect(isTimeInsideWindow('14:00', { start: '06:00', end: '13:00' })).toBe(false);
    expect(isTimeInsideWindow('21:00', { start: '19:00', end: '24:00' })).toBe(true);
  });

  it('formats countdowns smoothly across hours, urgent threshold, and final seconds', () => {
    expect(formatCountdown(2 * 3600_000 + 14 * 60_000)).toBe('2h 14m');
    expect(formatCountdown(2 * 3600_000)).toBe('2h');
    expect(formatCountdown(30 * 60_000 + 1000)).toBe('31m');
    expect(formatCountdown(30 * 60_000)).toBe('30m 00s');
    expect(formatCountdown(14 * 60_000 + 22_000)).toBe('14m 22s');
    expect(formatCountdown(59_000)).toBe('59s');
    expect(formatCountdown(400)).toBe('1s');
    expect(formatCountdown(0)).toBe('0s');
  });
});
