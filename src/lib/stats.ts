import type {
  AppState,
  ClubSettings,
  DayLog,
  ExerciseDefinition,
  ExerciseStepBackPreview,
  ExerciseUnit,
  LeaderboardPeriod,
  Member,
  MemberStats,
  SessionLog,
  SessionPeriod,
  SlotStatus,
  StreakRule,
  StreakSchedule,
  TeamTotals,
  WeeklyLevelUpItem,
  WeeklyProgressionStatus,
} from '../types';
import { SESSION_PERIODS } from '../types';
import {
  addDays,
  formatDuration,
  getDateRangeKeys,
  getRecentWorkdays,
  getStartOfMonthKey,
  getStartOfWeekKey,
  isWeekendKey,
  parseDateKey,
} from './dates';

export function createEmptySession(): SessionLog {
  return { exercises: {} };
}

export function createEmptyDayLog(): DayLog {
  return {
    am: createEmptySession(),
    pm: createEmptySession(),
    night: createEmptySession(),
  };
}

export function getDayLog(
  logs: AppState['logs'],
  memberId: string,
  dateKey: string,
): DayLog {
  return logs[memberId]?.[dateKey] ?? createEmptyDayLog();
}

export function getActiveExercises(exercises: ExerciseDefinition[]): ExerciseDefinition[] {
  return exercises.filter((e) => e.active);
}

export function getWeeksElapsed(startedAt: string, dateKey: string): number {
  const startMon = getStartOfWeekKey(startedAt);
  const targetMon = getStartOfWeekKey(dateKey);
  const [sy, sm, sd] = startMon.split('-').map(Number);
  const [ty, tm, td] = targetMon.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const diffDays = Math.round((targetMs - startMs) / 86_400_000);
  return Math.max(0, Math.floor(diffDays / 7));
}

export const DEFAULT_WEEKLY_PROGRESSION_DAYS = 3;
export const MIN_WEEKLY_PROGRESSION_DAYS = 1;
export const MAX_WEEKLY_PROGRESSION_DAYS = 7;

export function getEffectiveWeeklyProgressionDays(
  weeklyProgressionMinDays = DEFAULT_WEEKLY_PROGRESSION_DAYS,
): number {
  const raw = Number.isFinite(weeklyProgressionMinDays)
    ? Math.round(weeklyProgressionMinDays)
    : DEFAULT_WEEKLY_PROGRESSION_DAYS;
  return Math.max(MIN_WEEKLY_PROGRESSION_DAYS, Math.min(MAX_WEEKLY_PROGRESSION_DAYS, raw));
}

export function getUserExerciseTarget(
  member: Member | null,
  exercise: ExerciseDefinition,
  dateKey: string,
): {
  target: number;
  baseline: number;
  weekNumber: number;
  level: number;
  earnedIncrement: number;
  isHolding: boolean;
  leveledUpThisWeek: boolean;
  lastCompletedTarget: number | null;
  previousWeekCompletedTarget: number | null;
} {
  const userTarget = member?.targets?.[exercise.id];
  const baseline = userTarget?.baseline ?? exercise.defaultBaseline;
  const startedAt = userTarget?.startedAt ?? member?.joinedAt ?? dateKey;
  const weeks = getWeeksElapsed(startedAt, dateKey);
  const earnedIncrement =
    typeof userTarget?.earnedIncrement === 'number' && Number.isFinite(userTarget.earnedIncrement)
      ? Math.max(0, Math.round(userTarget.earnedIncrement))
      : typeof userTarget?.currentLevel === 'number' && Number.isFinite(userTarget.currentLevel)
        ? Math.max(0, Math.round(userTarget.currentLevel)) * Math.max(0, exercise.weeklyIncrement)
        : 0;
  const level =
    typeof userTarget?.currentLevel === 'number' && Number.isFinite(userTarget.currentLevel)
      ? Math.max(0, Math.round(userTarget.currentLevel))
      : exercise.weeklyIncrement > 0
        ? Math.max(0, Math.round(earnedIncrement / exercise.weeklyIncrement))
        : 0;
  const currentWeekMon = getStartOfWeekKey(dateKey);
  const leveledUpThisWeek = Boolean(
    userTarget?.lastLeveledUpWeek && userTarget.lastLeveledUpWeek === currentWeekMon,
  );
  return {
    target: Math.max(1, baseline + earnedIncrement),
    baseline,
    weekNumber: weeks + 1,
    level,
    earnedIncrement,
    isHolding: Boolean(userTarget?.holdProgression),
    leveledUpThisWeek,
    lastCompletedTarget: userTarget?.lastCompletedTarget ?? null,
    previousWeekCompletedTarget: userTarget?.previousWeekCompletedTarget ?? null,
  };
}

