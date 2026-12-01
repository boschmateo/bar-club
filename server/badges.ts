import type {
  ClubSettingsRecord,
  DayLog,
  ExerciseDefinition,
  PublicUser,
  SessionLog,
  SessionPeriod,
} from './db.ts';
import {
  DEFAULT_REQUIRED_EXERCISES,
  SESSION_PERIODS,
  getClockInTimezone,
  getStartOfWeekKey,
  parseTimeToMinutes,
  shiftDateKey,
} from './db.ts';

export const BADGE_CATEGORIES = [
  'first_steps',
  'streaks',
  'slots',
  'volume',
  'grit',
  'progression',
  'special',
] as const;
export type BadgeCategory = (typeof BADGE_CATEGORIES)[number];

export const BADGE_TIERS = ['bronze', 'silver', 'gold', 'physical'] as const;
export type BadgeTier = (typeof BADGE_TIERS)[number];

export const BADGE_SHAPES = ['coin', 'hex', 'squircle', 'shield'] as const;
export type BadgeShape = (typeof BADGE_SHAPES)[number];

export const BADGE_MATERIALS = [
  'bronze',
  'silver',
  'gold',
  'enamel_am',
  'enamel_pm',
  'enamel_night',
  'enamel_emerald',
  'pla_obsidian',
  'pla_vermilion',
] as const;
export type BadgeMaterial = (typeof BADGE_MATERIALS)[number];

export const BADGE_ICON_KINDS = [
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
  'flame',
  'crown',
  'bolt',
  'triad',
  'star_bar',
  'level_up',
  'century',
  'comeback',
  'weekend',
  'calendar_check',
  'trophy',
  'spark',
] as const;
export type BadgeIconKind = (typeof BADGE_ICON_KINDS)[number];

export const PHYSICAL_STATUSES = ['none', 'queued', 'printed', 'handed_over'] as const;
export type PhysicalBadgeStatus = (typeof PHYSICAL_STATUSES)[number];

export type BadgeRule =
  | { type: 'manual' }
  | { type: 'total_sessions'; min: number; slot?: SessionPeriod }
  | { type: 'streak_days'; min: number }
  | { type: 'full_sweeps'; min: number }
  | { type: 'perfect_weeks'; min: number }
  | { type: 'weekend_sessions'; min: number }
  | { type: 'bonus_sets'; min: number }
  | { type: 'exercise_volume'; min: number; exerciseId?: string; unit?: 'reps' | 'seconds' }
  | { type: 'bereal_clutch'; min: number; withinMinutesOfClose: number }
  | { type: 'weekly_levelups'; min: number }
  | { type: 'date_range_sessions'; startDate: string; endDate: string; min: number }
  | { type: 'comeback'; minBreakDays: number; returnStreakDays: number };

export interface BadgeDefinitionRecord {
  id: string;
  source: 'builtin' | 'custom';
  name: string;
  description: string;
  category: BadgeCategory;
  tier: BadgeTier;
  shape: BadgeShape;
  material: BadgeMaterial;
  icon: BadgeIconKind;
  rule: BadgeRule;
  isPhysical: boolean;
  sortOrder: number;
  active: boolean;
  createdAt: string;
}

export interface UserBadgeRecord {
  userId: string;
  badgeId: string;
  editionNumber: number;
  unlockedAt: string;
  grantedBy: string | null;
  dedication: string;
  physicalStatus: PhysicalBadgeStatus;
  physicalUpdatedAt: string | null;
}

export interface RuleEvaluationResult {
  qualified: boolean;
  current: number;
  target: number;
  /** Earliest YYYY-MM-DD date the user crossed the threshold (used for fair backfill order) */
  achievedDateKey: string | null;
}

const CATEGORY_SET = new Set<string>(BADGE_CATEGORIES);
const TIER_SET = new Set<string>(BADGE_TIERS);
const SHAPE_SET = new Set<string>(BADGE_SHAPES);
const MATERIAL_SET = new Set<string>(BADGE_MATERIALS);
const ICON_SET = new Set<string>(BADGE_ICON_KINDS);
const PHYSICAL_STATUS_SET = new Set<string>(PHYSICAL_STATUSES);

