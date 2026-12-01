export type SessionPeriod = 'am' | 'pm' | 'night';

export const SESSION_PERIODS: readonly SessionPeriod[] = ['am', 'pm', 'night'];

export interface SessionWindow {
  start: string; // HH:MM (00:00..23:59)
  end: string; // HH:MM (00:01..24:00)
}

export type SessionWindows = Record<SessionPeriod, SessionWindow>;

export type SlotWindowStatus = 'closed' | 'open' | 'upcoming';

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

export const EXTRA_BADGE_ICONS = [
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

export const BADGE_ICON_KINDS = [...EXERCISE_ICON_KINDS, ...EXTRA_BADGE_ICONS] as const;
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

export interface BadgeDefinition {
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

export interface UserBadge {
  userId: string;
  badgeId: string;
  editionNumber: number;
  unlockedAt: string;
  grantedBy: string | null;
  dedication: string;
  physicalStatus: PhysicalBadgeStatus;
  physicalUpdatedAt: string | null;
}

export type AppView = 'board' | 'matrix' | 'leaderboard' | 'account';

export type LeaderboardPeriod = 'week' | 'month' | 'all';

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

export type ProgressionAction = 'hold_last' | 'hold_current' | 'step_back' | 'resume';

export interface UserExerciseTarget {
  baseline: number;
  startedAt: string; // YYYY-MM-DD
  currentLevel?: number;
  earnedIncrement?: number;
  holdProgression?: boolean;
  lastEvaluatedWeek?: string; // YYYY-MM-DD (Monday)
  lastLeveledUpWeek?: string | null; // YYYY-MM-DD (Monday) or null
  lastCompletedTarget?: number | null;
  previousWeekCompletedTarget?: number | null;
}

export interface ExerciseStepBackPreview {
  exerciseId: string;
  exerciseName: string;
  unit: ExerciseUnit;
  currentTarget: number;
  holdTarget: number;
  willStepBack: boolean;
}

export interface WeeklyLevelUpItem {
  exercise: ExerciseDefinition;
  previousTarget: number;
  newTarget: number;
  delta: number;
  level: number;
}

export interface WeeklyProgressionStatus {
  weekMondayKey: string;
  weekSundayKey: string;
  nextMondayKey: string;
  qualifyingDays: number;
  requiredDays: number;
  remainingDays: number;
  unlocked: boolean;
  canStillUnlockThisWeek: boolean;
  leveledUpThisWeek: boolean;
  allHolding: boolean;
  someHolding: boolean;
  holdingCount: number;
  progressingCount: number;
  hasStepBackTarget: boolean;
  stepBackPreviews: ExerciseStepBackPreview[];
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

export interface Member {
  id: string;
  username: string;
  name: string;
  role: string;
  color: string;
  isAdmin: boolean;
  joinedAt: string; // YYYY-MM-DD
  targets: Record<string, UserExerciseTarget>;
  hiddenExerciseIds?: string[];
  pinnedBadgeId?: string | null;
}

export interface ClubSettings {
  schedule: StreakSchedule;
  streakRule: StreakRule;
  requiredExercisesPerSession?: number;
  weeklyProgressionMinDays?: number;
  clubTimezone?: string;
  sessionWindows?: SessionWindows;
  hasInviteCode?: boolean;
  inviteCode?: string;
}

export interface AppState {
  version: 3;
  clubName: string;
  updatedAt: string;
  serverNow?: string;
  settings: ClubSettings;
  exercises: ExerciseDefinition[];
  members: Member[];
  /** logs[memberId][YYYY-MM-DD] */
  logs: Record<string, Record<string, DayLog>>;
  badges?: BadgeDefinition[];
  userBadges?: UserBadge[];
  currentUser: Member | null;
}

export interface SlotStatus {
  done: boolean;
  completedCount: number;
  requiredCount: number;
  totalCount: number;
  bonusCount: number;
}

export interface MemberStats {
  member: Member;
  currentStreak: number;
  bestStreak: number;
  qualifiedToday: boolean;
  streakAtRiskToday: boolean;
  todaySlots: Record<SessionPeriod, SlotStatus>;
  totalSessions: number;
  amSessions: number;
  pmSessions: number;
  nightSessions: number;
  fullDays: number;
  activeDays: number;
  requiredDaysInPeriod: number;
  consistencyPct: number;
  /** exerciseTotals[exerciseId] = total reps or total seconds logged in period */
  exerciseTotals: Record<string, number>;
  recentFive: Array<{
    dateKey: string;
    slots: Record<SessionPeriod, SlotStatus>;
    isWeekend: boolean;
  }>;
}

export interface TeamTotals {
  totalSessions: number;
  fullDays: number;
  exerciseTotals: Record<string, number>;
  todayAmCount: number;
  todayPmCount: number;
  todayNightCount: number;
  todayFullCount: number;
}

export interface ReminderPreferences {
  enabled: boolean;
  timezone: string;
  amEnabled: boolean;
  amTime: string;
  pmEnabled: boolean;
  pmTime: string;
  nightEnabled: boolean;
  nightTime: string;
  weekdaysOnly: boolean;
}

export interface PushSubscriptionSummary {
  endpoint: string;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt: string;
}

export interface PushStatusResponse {
  supported: boolean;
  vapidPublicKey: string | null;
  preferences: ReminderPreferences;
  subscriptions: PushSubscriptionSummary[];
}

export const MEMBER_PALETTE = [
  '#1D5CE0', // Signal Cobalt
  '#D94B1F', // Track Vermilion
  '#147D55', // Court Emerald
  '#7C3AED', // Relay Violet
  '#B45309', // Chalk Ochre
  '#0E7490', // Pool Slate
  '#BE123C', // Sprint Crimson
  '#374151', // Iron Graphite
];
