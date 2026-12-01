import { describe, expect, it } from 'vitest';
import { addDays, getMonthCalendarGrid, isWeekendKey } from './dates';
import {
  computeMemberStats,
  computeStreaks,
  getUserExerciseTarget,
  sortLeaderboard,
} from './stats';
import type { ClubSettings, DayLog, ExerciseDefinition, Member, SessionLog } from '../types';

const defaultExercises: ExerciseDefinition[] = [
  {
    id: 'pull_ups',
    name: 'Pull-ups',
    unit: 'reps',
    defaultBaseline: 5,
    weeklyIncrement: 1,
    icon: 'pullup',
    sortOrder: 0,
    active: true,
  },
  {
    id: 'dead_hang',
    name: 'Dead Hang',
    unit: 'seconds',
    defaultBaseline: 60,
    weeklyIncrement: 5,
    icon: 'hang',
    sortOrder: 1,
    active: true,
  },
  {
    id: 'push_ups',
    name: 'Push-ups',
    unit: 'reps',
    defaultBaseline: 10,
    weeklyIncrement: 1,
    icon: 'pushup',
    sortOrder: 2,
    active: true,
  },
];

const defaultSettings: ClubSettings = {
  schedule: 'weekdays',
  streakRule: 'full',
};

function completeSlot(targets = { pull_ups: 5, dead_hang: 60, push_ups: 10 }): SessionLog {
  return {
    exercises: {
      pull_ups: { completed: true, target: targets.pull_ups },
      dead_hang: { completed: true, target: targets.dead_hang },
      push_ups: { completed: true, target: targets.push_ups },
    },
  };
}

function emptySlot(): SessionLog {
  return { exercises: {} };
}

function fullDay(targets = { pull_ups: 5, dead_hang: 60, push_ups: 10 }): DayLog {
  return {
    am: completeSlot(targets),
    pm: completeSlot(targets),
    night: completeSlot(targets),
  };
}

function twoSessionDay(): DayLog {
  return {
    am: completeSlot(),
    pm: completeSlot(),
    night: emptySlot(),
  };
}

describe('3-session streak calculations', () => {
  it('preserves a Mon-Fri streak across a weekend without breaking on Saturday/Sunday', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-26': fullDay(), // Thu
      '2026-11-27': fullDay(), // Fri
      '2026-11-30': fullDay(), // Mon
    };

    const tuesdayMorning = computeStreaks(logs, defaultExercises, '2026-12-01', defaultSettings);
    expect(tuesdayMorning.currentStreak).toBe(3);
    expect(tuesdayMorning.bestStreak).toBe(3);
    expect(tuesdayMorning.qualifiedToday).toBe(false);
    expect(tuesdayMorning.streakAtRiskToday).toBe(true);

    const tuesdayNight = computeStreaks(
      { ...logs, '2026-12-01': fullDay() },
      defaultExercises,
      '2026-12-01',
      defaultSettings,
    );
    expect(tuesdayNight.currentStreak).toBe(4);
    expect(tuesdayNight.qualifiedToday).toBe(true);
    expect(tuesdayNight.streakAtRiskToday).toBe(false);
  });

  it('distinguishes full (3/3), two (2+/3), and any (1+/3) streak rules', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-27': fullDay(),
      '2026-11-30': twoSessionDay(),
      '2026-12-01': fullDay(),
    };

    expect(
      computeStreaks(logs, defaultExercises, '2026-12-01', { schedule: 'weekdays', streakRule: 'full' })
        .currentStreak,
    ).toBe(1);

    expect(
      computeStreaks(logs, defaultExercises, '2026-12-01', { schedule: 'weekdays', streakRule: 'two' })
        .currentStreak,
    ).toBe(3);

    expect(
      computeStreaks(logs, defaultExercises, '2026-12-01', { schedule: 'weekdays', streakRule: 'any' })
        .currentStreak,
    ).toBe(3);
  });

  it('breaks a streak in everyday mode if Saturday is skipped', () => {
    const logs: Record<string, DayLog> = {
      '2026-11-27': fullDay(),
      '2026-11-30': fullDay(),
      '2026-12-01': fullDay(),
    };
    const res = computeStreaks(logs, defaultExercises, '2026-12-01', {
      schedule: 'everyday',
      streakRule: 'full',
    });
    expect(res.currentStreak).toBe(2);
  });
});