export function isBadgeCategory(v: unknown): v is BadgeCategory {
  return typeof v === 'string' && CATEGORY_SET.has(v);
}
export function isBadgeTier(v: unknown): v is BadgeTier {
  return typeof v === 'string' && TIER_SET.has(v);
}
export function isBadgeShape(v: unknown): v is BadgeShape {
  return typeof v === 'string' && SHAPE_SET.has(v);
}
export function isBadgeMaterial(v: unknown): v is BadgeMaterial {
  return typeof v === 'string' && MATERIAL_SET.has(v);
}
export function isBadgeIconKind(v: unknown): v is BadgeIconKind {
  return typeof v === 'string' && ICON_SET.has(v);
}
export function isPhysicalBadgeStatus(v: unknown): v is PhysicalBadgeStatus {
  return typeof v === 'string' && PHYSICAL_STATUS_SET.has(v);
}

export function validateBadgeRule(
  raw: unknown,
): { ok: true; rule: BadgeRule } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Badge rule must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  const clampMin = (v: unknown, max = 100000): number | null => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 1) return null;
    return Math.min(max, Math.round(n));
  };

  switch (type) {
    case 'manual':
      return { ok: true, rule: { type: 'manual' } };
    case 'total_sessions': {
      const min = clampMin(obj.min, 10000);
      if (min === null) return { ok: false, error: 'Session threshold must be at least 1.' };
      const slot =
        obj.slot === 'am' || obj.slot === 'pm' || obj.slot === 'night' ? obj.slot : undefined;
      return { ok: true, rule: slot ? { type: 'total_sessions', min, slot } : { type: 'total_sessions', min } };
    }
    case 'streak_days': {
      const min = clampMin(obj.min, 1000);
      if (min === null) return { ok: false, error: 'Streak threshold must be at least 1 day.' };
      return { ok: true, rule: { type: 'streak_days', min } };
    }
    case 'full_sweeps': {
      const min = clampMin(obj.min, 2000);
      if (min === null) return { ok: false, error: 'Sweep threshold must be at least 1 day.' };
      return { ok: true, rule: { type: 'full_sweeps', min } };
    }
    case 'perfect_weeks': {
      const min = clampMin(obj.min, 500);
      if (min === null) return { ok: false, error: 'Perfect weeks threshold must be at least 1.' };
      return { ok: true, rule: { type: 'perfect_weeks', min } };
    }
    case 'weekend_sessions': {
      const min = clampMin(obj.min, 2000);
      if (min === null) return { ok: false, error: 'Weekend sessions threshold must be at least 1.' };
      return { ok: true, rule: { type: 'weekend_sessions', min } };
    }
    case 'bonus_sets': {
      const min = clampMin(obj.min, 2000);
      if (min === null) return { ok: false, error: 'Bonus sets threshold must be at least 1.' };
      return { ok: true, rule: { type: 'bonus_sets', min } };
    }
    case 'exercise_volume': {
      const min = clampMin(obj.min, 500000);
      if (min === null) return { ok: false, error: 'Volume threshold must be at least 1.' };
      const exerciseId =
        typeof obj.exerciseId === 'string' && obj.exerciseId.trim()
          ? obj.exerciseId.trim().slice(0, 64)
          : undefined;
      const unit = obj.unit === 'reps' || obj.unit === 'seconds' ? obj.unit : undefined;
      return {
        ok: true,
        rule: {
          type: 'exercise_volume',
          min,
          ...(exerciseId ? { exerciseId } : {}),
          ...(unit ? { unit } : {}),
        },
      };
    }
    case 'bereal_clutch': {
      const min = clampMin(obj.min, 1000);
      const within = clampMin(obj.withinMinutesOfClose ?? 15, 120);
      if (min === null || within === null) {
        return { ok: false, error: 'Clutch rule requires valid count and closing minutes.' };
      }
      return { ok: true, rule: { type: 'bereal_clutch', min, withinMinutesOfClose: within } };
    }
    case 'weekly_levelups': {
      const min = clampMin(obj.min, 100);
      if (min === null) return { ok: false, error: 'Weekly level-up threshold must be at least 1.' };
      return { ok: true, rule: { type: 'weekly_levelups', min } };
    }
    case 'date_range_sessions': {
      const min = clampMin(obj.min, 1000);
      const startDate = typeof obj.startDate === 'string' ? obj.startDate.trim() : '';
      const endDate = typeof obj.endDate === 'string' ? obj.endDate.trim() : '';
      const dateRe = /^\d{4}-\d{2}-\d{2}$/;
      if (min === null || !dateRe.test(startDate) || !dateRe.test(endDate) || startDate > endDate) {
        return { ok: false, error: 'Challenge rule requires valid startDate <= endDate and min >= 1.' };
      }
      return { ok: true, rule: { type: 'date_range_sessions', startDate, endDate, min } };
    }
    case 'comeback': {
      const minBreakDays = clampMin(obj.minBreakDays ?? 5, 365);
      const returnStreakDays = clampMin(obj.returnStreakDays ?? 3, 60);
      if (minBreakDays === null || returnStreakDays === null) {
        return { ok: false, error: 'Comeback rule requires valid break and return streak days.' };
      }
      return { ok: true, rule: { type: 'comeback', minBreakDays, returnStreakDays } };
    }
    default:
      return { ok: false, error: 'Unsupported badge rule type.' };
  }
}

