import { describe, expect, it } from 'vitest';
import { addDays, getMonthCalendarGrid, isWeekendKey } from './dates';
import {
  computeMemberStats,
  computeStreaks,
  getCompletedSessionsForDay,
  getEffectiveRequiredCount,
  getSlotStatus,
  getUserExerciseTarget,
  getVisibleExercisesForUser,
  selectExercisesToCompleteSlot,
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

describe('subset completion rule (min N workouts out of larger catalog)', () => {
  const fiveExercises: ExerciseDefinition[] = [
    ...defaultExercises,
    {
      id: 'dips',
      name: 'Dips',
      unit: 'reps',
      defaultBaseline: 8,
      weeklyIncrement: 1,
      icon: 'dip',
      sortOrder: 3,
      active: true,
    },
    {
      id: 'plank',
      name: 'Plank',
      unit: 'seconds',
      defaultBaseline: 45,
      weeklyIncrement: 5,
      icon: 'plank',
      sortOrder: 4,
      active: true,
    },
  ];

  function slotWith(ids: string[]): SessionLog {
    const exercises: SessionLog['exercises'] = {};
    for (const id of ids) {
      exercises[id] = { completed: true, target: 10 };
    }
    return { exercises };
  }

  it('caps effective requirement to active exercise count and handles bonus workouts cleanly', () => {
    expect(getEffectiveRequiredCount(5, 3)).toBe(3);
    expect(getEffectiveRequiredCount(2, 3)).toBe(2);
    expect(getEffectiveRequiredCount(0, 3)).toBe(0);

    expect(getSlotStatus(slotWith(['pull_ups', 'dips']), fiveExercises, 3)).toEqual({
      done: false,
      completedCount: 2,
      requiredCount: 3,
      totalCount: 5,
      bonusCount: 0,
    });

    expect(getSlotStatus(slotWith(['pull_ups', 'dips', 'plank']), fiveExercises, 3)).toEqual({
      done: true,
      completedCount: 3,
      requiredCount: 3,
      totalCount: 5,
      bonusCount: 0,
    });

    expect(
      getSlotStatus(slotWith(['pull_ups', 'dead_hang', 'dips', 'plank']), fiveExercises, 3),
    ).toEqual({
      done: true,
      completedCount: 4,
      requiredCount: 3,
      totalCount: 5,
      bonusCount: 1,
    });

    // When only 2 active exercises exist, requiredCount caps at 2 even if setting is 3
    expect(
      getSlotStatus(slotWith(['pull_ups', 'dead_hang']), fiveExercises.slice(0, 2), 3),
    ).toEqual({
      done: true,
      completedCount: 2,
      requiredCount: 2,
      totalCount: 2,
      bonusCount: 0,
    });
  });

  it('selects only enough top unchecked workouts to meet requiredCount for master toggle', () => {
    // Empty slot with 5 workouts & min 3 -> checks top 3 only
    expect(
      selectExercisesToCompleteSlot(emptySlot(), fiveExercises, 3).map((e) => e.id),
    ).toEqual(['pull_ups', 'dead_hang', 'push_ups']);

    // 1 workout (#4 dips) already done -> picks first 2 unchecked to reach 3/3
    expect(
      selectExercisesToCompleteSlot(slotWith(['dips']), fiveExercises, 3).map((e) => e.id),
    ).toEqual(['pull_ups', 'dead_hang']);

    // Already done (3 checked) -> returns []
    expect(
      selectExercisesToCompleteSlot(slotWith(['dips', 'plank', 'push_ups']), fiveExercises, 3),
    ).toEqual([]);
  });

  it('filters visible workouts per user with min-threshold backfill and prefers visible workouts on quick-complete', () => {
    // Hide 2 of 5 -> 3 visible remain
    const visible3 = getVisibleExercisesForUser(fiveExercises, ['dead_hang', 'push_ups'], 3);
    expect(visible3.map((e) => e.id)).toEqual(['pull_ups', 'dips', 'plank']);

    // If too many are hidden (e.g., admin archived one or raised min), auto-backfills to guarantee min 3 visible
    const backfilled = getVisibleExercisesForUser(
      fiveExercises,
      ['pull_ups', 'dead_hang', 'push_ups'],
      3,
    );
    expect(backfilled.map((e) => e.id)).toEqual(['pull_ups', 'dips', 'plank']);

    // Master quick-complete picks ONLY from visible exercises, never silently checking hidden ones
    expect(
      selectExercisesToCompleteSlot(emptySlot(), fiveExercises, 3, visible3).map((e) => e.id),
    ).toEqual(['pull_ups', 'dips', 'plank']);

    // If a hidden exercise was already completed earlier in that slot (1/3), quick-complete picks 2 visible to hit 3/3
    expect(
      selectExercisesToCompleteSlot(slotWith(['dead_hang']), fiveExercises, 3, visible3).map(
        (e) => e.id,
      ),
    ).toEqual(['pull_ups', 'dips']);
  });

  it('computes streaks, daily sweeps, consistency, and volume when completing any 3 of 5 workouts', () => {
    const member: Member = {
      id: 'm1',
      username: 'elena',
      name: 'Elena',
      role: 'Eng',
      color: '#147D55',
      isAdmin: false,
      joinedAt: '2026-11-30',
      targets: {},
    };

    const settings: ClubSettings = {
      schedule: 'weekdays',
      streakRule: 'full',
      requiredExercisesPerSession: 3,
    };

    const logs: Record<string, Record<string, DayLog>> = {
      m1: {
        // Mon Nov 30: different 3-of-5 subsets across AM, PM, Night -> 3/3 sweep!
        '2026-11-30': {
          am: slotWith(['pull_ups', 'dead_hang', 'push_ups']),
          pm: slotWith(['dips', 'plank', 'push_ups']),
          night: slotWith(['pull_ups', 'dips', 'plank', 'push_ups']), // 4/3 bonus
        },
        // Tue Dec 1: AM & PM hit 3/5, Night only hits 2/5 -> 2/3 sessions (not a full sweep)
        '2026-12-01': {
          am: slotWith(['dips', 'plank', 'pull_ups']),
          pm: slotWith(['dead_hang', 'push_ups', 'dips']),
          night: slotWith(['pull_ups', 'dips']),
        },
      },
    };

    expect(getCompletedSessionsForDay(logs.m1['2026-11-30'], fiveExercises, 3)).toBe(3);
    expect(getCompletedSessionsForDay(logs.m1['2026-12-01'], fiveExercises, 3)).toBe(2);

    // Streak on Tue Dec 1 with 'full' rule: Mon qualifies (1-day streak at risk today)
    const streaksFull = computeStreaks(logs.m1, fiveExercises, '2026-12-01', settings);
    expect(streaksFull.currentStreak).toBe(1);
    expect(streaksFull.qualifiedToday).toBe(false);
    expect(streaksFull.streakAtRiskToday).toBe(true);

    // With 'two' rule, Tue Dec 1 also qualifies (2-day streak)
    const streaksTwo = computeStreaks(logs.m1, fiveExercises, '2026-12-01', {
      ...settings,
      streakRule: 'two',
    });
    expect(streaksTwo.currentStreak).toBe(2);
    expect(streaksTwo.qualifiedToday).toBe(true);

    // Member stats for Dec 1 month period: 2 completed sessions (AM+PM), 0 full days, bonus counts in volume
    const stats = computeMemberStats(member, fiveExercises, logs, '2026-12-01', settings, 'all');
    expect(stats.totalSessions).toBe(5);
    expect(stats.fullDays).toBe(1);
    expect(stats.todaySlots.am.done).toBe(true);
    expect(stats.todaySlots.pm.done).toBe(true);
    expect(stats.todaySlots.night.done).toBe(false);
    expect(stats.todaySlots.night.completedCount).toBe(2);
    expect(stats.todaySlots.night.requiredCount).toBe(3);
    // 5 completed sessions out of 6 expected (2 weekdays * 3 sessions) = 83%
    expect(stats.consistencyPct).toBe(83);
    // Bonus workout volume (4th workout on Mon Night) still accumulates
    expect(stats.exerciseTotals.dips).toBe(50);
  });
});