/**
 * Mirrors server `resolveHoldLastState()` identically so UI buttons can show
 * the exact target a user will step back to (or stay at) when tapping
 * "Stay at last numbers".
 */
export function resolveHoldLastTarget(
  member: Member | null,
  exercise: ExerciseDefinition,
  todayKey: string,
): { currentTarget: number; holdTarget: number; willStepBack: boolean } {
  const info = getUserExerciseTarget(member, exercise, todayKey);
  let holdTarget = info.target;

  if (info.earnedIncrement > 0) {
    if (
      info.previousWeekCompletedTarget !== null &&
      info.previousWeekCompletedTarget > 0 &&
      info.previousWeekCompletedTarget < info.target
    ) {
      holdTarget = Math.max(info.baseline, info.previousWeekCompletedTarget);
    } else if (
      info.lastCompletedTarget !== null &&
      info.lastCompletedTarget > 0 &&
      info.lastCompletedTarget < info.target
    ) {
      holdTarget = Math.max(info.baseline, info.lastCompletedTarget);
    } else if (info.leveledUpThisWeek && exercise.weeklyIncrement > 0) {
      holdTarget = Math.max(info.baseline, info.target - exercise.weeklyIncrement);
    }
  }

  return {
    currentTarget: info.target,
    holdTarget,
    willStepBack: holdTarget < info.target,
  };
}

export function formatExerciseAmount(value: number, unit: ExerciseUnit): string {
  return unit === 'seconds' ? `${value}s` : `${value}×`;
}

export function formatExerciseTotal(value: number, unit: ExerciseUnit): string {
  return unit === 'seconds' ? formatDuration(value) : value.toLocaleString();
}

export function formatWeeklyIncrement(increment: number, unit: ExerciseUnit): string {
  if (increment <= 0) return 'Flat';
  return unit === 'seconds' ? `+${increment}s/wk` : `+${increment}/wk`;
}

export const DEFAULT_REQUIRED_EXERCISES = 3;
export const MIN_REQUIRED_EXERCISES = 1;
export const MAX_REQUIRED_EXERCISES = 20;

export function getEffectiveRequiredCount(
  activeExerciseCount: number,
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
): number {
  if (activeExerciseCount <= 0) return 0;
  const raw = Number.isFinite(requiredExercisesPerSession)
    ? Math.round(requiredExercisesPerSession)
    : DEFAULT_REQUIRED_EXERCISES;
  const clamped = Math.max(MIN_REQUIRED_EXERCISES, Math.min(MAX_REQUIRED_EXERCISES, raw));
  return Math.min(clamped, activeExerciseCount);
}

export function getSlotStatus(
  session: SessionLog | undefined,
  activeExercises: ExerciseDefinition[],
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
): SlotStatus {
  const totalCount = activeExercises.length;
  const requiredCount = getEffectiveRequiredCount(totalCount, requiredExercisesPerSession);
  if (!session || totalCount === 0 || requiredCount === 0) {
    return { done: false, completedCount: 0, requiredCount, totalCount, bonusCount: 0 };
  }
  let completedCount = 0;
  for (const ex of activeExercises) {
    if (session.exercises[ex.id]?.completed) {
      completedCount += 1;
    }
  }
  const done = completedCount >= requiredCount;
  return {
    done,
    completedCount,
    requiredCount,
    totalCount,
    bonusCount: done ? Math.max(0, completedCount - requiredCount) : 0,
  };
}

/**
 * Resolves the active exercises shown on a user's personal board after applying
 * their hidden preferences. Guarantees at least effectiveRequired active
 * workouts stay visible even if the admin archives a workout or raises the
 * club's minimum requirement.
 */