export interface BuiltinBadgeSeed {
  id: string;
  name: string;
  description: string;
  category: BadgeCategory;
  tier: BadgeTier;
  shape: BadgeShape;
  material: BadgeMaterial;
  icon: BadgeIconKind;
  rule: BadgeRule;
  isPhysical: boolean;
  sortOrder: number;
}

/**
 * Core declarative SPBarOffice badge catalog.
 * Adding a built-in badge is a single entry here; BarClubDb.migrate() seeds new
 * entries idempotently without overwriting Admin customizations.
 *
 * Out-of-the-box 3D-Printed Editions:
 * - iron_month (20-day streak, Gold/Emerald Hex)
 * - sweep_10 (10 full 3/3 sweeps, Emerald Triad Hex)
 * - century_club (100 completed sessions, Gold Coin)
 * - founding_bar (Manual Admin award, Matte Obsidian & Vermilion Shield)
 */
export const BUILTIN_BADGES: readonly BuiltinBadgeSeed[] = [
  // First Steps
  {
    id: 'first_set',
    name: 'First Set',
    description: 'Log your first completed session on the office bar.',
    category: 'first_steps',
    tier: 'bronze',
    shape: 'coin',
    material: 'bronze',
    icon: 'spark',
    rule: { type: 'total_sessions', min: 1 },
    isPhysical: false,
    sortOrder: 10,
  },
  {
    id: 'first_sweep',
    name: 'First Sweep',
    description: 'Complete AM, PM, and Night blocks all in one day.',
    category: 'first_steps',
    tier: 'bronze',
    shape: 'hex',
    material: 'enamel_emerald',
    icon: 'triad',
    rule: { type: 'full_sweeps', min: 1 },
    isPhysical: false,
    sortOrder: 20,
  },
  {
    id: 'streak_3',
    name: '3-Day Spark',
    description: 'Hold an active bar streak for 3 qualifying days in a row.',
    category: 'streaks',
    tier: 'bronze',
    shape: 'hex',
    material: 'bronze',
    icon: 'flame',
    rule: { type: 'streak_days', min: 3 },
    isPhysical: false,
    sortOrder: 30,
  },
  {
    id: 'streak_5',
    name: 'Full Workweek',
    description: 'Stay unbroken across 5 consecutive qualifying days.',
    category: 'streaks',
    tier: 'silver',
    shape: 'hex',
    material: 'silver',
    icon: 'flame',
    rule: { type: 'streak_days', min: 5 },
    isPhysical: false,
    sortOrder: 40,
  },
  {
    id: 'streak_10',
    name: '10-Day Rhythm',
    description: 'Lock in two straight workweeks without breaking the chain.',
    category: 'streaks',
    tier: 'silver',
    shape: 'hex',
    material: 'silver',
    icon: 'pullup',
    rule: { type: 'streak_days', min: 10 },
    isPhysical: false,
    sortOrder: 50,
  },
  {
    id: 'iron_month',
    name: 'Iron Month',
    description: 'Hold an unbroken 20-day streak under club rules. Unlocks a 34mm 3D-printed desk medal.',
    category: 'streaks',
    tier: 'physical',
    shape: 'hex',
    material: 'gold',
    icon: 'pullup',
    rule: { type: 'streak_days', min: 20 },
    isPhysical: true,
    sortOrder: 60,
  },
  {
    id: 'streak_50',
    name: '50-Day Legend',
    description: 'Fifty qualifying days unbroken. Elite office bar discipline.',
    category: 'streaks',
    tier: 'gold',
    shape: 'hex',
    material: 'gold',
    icon: 'crown',
    rule: { type: 'streak_days', min: 50 },
    isPhysical: false,
    sortOrder: 70,
  },

  // BeReal Time-Block & Slot Mastery (IDEA-010)
  {
    id: 'early_bird_10',
    name: 'Early Bird',
    description: 'Complete 10 Morning AM blocks before the lunch lock.',
    category: 'slots',
    tier: 'bronze',
    shape: 'squircle',
    material: 'enamel_am',
    icon: 'bolt',
    rule: { type: 'total_sessions', min: 10, slot: 'am' },
    isPhysical: false,
    sortOrder: 80,
  },
  {
    id: 'afternoon_closer_10',
    name: 'PM Closer',
    description: 'Complete 10 Afternoon PM blocks before the evening cutoff.',
    category: 'slots',
    tier: 'bronze',
    shape: 'squircle',
    material: 'enamel_pm',
    icon: 'pushup',
    rule: { type: 'total_sessions', min: 10, slot: 'pm' },
    isPhysical: false,
    sortOrder: 90,
  },
  {
    id: 'night_owl_10',
    name: 'Night Owl',
    description: 'Finish 10 Night blocks before midnight.',
    category: 'slots',
    tier: 'bronze',
    shape: 'squircle',
    material: 'enamel_night',
    icon: 'hang',
    rule: { type: 'total_sessions', min: 10, slot: 'night' },
    isPhysical: false,
    sortOrder: 100,
  },
  {
    id: 'bereal_clutch',
    name: 'BeReal Clutch',
    description: 'Beat the live time-block buzzer 5 times inside the final 15 minutes before lock.',
    category: 'slots',
    tier: 'silver',
    shape: 'squircle',
    material: 'enamel_am',
    icon: 'bolt',
    rule: { type: 'bereal_clutch', min: 5, withinMinutesOfClose: 15 },
    isPhysical: false,
    sortOrder: 110,
  },
  {
    id: 'weekend_warrior',
    name: 'Weekend Bar',
    description: 'Log 5 completed sessions on Saturdays or Sundays.',
    category: 'grit',
    tier: 'silver',
    shape: 'squircle',
    material: 'enamel_night',
    icon: 'weekend',
    rule: { type: 'weekend_sessions', min: 5 },
    isPhysical: false,
    sortOrder: 120,
  },

  // Sweeps & Grit
  {
    id: 'sweep_10',
    name: 'Sweep ×10',
    description: 'Complete 10 full 3/3 days hitting AM, PM, and Night. Unlocks a 34mm 3D-printed medal.',
    category: 'grit',
    tier: 'physical',
    shape: 'hex',
    material: 'enamel_emerald',
    icon: 'triad',
    rule: { type: 'full_sweeps', min: 10 },
    isPhysical: true,
    sortOrder: 130,
  },
  {
    id: 'perfect_week',
    name: 'Perfect Week',
    description: 'Complete all 15/15 sessions across a Monday–Friday office week.',
    category: 'grit',
    tier: 'gold',
    shape: 'hex',
    material: 'gold',
    icon: 'calendar_check',
    rule: { type: 'perfect_weeks', min: 1 },
    isPhysical: false,
    sortOrder: 140,
  },
  {
    id: 'comeback_kid',
    name: 'Comeback',
    description: 'Bounce back after 5+ missed days and chain 3 qualifying days in a row.',
    category: 'grit',
    tier: 'silver',
    shape: 'coin',
    material: 'silver',
    icon: 'comeback',
    rule: { type: 'comeback', minBreakDays: 5, returnStreakDays: 3 },
    isPhysical: false,
    sortOrder: 150,
  },

  // Volume & Custom Workout Milestones (IDEA-003)
  {
    id: 'sessions_25',
    name: 'Quarter Century',
    description: 'Log 25 completed sessions on the board.',
    category: 'volume',
    tier: 'bronze',
    shape: 'coin',
    material: 'bronze',
    icon: 'trophy',
    rule: { type: 'total_sessions', min: 25 },
    isPhysical: false,
    sortOrder: 160,
  },
  {
    id: 'century_club',
    name: 'Century Club',
    description: 'Complete 100 total sessions on the board. Unlocks a 34mm 3D-printed gold coin.',
    category: 'volume',
    tier: 'physical',
    shape: 'coin',
    material: 'gold',
    icon: 'century',
    rule: { type: 'total_sessions', min: 100 },
    isPhysical: true,
    sortOrder: 170,
  },
  {
    id: 'reps_500',
    name: '500 Reps',
    description: 'Accumulate 500 total logged reps across all rep-based club workouts.',
    category: 'volume',
    tier: 'bronze',
    shape: 'coin',
    material: 'bronze',
    icon: 'generic',
    rule: { type: 'exercise_volume', unit: 'reps', min: 500 },
    isPhysical: false,
    sortOrder: 180,
  },
  {
    id: 'holds_30m',
    name: '30m Iron Grip',
    description: 'Accumulate 30 minutes (1,800s) of timed holds across stopwatch workouts.',
    category: 'volume',
    tier: 'silver',
    shape: 'coin',
    material: 'silver',
    icon: 'hang',
    rule: { type: 'exercise_volume', unit: 'seconds', min: 1800 },
    isPhysical: false,
    sortOrder: 190,
  },
  {
    id: 'bonus_grinder',
    name: 'Overachiever',
    description: 'Go beyond the minimum workout requirement in 10 separate sessions.',
    category: 'volume',
    tier: 'silver',
    shape: 'coin',
    material: 'enamel_emerald',
    icon: 'muscleup',
    rule: { type: 'bonus_sets', min: 10 },
    isPhysical: false,
    sortOrder: 200,
  },

  // Earned Weekly Progression (IDEA-007)
  {
    id: 'first_level_up',
    name: 'Level Up',
    description: 'Earn your first Monday target increase by hitting the weekly goal.',
    category: 'progression',
    tier: 'silver',
    shape: 'squircle',
    material: 'enamel_emerald',
    icon: 'level_up',
    rule: { type: 'weekly_levelups', min: 1 },
    isPhysical: false,
    sortOrder: 210,
  },
  {
    id: 'level_up_4',
    name: 'Four-Step Climb',
    description: 'Reach earned progression Level +4 on any workout.',
    category: 'progression',
    tier: 'gold',
    shape: 'squircle',
    material: 'gold',
    icon: 'level_up',
    rule: { type: 'weekly_levelups', min: 4 },
    isPhysical: false,
    sortOrder: 220,
  },

  // Special Manual 3D-Printed Edition
  {
    id: 'founding_bar',
    name: 'Founding Bar',
    description: 'Hand-printed matte obsidian & vermilion shield awarded by the Club Admin.',
    category: 'special',
    tier: 'physical',
    shape: 'shield',
    material: 'pla_obsidian',
    icon: 'star_bar',
    rule: { type: 'manual' },
    isPhysical: true,
    sortOrder: 5,
  },
];

