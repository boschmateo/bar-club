export type SessionPeriod = 'am' | 'pm';

export type ExerciseKey = 'pullUps' | 'hang' | 'pushUps';

export type StreakSchedule = 'weekdays' | 'everyday';

export type StreakRule = 'full' | 'any';

export type AppView = 'board' | 'matrix' | 'leaderboard' | 'account';

export type LeaderboardPeriod = 'week' | 'month' | 'all';

export interface SessionLog {
  pullUps: boolean;
  hang: boolean;
  pushUps: boolean;
  completedAt?: string;
}

export interface DayLog {
  am: SessionLog;
  pm: SessionLog;
}

export interface Member {
  id: string;
  username: string;
  name: string;
  role: string;
  color: string;
  isAdmin: boolean;
  joinedAt: string; // YYYY-MM-DD
}

export interface RoutineTargets {
  pullUps: number;
  hangSeconds: number;
  pushUps: number;
}

export interface ClubSettings {
  schedule: StreakSchedule;
  streakRule: StreakRule;
  targets: RoutineTargets;
  hasInviteCode?: boolean;
  inviteCode?: string;
}

export interface AppState {
  version: 2;
  clubName: string;
  updatedAt: string;
  settings: ClubSettings;
  members: Member[];
  /** logs[memberId][YYYY-MM-DD] */
  logs: Record<string, Record<string, DayLog>>;
  currentUser: Member | null;
}

export interface MemberStats {
  member: Member;
  currentStreak: number;
  bestStreak: number;
  qualifiedToday: boolean;
  streakAtRiskToday: boolean;
  todayAmDone: boolean;
  todayPmDone: boolean;
  todayAmPartial: number;
  todayPmPartial: number;
  totalSessions: number;
  amSessions: number;
  pmSessions: number;
  fullDays: number;
  activeDays: number;
  requiredDaysInPeriod: number;
  consistencyPct: number;
  pullUps: number;
  hangSeconds: number;
  pushUps: number;
  recentFive: Array<{
    dateKey: string;
    amDone: boolean;
    pmDone: boolean;
    amPartial: number;
    pmPartial: number;
    isWeekend: boolean;
  }>;
}

export interface TeamTotals {
  totalSessions: number;
  fullDays: number;
  pullUps: number;
  hangSeconds: number;
  pushUps: number;
  todayAmCount: number;
  todayPmCount: number;
  todayFullCount: number;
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