export function getVisibleExercisesForUser(
  activeExercises: ExerciseDefinition[],
  hiddenExerciseIds: readonly string[] | undefined,
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
): ExerciseDefinition[] {
  if (activeExercises.length === 0) return [];
  const hiddenSet = new Set(hiddenExerciseIds ?? []);
  if (hiddenSet.size === 0) return activeExercises;

  const effectiveRequired = getEffectiveRequiredCount(
    activeExercises.length,
    requiredExercisesPerSession,
  );
  const visible = activeExercises.filter((ex) => !hiddenSet.has(ex.id));

  if (visible.length < effectiveRequired) {
    const missing = effectiveRequired - visible.length;
    const backfill = activeExercises.filter((ex) => hiddenSet.has(ex.id)).slice(0, missing);
    const ids = new Set([...visible.map((e) => e.id), ...backfill.map((e) => e.id)]);
    return activeExercises.filter((ex) => ids.has(ex.id));
  }

  return visible;
}

/**
 * Picks the exact unchecked exercises to mark completed when a user taps the
 * slot's quick-complete button. When activeExercises.length > requiredCount,
 * this checks only enough top active (visible) exercises to meet requiredCount
 * rather than silently marking every exercise in a large catalog.
 */
export function selectExercisesToCompleteSlot(
  session: SessionLog | undefined,
  activeExercises: ExerciseDefinition[],
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
  preferredVisibleExercises?: ExerciseDefinition[],
): ExerciseDefinition[] {
  const status = getSlotStatus(session, activeExercises, requiredExercisesPerSession);
  if (status.done) return [];
  const needed = Math.max(0, status.requiredCount - status.completedCount);
  if (needed === 0) return [];

  const pool =
    preferredVisibleExercises && preferredVisibleExercises.length > 0
      ? preferredVisibleExercises
      : activeExercises;
  const uncheckedPreferred = pool.filter((ex) => !session?.exercises[ex.id]?.completed);
  if (uncheckedPreferred.length >= needed) {
    return uncheckedPreferred.slice(0, needed);
  }
  const pickedIds = new Set(uncheckedPreferred.map((ex) => ex.id));
  const fallback = activeExercises.filter(
    (ex) => !pickedIds.has(ex.id) && !session?.exercises[ex.id]?.completed,
  );
  return [...uncheckedPreferred, ...fallback].slice(0, needed);
}

export function isSessionComplete(
  session: SessionLog | undefined,
  activeExercises: ExerciseDefinition[],
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
): boolean {
  return getSlotStatus(session, activeExercises, requiredExercisesPerSession).done;
}

export function getCompletedSessionsForDay(
  day: DayLog | undefined,
  activeExercises: ExerciseDefinition[],
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
): number {
  if (!day) return 0;
  let count = 0;
  for (const slot of SESSION_PERIODS) {
    if (isSessionComplete(day[slot], activeExercises, requiredExercisesPerSession)) count += 1;
  }
  return count;
}

export function isRequiredDay(dateKey: string, schedule: StreakSchedule): boolean {
  if (schedule === 'everyday') return true;
  return !isWeekendKey(dateKey);
}

export function doesDayQualifyForStreak(
  day: DayLog | undefined,
  activeExercises: ExerciseDefinition[],
  rule: StreakRule,
  requiredExercisesPerSession = DEFAULT_REQUIRED_EXERCISES,
): boolean {
  if (!day) return false;
  const completed = getCompletedSessionsForDay(day, activeExercises, requiredExercisesPerSession);
  if (rule === 'full') return completed === 3;
  if (rule === 'two') return completed >= 2;
  return completed >= 1;
}

export function countQualifyingDaysInWeek(
  memberLogs: Record<string, DayLog> | undefined,
  activeExercises: ExerciseDefinition[],
  weekMondayKey: string,
  settings: ClubSettings,
  upToDateKey?: string,
): number {
  if (!memberLogs || activeExercises.length === 0) return 0;
  const requiredPerSession = settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES;
  let qualifyingDays = 0;
  for (let offset = 0; offset < 7; offset++) {
    const dayKey = addDays(weekMondayKey, offset);
    if (upToDateKey && dayKey > upToDateKey) break;
    if (
      doesDayQualifyForStreak(
        memberLogs[dayKey],
        activeExercises,
        settings.streakRule,
        requiredPerSession,
      )
    ) {
      qualifyingDays += 1;
    }
  }
  return qualifyingDays;
}