function isWeekendDateKey(dateKey: string): boolean {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

function getEffectiveRequired(activeCount: number, configured: number): number {
  if (activeCount <= 0) return 0;
  return Math.min(Math.max(1, Math.round(configured || DEFAULT_REQUIRED_EXERCISES)), activeCount);
}

function countCompletedExercisesInSlot(
  session: SessionLog | undefined,
  activeExerciseIds: Set<string>,
): number {
  if (!session) return 0;
  let count = 0;
  for (const [exId, entry] of Object.entries(session.exercises)) {
    if (entry?.completed && (activeExerciseIds.size === 0 || activeExerciseIds.has(exId))) {
      count += 1;
    }
  }
  return count;
}

function isSlotDone(
  session: SessionLog | undefined,
  activeExerciseIds: Set<string>,
  requiredCount: number,
): boolean {
  if (requiredCount <= 0) return false;
  return countCompletedExercisesInSlot(session, activeExerciseIds) >= requiredCount;
}

function dayQualifiesForStreak(
  day: DayLog | undefined,
  activeExerciseIds: Set<string>,
  requiredCount: number,
  streakRule: ClubSettingsRecord['streakRule'],
): boolean {
  if (!day) return false;
  let doneSlots = 0;
  for (const slot of SESSION_PERIODS) {
    if (isSlotDone(day[slot], activeExerciseIds, requiredCount)) doneSlots += 1;
  }
  if (streakRule === 'full') return doneSlots === 3;
  if (streakRule === 'two') return doneSlots >= 2;
  return doneSlots >= 1;
}

/**
 * Evaluates a single declarative BadgeRule against a user's full log history,
 * active exercise catalog, progression state, and club settings.
 */
export function evaluateUserBadgeRule(
  rule: BadgeRule,
  user: PublicUser,
  userLogs: Record<string, DayLog>,
  exercises: ExerciseDefinition[],
  settings: ClubSettingsRecord,
  todayKey: string,
): RuleEvaluationResult {
  if (rule.type === 'manual') {
    return { qualified: false, current: 0, target: 1, achievedDateKey: null };
  }

  const activeExercises = exercises.filter((e) => e.active);
  const activeIds = new Set(activeExercises.map((e) => e.id));
  const exById = new Map(exercises.map((e) => [e.id, e]));
  const requiredCount = getEffectiveRequired(
    activeExercises.length,
    settings.requiredExercisesPerSession,
  );
  const sortedDates = Object.keys(userLogs)
    .filter((k) => k <= todayKey)
    .sort();

  switch (rule.type) {
    case 'total_sessions': {
      let count = 0;
      let achieved: string | null = null;
      const slots: readonly SessionPeriod[] = rule.slot ? [rule.slot] : SESSION_PERIODS;
      for (const dateKey of sortedDates) {
        const day = userLogs[dateKey];
        for (const slot of slots) {
          if (isSlotDone(day[slot], activeIds, requiredCount)) {
            count += 1;
            if (achieved === null && count >= rule.min) achieved = dateKey;
          }
        }
      }
      return { qualified: count >= rule.min, current: count, target: rule.min, achievedDateKey: achieved };
    }

    case 'full_sweeps': {
      let count = 0;
      let achieved: string | null = null;
      for (const dateKey of sortedDates) {
        const day = userLogs[dateKey];
        if (
          isSlotDone(day.am, activeIds, requiredCount) &&
          isSlotDone(day.pm, activeIds, requiredCount) &&
          isSlotDone(day.night, activeIds, requiredCount)
        ) {
          count += 1;
          if (achieved === null && count >= rule.min) achieved = dateKey;
        }
      }
      return { qualified: count >= rule.min, current: count, target: rule.min, achievedDateKey: achieved };
    }

    case 'weekend_sessions': {
      let count = 0;
      let achieved: string | null = null;
      for (const dateKey of sortedDates) {
        if (!isWeekendDateKey(dateKey)) continue;
        const day = userLogs[dateKey];
        for (const slot of SESSION_PERIODS) {
          if (isSlotDone(day[slot], activeIds, requiredCount)) {
            count += 1;
            if (achieved === null && count >= rule.min) achieved = dateKey;
          }
        }
      }
      return { qualified: count >= rule.min, current: count, target: rule.min, achievedDateKey: achieved };
    }

    case 'bonus_sets': {
      let count = 0;
      let achieved: string | null = null;
      for (const dateKey of sortedDates) {
        const day = userLogs[dateKey];
        for (const slot of SESSION_PERIODS) {
          const done = countCompletedExercisesInSlot(day[slot], activeIds);
          if (requiredCount > 0 && done > requiredCount) {
            count += 1;
            if (achieved === null && count >= rule.min) achieved = dateKey;
          }
        }
      }
      return { qualified: count >= rule.min, current: count, target: rule.min, achievedDateKey: achieved };
    }

    case 'exercise_volume': {
      let total = 0;
      let achieved: string | null = null;
      for (const dateKey of sortedDates) {
        const day = userLogs[dateKey];
        for (const slot of SESSION_PERIODS) {
          for (const [exId, entry] of Object.entries(day[slot].exercises)) {
            if (!entry?.completed) continue;
            if (rule.exerciseId && exId !== rule.exerciseId) continue;
            const ex = exById.get(exId);
            if (rule.unit && ex?.unit !== rule.unit) continue;
            total += Math.max(0, entry.target || 0);
            if (achieved === null && total >= rule.min) achieved = dateKey;
          }
        }
      }
      return { qualified: total >= rule.min, current: total, target: rule.min, achievedDateKey: achieved };
    }

    case 'bereal_clutch': {
      let count = 0;
      let achieved: string | null = null;
      for (const dateKey of sortedDates) {
        const day = userLogs[dateKey];
        for (const slot of SESSION_PERIODS) {
          const session = day[slot];
          if (!isSlotDone(session, activeIds, requiredCount)) continue;
          const completedAt = session.completedAt;
          if (!completedAt) continue;
          const dt = new Date(completedAt);
          if (Number.isNaN(dt.getTime())) continue;
          const clock = getClockInTimezone(dt, settings.clubTimezone);
          if (clock.dateKey !== dateKey) continue;
          const win = settings.sessionWindows[slot];
          const startMin = parseTimeToMinutes(win.start, false);
          const endMin = parseTimeToMinutes(win.end, true);
          if (startMin === null || endMin === null) continue;
          const remainingMin = endMin - clock.minutesSinceMidnight;
          if (
            clock.minutesSinceMidnight >= startMin &&
            remainingMin > 0 &&
            remainingMin <= rule.withinMinutesOfClose
          ) {
            count += 1;
            if (achieved === null && count >= rule.min) achieved = dateKey;
          }
        }
      }
      return { qualified: count >= rule.min, current: count, target: rule.min, achievedDateKey: achieved };
    }

    case 'date_range_sessions': {
      let count = 0;
      let achieved: string | null = null;
      for (const dateKey of sortedDates) {
        if (dateKey < rule.startDate || dateKey > rule.endDate) continue;
        const day = userLogs[dateKey];
        for (const slot of SESSION_PERIODS) {
          if (isSlotDone(day[slot], activeIds, requiredCount)) {
            count += 1;
            if (achieved === null && count >= rule.min) achieved = dateKey;
          }
        }
      }
      return { qualified: count >= rule.min, current: count, target: rule.min, achievedDateKey: achieved };
    }

    case 'perfect_weeks': {
      const weekFullDays = new Map<string, { count: number; lastDate: string }>();
      for (const dateKey of sortedDates) {
        if (isWeekendDateKey(dateKey)) continue;
        const day = userLogs[dateKey];
        if (
          isSlotDone(day.am, activeIds, requiredCount) &&
          isSlotDone(day.pm, activeIds, requiredCount) &&
          isSlotDone(day.night, activeIds, requiredCount)
        ) {
          const mon = getStartOfWeekKey(dateKey);
          const cur = weekFullDays.get(mon) ?? { count: 0, lastDate: dateKey };
          cur.count += 1;
          cur.lastDate = dateKey;
          weekFullDays.set(mon, cur);
        }
      }
      const perfectEntries = Array.from(weekFullDays.entries())
        .filter(([, info]) => info.count >= 5)
        .sort(([a], [b]) => a.localeCompare(b));
      const count = perfectEntries.length;
      const achieved = count >= rule.min ? (perfectEntries[rule.min - 1]?.[1].lastDate ?? null) : null;
      return { qualified: count >= rule.min, current: count, target: rule.min, achievedDateKey: achieved };
    }

    case 'streak_days': {
      if (sortedDates.length === 0) {
        return { qualified: false, current: 0, target: rule.min, achievedDateKey: null };
      }
      let best = 0;
      let run = 0;
      let achieved: string | null = null;
      let scan = sortedDates[0];
      while (scan <= todayKey) {
        const qualifies = dayQualifiesForStreak(
          userLogs[scan],
          activeIds,
          requiredCount,
          settings.streakRule,
        );
        const required = settings.schedule === 'everyday' || !isWeekendDateKey(scan);
        if (qualifies) {
          run += 1;
          if (run > best) best = run;
          if (achieved === null && run >= rule.min) achieved = scan;
        } else if (required) {
          run = 0;
        }
        scan = shiftDateKey(scan, 1);
      }
      return { qualified: best >= rule.min, current: best, target: rule.min, achievedDateKey: achieved };
    }

    case 'comeback': {
      if (sortedDates.length === 0) {
        return { qualified: false, current: 0, target: rule.returnStreakDays, achievedDateKey: null };
      }
      let hadPriorActivity = false;
      let missDays = 0;
      let eligibleForComeback = false;
      let comebackRun = 0;
      let bestComebackRun = 0;
      let achieved: string | null = null;

      let scan = sortedDates[0];
      while (scan <= todayKey) {
        const qualifies = dayQualifiesForStreak(
          userLogs[scan],
          activeIds,
          requiredCount,
          settings.streakRule,
        );
        const required = settings.schedule === 'everyday' || !isWeekendDateKey(scan);

        if (qualifies) {
          if (hadPriorActivity && missDays >= rule.minBreakDays) {
            eligibleForComeback = true;
          }
          hadPriorActivity = true;
          missDays = 0;
          if (eligibleForComeback) {
            comebackRun += 1;
            if (comebackRun > bestComebackRun) bestComebackRun = comebackRun;
            if (achieved === null && comebackRun >= rule.returnStreakDays) {
              achieved = scan;
            }
          }
        } else if (hadPriorActivity) {
          if (required) {
            comebackRun = 0;
            eligibleForComeback = false;
          }
          missDays += 1;
        }
        scan = shiftDateKey(scan, 1);
      }

      return {
        qualified: bestComebackRun >= rule.returnStreakDays,
        current: Math.min(bestComebackRun, rule.returnStreakDays),
        target: rule.returnStreakDays,
        achievedDateKey: achieved,
      };
    }

    case 'weekly_levelups': {
      let maxLevel = 0;
      let achieved: string | null = null;
      for (const target of Object.values(user.targets)) {
        const lvl = Math.max(0, Number(target.currentLevel ?? 0));
        if (lvl > maxLevel) {
          maxLevel = lvl;
          if (lvl >= rule.min) {
            achieved = target.lastLeveledUpWeek ?? todayKey;
          }
        }
      }
      return {
        qualified: maxLevel >= rule.min,
        current: maxLevel,
        target: rule.min,
        achievedDateKey: achieved,
      };
    }
  }
}
