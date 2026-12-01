import { describe, expect, it } from 'vitest';
import { addDays, getMonthCalendarGrid, isWeekendKey } from './dates';
import { computeMemberStats, computeStreaks, sortLeaderboard } from './stats';
import type { ClubSettings, DayLog, Member } from '../types';

const defaultSettings: ClubSettings = {
  schedule: 'weekdays',
  streakRule: 'full',
  targets: { pullUps: 5, hangSeconds: 60, pushUps: 10 },
};

function fullDay(): DayLog {
  return {
    am: { pullUps: true, hang: true, pushUps: true },
    pm: { pullUps: true, hang: true, pushUps: true },
  };
}

function amOnlyDay(): DayLog {
  return {
    am: { pullUps: true, hang: true, pushUps: true },
    pm: { pullUps: false, hang: false, pushUps: false },
  };
}

describe('streak calculations', () => {
  it('preserves a Mon-Fri streak across a weekend without breaking on Saturday/Sunday', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-26': fullDay(), // Thu
      '2026-11-27': fullDay(), // Fri
      '2026-11-30': fullDay(), // Mon
    };

    const tuesdayMorning = computeStreaks(logs, '2026-12-01', defaultSettings);
    expect(tuesdayMorning.currentStreak).toBe(3);
    expect(tuesdayMorning.bestStreak).toBe(3);
    expect(tuesdayMorning.qualifiedToday).toBe(false);
    expect(tuesdayMorning.streakAtRiskToday).toBe(true);

    const tuesdayEvening = computeStreaks(
      { ...logs, '2026-12-01': fullDay() },
      '2026-12-01',
      defaultSettings,
    );
    expect(tuesdayEvening.currentStreak).toBe(4);
    expect(tuesdayEvening.bestStreak).toBe(4);
    expect(tuesdayEvening.qualifiedToday).toBe(true);
    expect(tuesdayEvening.streakAtRiskToday).toBe(false);
  });

  it('rewards bonus weekend logs in weekdays mode without punishing skipped weekends', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-27': fullDay(),
      '2026-11-28': fullDay(),
      '2026-11-30': fullDay(),
    };
    const res = computeStreaks(logs, '2026-12-01', defaultSettings);
    expect(res.currentStreak).toBe(3);
  });

  it('breaks a streak in everyday mode if Saturday is skipped', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-27': fullDay(),
      '2026-11-30': fullDay(),
      '2026-12-01': fullDay(),
    };
    const res = computeStreaks(logs, '2026-12-01', {
      ...defaultSettings,
      schedule: 'everyday',
    });
    expect(res.currentStreak).toBe(2);
    expect(res.bestStreak).toBe(2);
  });

  it('distinguishes full-day (AM+PM) vs any-session streak rules', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-27': fullDay(),
      '2026-11-30': amOnlyDay(),
      '2026-12-01': fullDay(),
    };
    const fullRule = computeStreaks(logs, '2026-12-01', {
      ...defaultSettings,
      streakRule: 'full',
    });
    expect(fullRule.currentStreak).toBe(1);

    const anyRule = computeStreaks(logs, '2026-12-01', {
      ...defaultSettings,
      streakRule: 'any',
    });
    expect(anyRule.currentStreak).toBe(3);
  });

  it('tracks historical best streak separately from current streak', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-16': fullDay(),
      '2026-11-17': fullDay(),
      '2026-11-18': fullDay(),
      '2026-11-19': fullDay(),
      '2026-11-20': fullDay(),
      '2026-11-30': fullDay(),
      '2026-12-01': fullDay(),
    };
    const res = computeStreaks(logs, '2026-12-01', defaultSettings);
    expect(res.currentStreak).toBe(2);
    expect(res.bestStreak).toBe(5);
  });
});

describe('calendar & volume math', () => {
  it('computes accurate exercise volume including partial sessions and sorts leaderboard', () => {
    const alice: Member = {
      id: 'a',
      username: 'alice',
      name: 'Alice',
      role: 'Eng',
      color: '#1D5CE0',
      isAdmin: true,
      joinedAt: '2026-11-01',
    };
    const bob: Member = {
      id: 'b',
      username: 'bob',
      name: 'Bob',
      role: 'Design',
      color: '#D94B1F',
      isAdmin: false,
      joinedAt: '2026-11-01',
    };

    const logs = {
      a: {
        '2026-12-01': {
          am: { pullUps: true, hang: true, pushUps: true },
          pm: { pullUps: true, hang: false, pushUps: true },
        },
      },
      b: {
        '2026-11-30': fullDay(),
        '2026-12-01': fullDay(),
      },
    };

    const aStats = computeMemberStats(alice, logs, '2026-12-01', defaultSettings, 'month');
    expect(aStats.pullUps).toBe(10);
    expect(aStats.hangSeconds).toBe(60);
    expect(aStats.pushUps).toBe(20);
    expect(aStats.totalSessions).toBe(1);

    const bStats = computeMemberStats(bob, logs, '2026-12-01', defaultSettings, 'month');
    expect(bStats.currentStreak).toBe(2);

    const ranked = sortLeaderboard([aStats, bStats]);
    expect(ranked[0].member.id).toBe('b');
  });

  it('builds a Monday-first month grid with correct weekend detection', () => {
    const grid = getMonthCalendarGrid(2026, 11);
    expect(grid.length === 35 || grid.length === 42).toBe(true);
    expect(grid[0].dateKey).toBe('2026-11-30');
    expect(grid[0].inCurrentMonth).toBe(false);
    expect(grid[1].dateKey).toBe('2026-12-01');
    expect(grid[1].inCurrentMonth).toBe(true);
    expect(isWeekendKey('2026-12-05')).toBe(true);
    expect(isWeekendKey('2026-12-06')).toBe(true);
    expect(isWeekendKey(addDays('2026-12-06', 1))).toBe(false);
  });
});