export function computeWeeklyProgressionStatus(
  member: Member,
  exercises: ExerciseDefinition[],
  memberLogs: Record<string, DayLog> | undefined,
  todayKey: string,
  settings: ClubSettings,
): WeeklyProgressionStatus {
  const activeExercises = getActiveExercises(exercises);
  const weekMondayKey = getStartOfWeekKey(todayKey);
  const weekSundayKey = addDays(weekMondayKey, 6);
  const nextMondayKey = addDays(weekMondayKey, 7);
  const requiredDays = getEffectiveWeeklyProgressionDays(settings.weeklyProgressionMinDays);
  const requiredPerSession = settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES;

  const qualifyingDays = countQualifyingDaysInWeek(
    memberLogs,
    activeExercises,
    weekMondayKey,
    settings,
    todayKey,
  );
  const remainingDays = Math.max(0, requiredDays - qualifyingDays);
  const unlocked = qualifyingDays >= requiredDays;

  // Count how many days remain in this Mon..Sun week that haven't qualified yet (including today if not yet qualified)
  let remainingOpportunityDays = 0;
  for (let offset = 0; offset < 7; offset++) {
    const dayKey = addDays(weekMondayKey, offset);
    if (dayKey < todayKey) continue;
    if (dayKey === todayKey) {
      const todayDone = doesDayQualifyForStreak(
        memberLogs?.[todayKey],
        activeExercises,
        settings.streakRule,
        requiredPerSession,
      );
      if (!todayDone) remainingOpportunityDays += 1;
    } else {
      remainingOpportunityDays += 1;
    }
  }
  const canStillUnlockThisWeek = unlocked || qualifyingDays + remainingOpportunityDays >= requiredDays;

  const progressingExercises = activeExercises.filter((ex) => {
    const info = getUserExerciseTarget(member, ex, todayKey);
    return ex.weeklyIncrement > 0 || info.earnedIncrement > 0 || info.isHolding;
  });

  let holdingCount = 0;
  let leveledUpThisWeek = false;
  const stepBackPreviews: ExerciseStepBackPreview[] = [];

  for (const ex of progressingExercises) {
    const info = getUserExerciseTarget(member, ex, todayKey);
    if (info.isHolding) holdingCount += 1;
    if (info.leveledUpThisWeek && !info.isHolding) leveledUpThisWeek = true;
    const resolved = resolveHoldLastTarget(member, ex, todayKey);
    stepBackPreviews.push({
      exerciseId: ex.id,
      exerciseName: ex.name,
      unit: ex.unit,
      currentTarget: resolved.currentTarget,
      holdTarget: resolved.holdTarget,
      willStepBack: resolved.willStepBack,
    });
  }

  const progressingCount = progressingExercises.length;
  const allHolding = progressingCount > 0 && holdingCount === progressingCount;
  const someHolding = holdingCount > 0;
  const hasStepBackTarget = stepBackPreviews.some((p) => p.willStepBack);

  return {
    weekMondayKey,
    weekSundayKey,
    nextMondayKey,
    qualifyingDays,
    requiredDays,
    remainingDays,
    unlocked,
    canStillUnlockThisWeek,
    leveledUpThisWeek,
    allHolding,
    someHolding,
    holdingCount,
    progressingCount,
    hasStepBackTarget,
    stepBackPreviews,
  };
}

/**
 * Returns the active exercises that earned a Monday level-up in `todayKey`'s week
 * (excluding held or flat exercises), along with their previous and new targets.
 */
export function getWeeklyLevelUpItems(
  member: Member | null,
  exercises: ExerciseDefinition[],
  todayKey: string,
): WeeklyLevelUpItem[] {
  if (!member) return [];
  const activeExercises = getActiveExercises(exercises);
  const items: WeeklyLevelUpItem[] = [];

  for (const exercise of activeExercises) {
    if (exercise.weeklyIncrement <= 0) continue;
    const info = getUserExerciseTarget(member, exercise, todayKey);
    if (info.isHolding || !info.leveledUpThisWeek) continue;
    const previousTarget = Math.max(info.baseline, info.target - exercise.weeklyIncrement);
    const delta = info.target - previousTarget;
    if (delta <= 0) continue;
    items.push({
      exercise,
      previousTarget,
      newTarget: info.target,
      delta,
      level: info.level,
    });
  }

  return items;
}