describe('personalized baselines, weekly progression & volume math', () => {
  it('increases user targets each Monday by each exercise weeklyIncrement', () => {
    const alice: Member = {
      id: 'a',
      username: 'alice',
      name: 'Alice',
      role: 'Eng',
      color: '#1D5CE0',
      isAdmin: true,
      joinedAt: '2026-12-01',
      targets: {
        pull_ups: { baseline: 3, startedAt: '2026-12-01' },
        dead_hang: { baseline: 40, startedAt: '2026-12-01' },
        push_ups: { baseline: 8, startedAt: '2026-12-01' },
      },
    };

    expect(getUserExerciseTarget(alice, defaultExercises[0], '2026-12-01').target).toBe(3);
    expect(getUserExerciseTarget(alice, defaultExercises[0], '2026-12-07').target).toBe(4);
    expect(getUserExerciseTarget(alice, defaultExercises[1], '2026-12-07').target).toBe(45);
    expect(getUserExerciseTarget(alice, defaultExercises[2], '2026-12-14').target).toBe(10);
  });

  it('ranks teammates fairly by streak & consistency regardless of different baselines', () => {
    const alice: Member = {
      id: 'a',
      username: 'alice',
      name: 'Alice',
      role: 'Eng',
      color: '#1D5CE0',
      isAdmin: true,
      joinedAt: '2026-11-01',
      targets: {
        pull_ups: { baseline: 2, startedAt: '2026-11-01' },
        dead_hang: { baseline: 30, startedAt: '2026-11-01' },
        push_ups: { baseline: 5, startedAt: '2026-11-01' },
      },
    };
    const bob: Member = {
      id: 'b',
      username: 'bob',
      name: 'Bob',
      role: 'Design',
      color: '#D94B1F',
      isAdmin: false,
      joinedAt: '2026-11-01',
      targets: {
        pull_ups: { baseline: 10, startedAt: '2026-11-01' },
        dead_hang: { baseline: 90, startedAt: '2026-11-01' },
        push_ups: { baseline: 20, startedAt: '2026-11-01' },
      },
    };

    const logs = {
      a: {
        '2026-11-30': fullDay({ pull_ups: 2, dead_hang: 30, push_ups: 5 }),
        '2026-12-01': fullDay({ pull_ups: 2, dead_hang: 30, push_ups: 5 }),
      },
      b: {
        '2026-12-01': {
          am: completeSlot({ pull_ups: 10, dead_hang: 90, push_ups: 20 }),
          pm: emptySlot(),
          night: emptySlot(),
        },
      },
    };

    const aStats = computeMemberStats(alice, defaultExercises, logs, '2026-12-01', defaultSettings, 'month');
    const bStats = computeMemberStats(bob, defaultExercises, logs, '2026-12-01', defaultSettings, 'month');

    expect(aStats.currentStreak).toBe(2);
    expect(aStats.exerciseTotals.pull_ups).toBe(6); // Dec 1 has 3 sessions * 2 pull-ups
    expect(bStats.exerciseTotals.pull_ups).toBe(10);
    expect(sortLeaderboard([bStats, aStats])[0].member.id).toBe('a');
  });

  it('builds a Monday-first month grid with correct weekend detection', () => {
    const grid = getMonthCalendarGrid(2026, 11);
    expect(grid.length === 35 || grid.length === 42).toBe(true);
    expect(grid[0].dateKey).toBe('2026-11-30');
    expect(grid[1].dateKey).toBe('2026-12-01');
    expect(isWeekendKey('2026-12-05')).toBe(true);
    expect(isWeekendKey(addDays('2026-12-06', 1))).toBe(false);
  });
});
