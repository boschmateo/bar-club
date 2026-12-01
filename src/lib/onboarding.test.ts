import { describe, expect, it } from 'vitest';
import type { DayLog, ExerciseDefinition } from '../types';
import {
  buildFourWeekProgression,
  computePresetBaseline,
  computePresetBaselines,
  detectMatchingPreset,
  dismissWelcomeBanner,
  getBaselineStepDelta,
  getPreferredPeriodForHour,
  hasGuestDismissedOnboarding,
  hasSeenLevelUpCelebration,
  hasStepOneErrors,
  hasUserLoggedAnyExercise,
  isWelcomeBannerPending,
  markGuestDismissedOnboarding,
  markLevelUpCelebrationSeen,
  markWelcomeBannerPending,
  validateStepOne,
} from './onboarding';
import type { StorageLike } from './onboarding';

const clubExercises: ExerciseDefinition[] = [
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
  {
    id: 'archived_dips',
    name: 'Dips',
    unit: 'reps',
    defaultBaseline: 8,
    weeklyIncrement: 1,
    icon: 'generic',
    sortOrder: 3,
    active: false,
  },
];

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('onboarding difficulty presets', () => {
  it('computes clean Starter, Club Standard, and Strong baselines for default exercises', () => {
    expect(computePresetBaselines(clubExercises, 'starter')).toEqual({
      pull_ups: 3,
      dead_hang: 30,
      push_ups: 5,
    });

    expect(computePresetBaselines(clubExercises, 'standard')).toEqual({
      pull_ups: 5,
      dead_hang: 60,
      push_ups: 10,
    });

    expect(computePresetBaselines(clubExercises, 'strong')).toEqual({
      pull_ups: 8,
      dead_hang: 90,
      push_ups: 15,
    });
  });

  it('handles edge-case baselines (1 rep, 15s, 45s, 600 cap) while preserving ordering', () => {
    const cases: ExerciseDefinition[] = [
      { id: 'mu', name: 'Muscle-ups', unit: 'reps', defaultBaseline: 1, weeklyIncrement: 1, icon: 'generic', sortOrder: 0, active: true },
      { id: 'lsit', name: 'L-Sit', unit: 'seconds', defaultBaseline: 10, weeklyIncrement: 2, icon: 'hang', sortOrder: 1, active: true },
      { id: 'wallsit', name: 'Wall Sit', unit: 'seconds', defaultBaseline: 45, weeklyIncrement: 5, icon: 'hang', sortOrder: 2, active: true },
      { id: 'maxed', name: 'Plank', unit: 'seconds', defaultBaseline: 600, weeklyIncrement: 0, icon: 'hang', sortOrder: 3, active: true },
    ];

    for (const ex of cases) {
      const starter = computePresetBaseline(ex, 'starter');
      const standard = computePresetBaseline(ex, 'standard');
      const strong = computePresetBaseline(ex, 'strong');
      expect(starter).toBeGreaterThanOrEqual(1);
      expect(strong).toBeLessThanOrEqual(600);
      expect(starter).toBeLessThanOrEqual(standard);
      expect(standard).toBeLessThanOrEqual(strong);
    }

    expect(computePresetBaseline(cases[0], 'starter')).toBe(1);
    expect(computePresetBaseline(cases[0], 'strong')).toBe(2);
    expect(computePresetBaseline(cases[2], 'starter')).toBe(25);
    expect(computePresetBaseline(cases[2], 'strong')).toBe(70);
    expect(computePresetBaseline(cases[3], 'strong')).toBe(600);
  });

  it('detects matching preset or returns null for custom numbers', () => {
    expect(detectMatchingPreset(clubExercises, { pull_ups: 3, dead_hang: 30, push_ups: 5 })).toBe('starter');
    expect(detectMatchingPreset(clubExercises, { pull_ups: 5, dead_hang: 60, push_ups: 10 })).toBe('standard');
    expect(detectMatchingPreset(clubExercises, { pull_ups: 8, dead_hang: 90, push_ups: 15 })).toBe('strong');
    expect(detectMatchingPreset(clubExercises, { pull_ups: 4, dead_hang: 45, push_ups: 10 })).toBeNull();
  });

  it('uses 5s increments for longer timed exercises and 1 for reps or short holds', () => {
    expect(getBaselineStepDelta(clubExercises[0])).toBe(1);
    expect(getBaselineStepDelta(clubExercises[1])).toBe(5);
    expect(
      getBaselineStepDelta({
        ...clubExercises[1],
        defaultBaseline: 10,
      }),
    ).toBe(1);
  });
});