export function computeStreaks(
  memberLogs: Record<string, DayLog> | undefined,
  activeExercises: ExerciseDefinition[],
  todayKey: string,
  settings: ClubSettings,
): {
  currentStreak: number;
  bestStreak: number;
  qualifiedToday: boolean;
  streakAtRiskToday: boolean;
} {
  const logs = memberLogs ?? {};
  const requiredPerSession = settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES;
  const qualifiedToday = doesDayQualifyForStreak(
    logs[todayKey],
    activeExercises,
    settings.streakRule,
    requiredPerSession,
  );

  let currentStreak = qualifiedToday ? 1 : 0;
  let cursor = addDays(todayKey, -1);

  for (let steps = 0; steps < 730; steps++) {
    const qualifies = doesDayQualifyForStreak(
      logs[cursor],
      activeExercises,
      settings.streakRule,
      requiredPerSession,
    );
    if (qualifies) {
      currentStreak += 1;
    } else if (isRequiredDay(cursor, settings.schedule)) {
      break;
    }
    cursor = addDays(cursor, -1);
  }

  const streakAtRiskToday =
    !qualifiedToday && currentStreak > 0 && isRequiredDay(todayKey, settings.schedule);

  const dateKeys = Object.keys(logs)
    .filter((k) => k <= todayKey)
    .sort();

  let bestStreak = currentStreak;
  if (dateKeys.length > 0) {
    let run = 0;
    let scan = dateKeys[0];
    while (scan <= todayKey) {
      if (
        doesDayQualifyForStreak(
          logs[scan],
          activeExercises,
          settings.streakRule,
          requiredPerSession,
        )
      ) {
        run += 1;
        if (run > bestStreak) bestStreak = run;
      } else if (isRequiredDay(scan, settings.schedule)) {
        run = 0;
      }
      scan = addDays(scan, 1);
    }
  }

  return {
    currentStreak,
    bestStreak,
    qualifiedToday,
    streakAtRiskToday,
  };
}

export function getPeriodStartKey(
  period: LeaderboardPeriod,
  todayKey: string,
  earliestMemberDate?: string,
): string {
  if (period === 'week') return getStartOfWeekKey(todayKey);
  if (period === 'month') {
    const parsed = parseDateKey(todayKey);
    return getStartOfMonthKey(parsed.getFullYear(), parsed.getMonth());
  }
  return earliestMemberDate && earliestMemberDate <= todayKey ? earliestMemberDate : todayKey;
}

