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