describe('4-week Monday progression preview', () => {
  it('aligns Week 1..4 to Mondays and computes weekly step-ups and Week 1 daily totals', () => {
    // Tue Dec 1, 2026 -> start of week is Mon Nov 30, 2026
    const preview = buildFourWeekProgression(
      clubExercises,
      { pull_ups: 4, dead_hang: 45, push_ups: 12 },
      '2026-12-01',
    );

    expect(preview.weeks.map((w) => w.mondayKey)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
    ]);
    expect(preview.weeks[0].shortDate).toBe('Now');
    expect(preview.weeks[1].shortDate).toContain('Dec 7');

    // Archived exercise should be excluded
    expect(preview.rows).toHaveLength(3);

    expect(preview.rows[0].weekTargets).toEqual([4, 5, 6, 7]);
    expect(preview.rows[0].dailyWeekOneTotal).toBe(12);

    expect(preview.rows[1].weekTargets).toEqual([45, 50, 55, 60]);
    expect(preview.rows[1].dailyWeekOneTotal).toBe(135);

    expect(preview.rows[2].weekTargets).toEqual([12, 13, 14, 15]);
    expect(preview.rows[2].dailyWeekOneTotal).toBe(36);
  });

  it('handles Sunday start date and flat (0 increment) exercises cleanly', () => {
    const flatExercise: ExerciseDefinition = {
      id: 'stretch',
      name: 'Stretch',
      unit: 'seconds',
      defaultBaseline: 30,
      weeklyIncrement: 0,
      icon: 'generic',
      sortOrder: 0,
      active: true,
    };

    // Sun Dec 6, 2026 belongs to the week of Mon Nov 30, 2026; next Monday is Dec 7
    const preview = buildFourWeekProgression([flatExercise], { stretch: 30 }, '2026-12-06');
    expect(preview.weeks[0].mondayKey).toBe('2026-11-30');
    expect(preview.weeks[1].mondayKey).toBe('2026-12-07');
    expect(preview.rows[0].weekTargets).toEqual([30, 30, 30, 30]);
  });
});

describe('Step 1 inline validation', () => {
  it('validates username format, duplicate usernames, password length, and invite code', () => {
    const bad = validateStepOne({
      username: 'a',
      password: '123',
      name: 'X'.repeat(33),
      inviteCode: '',
      requiresInviteCode: true,
      isFirstSetup: false,
    });
    expect(hasStepOneErrors(bad)).toBe(true);
    expect(bad.username).toBeTruthy();
    expect(bad.password).toBeTruthy();
    expect(bad.name).toBeTruthy();
    expect(bad.inviteCode).toBeTruthy();

    const duplicate = validateStepOne({
      username: 'Roger',
      password: 'secret-password',
      name: 'Roger',
      inviteCode: 'BAR-2026',
      requiresInviteCode: true,
      isFirstSetup: false,
      existingUsernames: ['roger', 'alex'],
    });
    expect(duplicate.username).toContain('already taken');

    const firstAdmin = validateStepOne({
      username: 'roger.b',
      password: 'secret-password',
      name: 'Roger',
      inviteCode: '',
      requiresInviteCode: true,
      isFirstSetup: true,
      existingUsernames: [],
    });
    expect(hasStepOneErrors(firstAdmin)).toBe(false);
  });
});

describe('post-signup welcome banner state & log detection', () => {
  it('tracks welcome banner per user independently and respects dismissal', () => {
    const store = createMemoryStorage();
    expect(isWelcomeBannerPending('u1', store)).toBe(false);

    markWelcomeBannerPending('u1', store);
    expect(isWelcomeBannerPending('u1', store)).toBe(true);
    expect(isWelcomeBannerPending('u2', store)).toBe(false);

    dismissWelcomeBanner('u1', store);
    expect(isWelcomeBannerPending('u1', store)).toBe(false);

    expect(hasGuestDismissedOnboarding(store)).toBe(false);
    markGuestDismissedOnboarding(store);
    expect(hasGuestDismissedOnboarding(store)).toBe(true);

    // Weekly level-up celebration seen state is scoped per (userId, weekMondayKey)
    expect(hasSeenLevelUpCelebration('u1', '2026-11-30', store)).toBe(false);
    markLevelUpCelebrationSeen('u1', '2026-11-30', store);
    expect(hasSeenLevelUpCelebration('u1', '2026-11-30', store)).toBe(true);
    expect(hasSeenLevelUpCelebration('u1', '2026-12-07', store)).toBe(false);
    expect(hasSeenLevelUpCelebration('u2', '2026-11-30', store)).toBe(false);
  });

  it('detects when a member has logged their first exercise in any slot', () => {
    const emptyDay: DayLog = {
      am: { exercises: {} },
      pm: { exercises: {} },
      night: { exercises: {} },
    };
    expect(hasUserLoggedAnyExercise(undefined)).toBe(false);
    expect(hasUserLoggedAnyExercise({ '2026-12-01': emptyDay })).toBe(false);

    const withOneCheck: DayLog = {
      am: { exercises: {} },
      pm: { exercises: { dead_hang: { completed: true, target: 60 } } },
      night: { exercises: {} },
    };
    expect(hasUserLoggedAnyExercise({ '2026-12-01': withOneCheck })).toBe(true);

    expect(getPreferredPeriodForHour(9)).toBe('am');
    expect(getPreferredPeriodForHour(14)).toBe('pm');
    expect(getPreferredPeriodForHour(20)).toBe('night');
  });
});