export function computeMemberStats(
  member: Member,
  exercises: ExerciseDefinition[],
  logs: AppState['logs'],
  todayKey: string,
  settings: ClubSettings,
  period: LeaderboardPeriod = 'month',
): MemberStats {
  const activeExercises = getActiveExercises(exercises);
  const requiredPerSession = settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES;
  const memberLogs = logs[member.id] ?? {};
  const { currentStreak, bestStreak, qualifiedToday, streakAtRiskToday } = computeStreaks(
    memberLogs,
    activeExercises,
    todayKey,
    settings,
  );

  const todayLog = getDayLog(logs, member.id, todayKey);
  const todaySlots: Record<SessionPeriod, SlotStatus> = {
    am: getSlotStatus(todayLog.am, activeExercises, requiredPerSession),
    pm: getSlotStatus(todayLog.pm, activeExercises, requiredPerSession),
    night: getSlotStatus(todayLog.night, activeExercises, requiredPerSession),
  };

  const loggedKeys = Object.keys(memberLogs)
    .filter((k) => k <= todayKey)
    .sort();
  const earliestKey = loggedKeys[0] ?? member.joinedAt ?? todayKey;
  const startKey = getPeriodStartKey(period, todayKey, earliestKey);
  const periodKeys = getDateRangeKeys(startKey, todayKey);

  let totalSessions = 0;
  let amSessions = 0;
  let pmSessions = 0;
  let nightSessions = 0;
  let fullDays = 0;
  let activeDays = 0;
  let requiredDaysInPeriod = 0;
  let qualifiedRequiredDays = 0;
  const exerciseTotals: Record<string, number> = {};

  for (const ex of exercises) {
    exerciseTotals[ex.id] = 0;
  }

  for (const key of periodKeys) {
    const required = isRequiredDay(key, settings.schedule);
    if (required) requiredDaysInPeriod += 1;

    const day = memberLogs[key];
    if (!day) continue;

    const amDone = isSessionComplete(day.am, activeExercises, requiredPerSession);
    const pmDone = isSessionComplete(day.pm, activeExercises, requiredPerSession);
    const nightDone = isSessionComplete(day.night, activeExercises, requiredPerSession);

    if (amDone) {
      amSessions += 1;
      totalSessions += 1;
    }
    if (pmDone) {
      pmSessions += 1;
      totalSessions += 1;
    }
    if (nightDone) {
      nightSessions += 1;
      totalSessions += 1;
    }
    if (amDone && pmDone && nightDone) fullDays += 1;
    if (amDone || pmDone || nightDone) activeDays += 1;

    if (
      required &&
      doesDayQualifyForStreak(day, activeExercises, settings.streakRule, requiredPerSession)
    ) {
      qualifiedRequiredDays += 1;
    }

    for (const slot of SESSION_PERIODS) {
      const entries = day[slot]?.exercises ?? {};
      for (const [exId, entry] of Object.entries(entries)) {
        if (entry?.completed) {
          exerciseTotals[exId] = (exerciseTotals[exId] ?? 0) + Math.max(0, entry.target || 0);
        }
      }
    }
  }

  const sessionsPerRequiredDay =
    settings.streakRule === 'full' ? 3 : settings.streakRule === 'two' ? 2 : 1;
  const expectedSessions = requiredDaysInPeriod * sessionsPerRequiredDay;
  const consistencyPct =
    expectedSessions > 0
      ? Math.min(100, Math.round((totalSessions / expectedSessions) * 100))
      : qualifiedRequiredDays > 0
        ? 100
        : 0;

  const recentKeys = getRecentWorkdays(todayKey, 5, settings.schedule === 'everyday');
  const recentFive = recentKeys.map((dateKey) => {
    const day = getDayLog(logs, member.id, dateKey);
    return {
      dateKey,
      slots: {
        am: getSlotStatus(day.am, activeExercises, requiredPerSession),
        pm: getSlotStatus(day.pm, activeExercises, requiredPerSession),
        night: getSlotStatus(day.night, activeExercises, requiredPerSession),
      },
      isWeekend: isWeekendKey(dateKey),
    };
  });

  return {
    member,
    currentStreak,
    bestStreak,
    qualifiedToday,
    streakAtRiskToday,
    todaySlots,
    totalSessions,
    amSessions,
    pmSessions,
    nightSessions,
    fullDays,
    activeDays,
    requiredDaysInPeriod,
    consistencyPct,
    exerciseTotals,
    recentFive,
  };
}

export function sortLeaderboard(stats: MemberStats[]): MemberStats[] {
  return [...stats].sort((a, b) => {
    if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
    if (b.consistencyPct !== a.consistencyPct) return b.consistencyPct - a.consistencyPct;
    if (b.totalSessions !== a.totalSessions) return b.totalSessions - a.totalSessions;
    return a.member.name.localeCompare(b.member.name);
  });
}

export function computeTeamTotals(
  state: AppState,
  todayKey: string,
  period: LeaderboardPeriod = 'all',
): TeamTotals {
  const allStats = state.members.map((member) =>
    computeMemberStats(member, state.exercises, state.logs, todayKey, state.settings, period),
  );

  const exerciseTotals: Record<string, number> = {};
  for (const ex of state.exercises) {
    exerciseTotals[ex.id] = 0;
  }

  return allStats.reduce<TeamTotals>(
    (acc, item) => {
      acc.totalSessions += item.totalSessions;
      acc.fullDays += item.fullDays;
      for (const [exId, val] of Object.entries(item.exerciseTotals)) {
        acc.exerciseTotals[exId] = (acc.exerciseTotals[exId] ?? 0) + val;
      }
      if (item.todaySlots.am.done) acc.todayAmCount += 1;
      if (item.todaySlots.pm.done) acc.todayPmCount += 1;
      if (item.todaySlots.night.done) acc.todayNightCount += 1;
      if (item.todaySlots.am.done && item.todaySlots.pm.done && item.todaySlots.night.done) {
        acc.todayFullCount += 1;
      }
      return acc;
    },
    {
      totalSessions: 0,
      fullDays: 0,
      exerciseTotals,
      todayAmCount: 0,
      todayPmCount: 0,
      todayNightCount: 0,
      todayFullCount: 0,
    },
  );
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
