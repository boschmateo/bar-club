import { describe, expect, it } from 'vitest';
import {
  MAX_BACKFILL_DAYS,
  addDays,
  getMinEditableDateKey,
  isEditableDate,
  isLockedPastDate,
} from './dates';

describe('workout edit window date helpers (IDEA-001)', () => {
  it('allows editing today and yesterday only, locking 2+ days ago and future dates', () => {
    const today = '2026-12-01';
    const yesterday = '2026-11-30';
    const twoDaysAgo = '2026-11-29';
    const monthAgo = '2026-11-01';
    const tomorrow = '2026-12-02';

    expect(MAX_BACKFILL_DAYS).toBe(1);
    expect(getMinEditableDateKey(today)).toBe(yesterday);

    expect(isEditableDate(today, today)).toBe(true);
    expect(isEditableDate(yesterday, today)).toBe(true);
    expect(isEditableDate(twoDaysAgo, today)).toBe(false);
    expect(isEditableDate(monthAgo, today)).toBe(false);
    expect(isEditableDate(tomorrow, today)).toBe(false);

    expect(isLockedPastDate(today, today)).toBe(false);
    expect(isLockedPastDate(yesterday, today)).toBe(false);
    expect(isLockedPastDate(twoDaysAgo, today)).toBe(true);
    expect(isLockedPastDate(monthAgo, today)).toBe(true);
    expect(isLockedPastDate(tomorrow, today)).toBe(false);
  });

  it('handles year and leap-year boundaries cleanly', () => {
    expect(isEditableDate('2026-12-31', '2027-01-01')).toBe(true);
    expect(isEditableDate('2026-12-30', '2027-01-01')).toBe(false);
    expect(isLockedPastDate('2026-12-30', '2027-01-01')).toBe(true);

    expect(isEditableDate('2028-02-29', '2028-03-01')).toBe(true);
    expect(isEditableDate('2028-02-28', '2028-03-01')).toBe(false);
    expect(isLockedPastDate('2028-02-28', '2028-03-01')).toBe(true);
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});
