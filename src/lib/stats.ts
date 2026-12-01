import type {
  AppState,
  ClubSettings,
  DayLog,
  LeaderboardPeriod,
  Member,
  MemberStats,
  SessionLog,
  StreakRule,
  StreakSchedule,
  TeamTotals,
} from '../types';
import {
  addDays,
  getDateRangeKeys,
  getRecentWorkdays,
  getStartOfMonthKey,
  getStartOfWeekKey,
  isWeekendKey,
  parseDateKey,
} from './dates';

export function createEmptySession(): SessionLog {
  return { pullUps: false, hang: false, pushUps: false };
}

export function createEmptyDayLog(): DayLog {
  return {
    am: createEmptySession(),
    pm: createEmptySession(),
  };
}

export function getDayLog(
  logs: AppState['logs'],
  memberId: string,
  dateKey: string,
): DayLog {
  return logs[memberId]?.[dateKey] ?? createEmptyDayLog();
}

export function isSessionComplete(session: SessionLog): boolean {
  return session.pullUps && session.hang && session.pushUps;
}

export function getSessionProgress(session: SessionLog): number {
  return (session.pullUps ? 1 : 0) + (session.hang ? 1 : 0) + (session.pushUps ? 1 : 0);
}

export function getCompletedSessionsForDay(day: DayLog): number {
  return (isSessionComplete(day.am) ? 1 : 0) + (isSessionComplete(day.pm) ? 1 : 0);
}

export function isRequiredDay(dateKey: string, schedule: StreakSchedule): boolean {
  if (schedule === 'everyday') return true;
  return !isWeekendKey(dateKey);
}

export function doesDayQualifyForStreak(day: DayLog | undefined, rule: StreakRule): boolean {
  if (!day) return false;
  const completed = getCompletedSessionsForDay(day);
  return rule === 'full' ? completed === 2 : completed >= 1;
}

export function computeStreaks(
  memberLogs: Record<string, DayLog> | undefined,
  todayKey: string,
  settings: ClubSettings,
): {
  currentStreak: number;
  bestStreak: number;
  qualifiedToday: boolean;
  streakAtRiskToday: boolean;
} {
  const logs = memberLogs ?? {};
  const qualifiedToday = doesDayQualifyForStreak(logs[todayKey], settings.streakRule);

  // Current streak: walk backwards from today. Today not being finished yet does
  // not reset an active streak; missing a prior required day stops the streak.
  let currentStreak = 0;
  if (qualifiedToday) {
    currentStreak = 1;
  }

  let cursor = addDays(todayKey, -1);
  // Bounded lookback up to 730 days to avoid unbounded walks.
  for (let steps = 0; steps < 730; steps++) {
    const qualifies = doesDayQualifyForStreak(logs[cursor], settings.streakRule);
    if (qualifies) {
      currentStreak += 1;
    } else if (isRequiredDay(cursor, settings.schedule)) {
      break;
    }
    cursor = addDays(cursor, -1);
  }

  const streakAtRiskToday =
    !qualifiedToday && currentStreak > 0 && isRequiredDay(todayKey, settings.schedule);

  // Best streak: scan chronologically across every date from earliest logged date to today.
  const dateKeys = Object.keys(logs)
    .filter((k) => k <= todayKey)
    .sort();

  let bestStreak = currentStreak;
  if (dateKeys.length > 0) {
    let run = 0;
    let scan = dateKeys[0];
    while (scan <= todayKey) {
      if (doesDayQualifyForStreak(logs[scan], settings.streakRule)) {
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
  if (period === 'week') {
    return getStartOfWeekKey(todayKey);
  }
  if (period === 'month') {
    const parsed = parseDateKey(todayKey);
    return getStartOfMonthKey(parsed.getFullYear(), parsed.getMonth());
  }
  return earliestMemberDate && earliestMemberDate <= todayKey ? earliestMemberDate : todayKey;
}

export function computeMemberStats(
  member: Member,
  logs: AppState['logs'],
  todayKey: string,
  settings: ClubSettings,
  period: LeaderboardPeriod = 'month',
): MemberStats {
  const memberLogs = logs[member.id] ?? {};
  const { currentStreak, bestStreak, qualifiedToday, streakAtRiskToday } = computeStreaks(
    memberLogs,
    todayKey,
    settings,
  );

  const todayLog = getDayLog(logs, member.id, todayKey);
  const loggedKeys = Object.keys(memberLogs)
    .filter((k) => k <= todayKey)
    .sort();
  const earliestKey = loggedKeys[0] ?? member.joinedAt ?? todayKey;
  const startKey = getPeriodStartKey(period, todayKey, earliestKey);
  const periodKeys = getDateRangeKeys(startKey, todayKey);

  let totalSessions = 0;
  let amSessions = 0;
  let pmSessions = 0;
  let fullDays = 0;
  let activeDays = 0;
  let requiredDaysInPeriod = 0;
  let qualifiedRequiredDays = 0;
  let pullUps = 0;
  let hangSeconds = 0;
  let pushUps = 0;

  for (const key of periodKeys) {
    const required = isRequiredDay(key, settings.schedule);
    if (required) requiredDaysInPeriod += 1;

    const day = memberLogs[key];
    if (!day) continue;

    const amDone = isSessionComplete(day.am);
    const pmDone = isSessionComplete(day.pm);

    if (amDone) {
      amSessions += 1;
      totalSessions += 1;
    }
    if (pmDone) {
      pmSessions += 1;
      totalSessions += 1;
    }
    if (amDone && pmDone) {
      fullDays += 1;
    }
    if (amDone || pmDone) {
      activeDays += 1;
    }

    if (required && doesDayQualifyForStreak(day, settings.streakRule)) {
      qualifiedRequiredDays += 1;
    }

    // Credit individual completed exercises towards volume totals.
    for (const session of [day.am, day.pm]) {
      if (session.pullUps) pullUps += settings.targets.pullUps;
      if (session.hang) hangSeconds += settings.targets.hangSeconds;
      if (session.pushUps) pushUps += settings.targets.pushUps;
    }
  }

  // Consistency compares earned sessions against expected sessions on required days.
  const expectedSessions = requiredDaysInPeriod * (settings.streakRule === 'full' ? 2 : 1);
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
      amDone: isSessionComplete(day.am),
      pmDone: isSessionComplete(day.pm),
      amPartial: getSessionProgress(day.am),
      pmPartial: getSessionProgress(day.pm),
      isWeekend: isWeekendKey(dateKey),
    };
  });

  return {
    member,
    currentStreak,
    bestStreak,
    qualifiedToday,
    streakAtRiskToday,
    todayAmDone: isSessionComplete(todayLog.am),
    todayPmDone: isSessionComplete(todayLog.pm),
    todayAmPartial: getSessionProgress(todayLog.am),
    todayPmPartial: getSessionProgress(todayLog.pm),
    totalSessions,
    amSessions,
    pmSessions,
    fullDays,
    activeDays,
    requiredDaysInPeriod,
    consistencyPct,
    pullUps,
    hangSeconds,
    pushUps,
    recentFive,
  };
}

export function sortLeaderboard(stats: MemberStats[]): MemberStats[] {
  return [...stats].sort((a, b) => {
    if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
    if (b.totalSessions !== a.totalSessions) return b.totalSessions - a.totalSessions;
    if (b.consistencyPct !== a.consistencyPct) return b.consistencyPct - a.consistencyPct;
    return a.member.name.localeCompare(b.member.name);
  });
}

export function computeTeamTotals(
  state: AppState,
  todayKey: string,
  period: LeaderboardPeriod = 'all',
): TeamTotals {
  const allStats = state.members.map((member) =>
    computeMemberStats(member, state.logs, todayKey, state.settings, period),
  );

  return allStats.reduce<TeamTotals>(
    (acc, item) => {
      acc.totalSessions += item.totalSessions;
      acc.fullDays += item.fullDays;
      acc.pullUps += item.pullUps;
      acc.hangSeconds += item.hangSeconds;
      acc.pushUps += item.pushUps;
      if (item.todayAmDone) acc.todayAmCount += 1;
      if (item.todayPmDone) acc.todayPmCount += 1;
      if (item.todayAmDone && item.todayPmDone) acc.todayFullCount += 1;
      return acc;
    },
    {
      totalSessions: 0,
      fullDays: 0,
      pullUps: 0,
      hangSeconds: 0,
      pushUps: 0,
      todayAmCount: 0,
      todayPmCount: 0,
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
