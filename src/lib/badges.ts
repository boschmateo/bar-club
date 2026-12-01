import type {
  BadgeCategory,
  BadgeDefinition,
  BadgeRule,
  ClubSettings,
  DayLog,
  ExerciseDefinition,
  Member,
  PhysicalBadgeStatus,
  SessionLog,
  SessionPeriod,
  UserBadge,
} from '../types';
import { SESSION_PERIODS } from '../types';
import {
  DEFAULT_CLUB_TIMEZONE,
  addDays,
  formatDuration,
  getStartOfWeekKey,
  isWeekendKey,
  parseTimeToMinutes,
  resolveSessionWindows,
} from './dates';
import { DEFAULT_REQUIRED_EXERCISES, getEffectiveRequiredCount } from './stats';

export interface BadgeProgress {
  current: number;
  target: number;
  pct: number;
  label: string;
}

export const BADGE_CATEGORY_LABELS: Record<BadgeCategory, string> = {
  first_steps: 'First Steps',
  streaks: 'Streaks',
  slots: 'BeReal Blocks',
  volume: 'Volume',
  grit: 'Consistency',
  progression: 'Progression',
  special: 'Special Edition',
};

export const PHYSICAL_STATUS_LABELS: Record<PhysicalBadgeStatus, string> = {
  none: 'Digital Only',
  queued: 'Queued to Print',
  printed: 'Printed · Ready',
  handed_over: 'Handed Over',
};

export function formatEdition(editionNumber: number): string {
  return `#${String(Math.max(1, editionNumber)).padStart(2, '0')}`;
}

export function formatBadgeDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
}

export function describeBadgeRule(
  rule: BadgeRule,
  exercises: readonly ExerciseDefinition[] = [],
): string {
  switch (rule.type) {
    case 'manual':
      return 'Admin-granted special award';
    case 'total_sessions': {
      const slotLabel =
        rule.slot === 'am'
          ? 'Morning AM'
          : rule.slot === 'pm'
            ? 'Afternoon PM'
            : rule.slot === 'night'
              ? 'Night'
              : 'completed';
      return `${rule.min.toLocaleString()} ${slotLabel} ${rule.min === 1 ? 'session' : 'sessions'}`;
    }
    case 'streak_days':
      return `${rule.min}-day unbroken streak`;
    case 'full_sweeps':
      return `${rule.min} full 3/3 daily ${rule.min === 1 ? 'sweep' : 'sweeps'}`;
    case 'perfect_weeks':
      return `${rule.min} perfect Mon–Fri ${rule.min === 1 ? 'week' : 'weeks'} (15/15 sets)`;
    case 'weekend_sessions':
      return `${rule.min} weekend ${rule.min === 1 ? 'session' : 'sessions'}`;
    case 'bonus_sets':
      return `${rule.min} bonus ${rule.min === 1 ? 'session' : 'sessions'} above minimum`;
    case 'exercise_volume': {
      const ex = rule.exerciseId ? exercises.find((e) => e.id === rule.exerciseId) : undefined;
      const unit = ex?.unit ?? rule.unit ?? 'reps';
      const amount = unit === 'seconds' ? formatDuration(rule.min) : `${rule.min.toLocaleString()} reps`;
      return ex ? `${amount} of ${ex.name}` : `${amount} cumulative (${unit})`;
    }
    case 'bereal_clutch':
      return `${rule.min} blocks finished within ${rule.withinMinutesOfClose}m of lock`;
    case 'weekly_levelups':
      return `Reach earned Level +${rule.min} on any workout`;
    case 'date_range_sessions':
      return `${rule.min} sessions between ${rule.startDate} & ${rule.endDate}`;
    case 'comeback':
      return `Return after ${rule.minBreakDays}+ missed days with a ${rule.returnStreakDays}-day streak`;
  }
}

export function formatRuleCode(rule: BadgeRule): string {
  return JSON.stringify(rule);
}

function countCompletedExercisesInSlot(
  session: SessionLog | undefined,
  activeIds: Set<string>,
): number {
  if (!session) return 0;
  let count = 0;
  for (const [exId, entry] of Object.entries(session.exercises)) {
    if (entry?.completed && (activeIds.size === 0 || activeIds.has(exId))) {
      count += 1;
    }
  }
  return count;
}

function isSlotDone(
  session: SessionLog | undefined,
  activeIds: Set<string>,
  requiredCount: number,
): boolean {
  return requiredCount > 0 && countCompletedExercisesInSlot(session, activeIds) >= requiredCount;
}

function doesDayQualify(
  day: DayLog | undefined,
  activeIds: Set<string>,
  requiredCount: number,
  streakRule: ClubSettings['streakRule'],
): boolean {
  if (!day) return false;
  let done = 0;
  for (const slot of SESSION_PERIODS) {
    if (isSlotDone(day[slot], activeIds, requiredCount)) done += 1;
  }
  if (streakRule === 'full') return done === 3;
  if (streakRule === 'two') return done >= 2;
  return done >= 1;
}

function getClockInTz(dt: Date, timeZone: string): { dateKey: string; minutesSinceMidnight: number } {
  let safeTz = timeZone || DEFAULT_CLUB_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: safeTz }).format(dt);
  } catch {
    safeTz = DEFAULT_CLUB_TIMEZONE;
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(dt);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const y = map.get('year') ?? String(dt.getUTCFullYear());
  const m = map.get('month') ?? '01';
  const d = map.get('day') ?? '01';
  const rawH = map.get('hour') ?? '00';
  const h = Number(rawH === '24' ? '00' : rawH);
  const min = Number(map.get('minute') ?? '00');
  return { dateKey: `${y}-${m}-${d}`, minutesSinceMidnight: h * 60 + min };
}

/**
 * Evaluates live client-side progress for a badge definition so locked tiles
 * show accurate progress bars matching the server's unlock engine.
 */
export function evaluateClientBadgeProgress(
  badge: BadgeDefinition,
  member: Member | null,
  memberLogs: Record<string, DayLog> | undefined,
  exercises: readonly ExerciseDefinition[],
  settings: ClubSettings,
  todayKey: string,
  unlockedRecord?: UserBadge | null,
): BadgeProgress {
  const rule = badge.rule;
  if (unlockedRecord) {
    if (rule.type === 'manual') {
      return { current: 1, target: 1, pct: 100, label: 'Awarded by Admin' };
    }
    const target = rule.type === 'comeback' ? rule.returnStreakDays : rule.min;
    const isSeconds =
      rule.type === 'exercise_volume' &&
      (rule.unit === 'seconds' ||
        exercises.find((e) => e.id === rule.exerciseId)?.unit === 'seconds');
    const targetStr = isSeconds ? formatDuration(target) : target.toLocaleString();
    return {
      current: target,
      target,
      pct: 100,
      label: `${targetStr} / ${targetStr}`,
    };
  }

  if (rule.type === 'manual' || !member) {
    return {
      current: 0,
      target: 1,
      pct: 0,
      label: rule.type === 'manual' ? 'Admin Award' : '0 / 1',
    };
  }

  const logs = memberLogs ?? {};
  const activeExercises = exercises.filter((e) => e.active);
  const activeIds = new Set(activeExercises.map((e) => e.id));
  const exById = new Map(exercises.map((e) => [e.id, e]));
  const requiredCount = getEffectiveRequiredCount(
    activeExercises.length,
    settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES,
  );
  const sortedDates = Object.keys(logs)
    .filter((k) => k <= todayKey)
    .sort();
  const windows = resolveSessionWindows(settings.sessionWindows);
  const tz = settings.clubTimezone ?? DEFAULT_CLUB_TIMEZONE;

  const pack = (cur: number, target: number, unitLabel = '', isSeconds = false): BadgeProgress => {
    const safeTarget = Math.max(1, target);
    const clamped = Math.min(cur, safeTarget);
    const pct = Math.min(100, Math.round((clamped / safeTarget) * 100));
    const curText = isSeconds ? formatDuration(clamped) : clamped.toLocaleString();
    const tgtText = isSeconds ? formatDuration(safeTarget) : safeTarget.toLocaleString();
    return {
      current: clamped,
      target: safeTarget,
      pct,
      label: unitLabel ? `${curText} / ${tgtText} ${unitLabel}` : `${curText} / ${tgtText}`,
    };
  };

  switch (rule.type) {
    case 'total_sessions': {
      let count = 0;
      const slots: readonly SessionPeriod[] = rule.slot ? [rule.slot] : SESSION_PERIODS;
      for (const dateKey of sortedDates) {
        const day = logs[dateKey];
        for (const slot of slots) {
          if (isSlotDone(day[slot], activeIds, requiredCount)) count += 1;
        }
      }
      const lbl = rule.slot ? `${rule.slot.toUpperCase()} sets` : 'sets';
      return pack(count, rule.min, lbl);
    }

    case 'full_sweeps': {
      let count = 0;
      for (const dateKey of sortedDates) {
        const day = logs[dateKey];
        if (
          isSlotDone(day.am, activeIds, requiredCount) &&
          isSlotDone(day.pm, activeIds, requiredCount) &&
          isSlotDone(day.night, activeIds, requiredCount)
        ) {
          count += 1;
        }
      }
      return pack(count, rule.min, 'sweeps');
    }

    case 'weekend_sessions': {
      let count = 0;
      for (const dateKey of sortedDates) {
        if (!isWeekendKey(dateKey)) continue;
        const day = logs[dateKey];
        for (const slot of SESSION_PERIODS) {
          if (isSlotDone(day[slot], activeIds, requiredCount)) count += 1;
        }
      }
      return pack(count, rule.min, 'weekend sets');
    }

    case 'bonus_sets': {
      let count = 0;
      for (const dateKey of sortedDates) {
        const day = logs[dateKey];
        for (const slot of SESSION_PERIODS) {
          if (countCompletedExercisesInSlot(day[slot], activeIds) > requiredCount) count += 1;
        }
      }
      return pack(count, rule.min, 'bonus sets');
    }

    case 'exercise_volume': {
      let total = 0;
      for (const dateKey of sortedDates) {
        const day = logs[dateKey];
        for (const slot of SESSION_PERIODS) {
          for (const [exId, entry] of Object.entries(day[slot].exercises)) {
            if (!entry?.completed) continue;
            if (rule.exerciseId && exId !== rule.exerciseId) continue;
            const ex = exById.get(exId);
            if (rule.unit && ex?.unit !== rule.unit) continue;
            total += Math.max(0, entry.target || 0);
          }
        }
      }
      const isSeconds =
        rule.unit === 'seconds' ||
        (rule.exerciseId ? exById.get(rule.exerciseId)?.unit === 'seconds' : false);
      return pack(total, rule.min, isSeconds ? '' : 'reps', isSeconds);
    }

    case 'bereal_clutch': {
      let count = 0;
      for (const dateKey of sortedDates) {
        const day = logs[dateKey];
        for (const slot of SESSION_PERIODS) {
          const session = day[slot];
          if (!isSlotDone(session, activeIds, requiredCount) || !session.completedAt) continue;
          const dt = new Date(session.completedAt);
          if (Number.isNaN(dt.getTime())) continue;
          const clock = getClockInTz(dt, tz);
          if (clock.dateKey !== dateKey) continue;
          const startMin = parseTimeToMinutes(windows[slot].start, false);
          const endMin = parseTimeToMinutes(windows[slot].end, true);
          if (startMin === null || endMin === null) continue;
          const rem = endMin - clock.minutesSinceMidnight;
          if (clock.minutesSinceMidnight >= startMin && rem > 0 && rem <= rule.withinMinutesOfClose) {
            count += 1;
          }
        }
      }
      return pack(count, rule.min, 'clutch sets');
    }

    case 'date_range_sessions': {
      let count = 0;
      for (const dateKey of sortedDates) {
        if (dateKey < rule.startDate || dateKey > rule.endDate) continue;
        const day = logs[dateKey];
        for (const slot of SESSION_PERIODS) {
          if (isSlotDone(day[slot], activeIds, requiredCount)) count += 1;
        }
      }
      return pack(count, rule.min, 'sets');
    }

    case 'perfect_weeks': {
      const weekFull = new Map<string, number>();
      for (const dateKey of sortedDates) {
        if (isWeekendKey(dateKey)) continue;
        const day = logs[dateKey];
        if (
          isSlotDone(day.am, activeIds, requiredCount) &&
          isSlotDone(day.pm, activeIds, requiredCount) &&
          isSlotDone(day.night, activeIds, requiredCount)
        ) {
          const mon = getStartOfWeekKey(dateKey);
          weekFull.set(mon, (weekFull.get(mon) ?? 0) + 1);
        }
      }
      let perfect = 0;
      for (const n of weekFull.values()) {
        if (n >= 5) perfect += 1;
      }
      return pack(perfect, rule.min, 'weeks');
    }

    case 'streak_days': {
      if (sortedDates.length === 0) return pack(0, rule.min, 'days');
      let best = 0;
      let run = 0;
      let scan = sortedDates[0];
      while (scan <= todayKey) {
        const qualifies = doesDayQualify(logs[scan], activeIds, requiredCount, settings.streakRule);
        const required = settings.schedule === 'everyday' || !isWeekendKey(scan);
        if (qualifies) {
          run += 1;
          if (run > best) best = run;
        } else if (required) {
          run = 0;
        }
        scan = addDays(scan, 1);
      }
      return pack(best, rule.min, 'days');
    }

    case 'comeback': {
      if (sortedDates.length === 0) return pack(0, rule.returnStreakDays, 'days');
      let hadPrior = false;
      let misses = 0;
      let eligible = false;
      let run = 0;
      let best = 0;
      let scan = sortedDates[0];
      while (scan <= todayKey) {
        const qualifies = doesDayQualify(logs[scan], activeIds, requiredCount, settings.streakRule);
        const required = settings.schedule === 'everyday' || !isWeekendKey(scan);
        if (qualifies) {
          if (hadPrior && misses >= rule.minBreakDays) eligible = true;
          hadPrior = true;
          misses = 0;
          if (eligible) {
            run += 1;
            if (run > best) best = run;
          }
        } else if (hadPrior) {
          if (required) {
            run = 0;
            eligible = false;
          }
          misses += 1;
        }
        scan = addDays(scan, 1);
      }
      return pack(best, rule.returnStreakDays, 'return days');
    }

    case 'weekly_levelups': {
      let maxLevel = 0;
      for (const target of Object.values(member.targets ?? {})) {
        maxLevel = Math.max(maxLevel, Math.max(0, Number(target.currentLevel ?? 0)));
      }
      return pack(maxLevel, rule.min, 'levels');
    }
  }
}

export function getMemberUnlockedBadgeMap(
  userBadges: readonly UserBadge[] | undefined,
  memberId: string,
): Map<string, UserBadge> {
  const map = new Map<string, UserBadge>();
  for (const ub of userBadges ?? []) {
    if (ub.userId === memberId) map.set(ub.badgeId, ub);
  }
  return map;
}

export function getBadgeUnlockCounts(
  userBadges: readonly UserBadge[] | undefined,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const ub of userBadges ?? []) {
    map.set(ub.badgeId, (map.get(ub.badgeId) ?? 0) + 1);
  }
  return map;
}

export function getMemberPinnedBadge(
  member: Member,
  badges: readonly BadgeDefinition[] | undefined,
  userBadges: readonly UserBadge[] | undefined,
): { badge: BadgeDefinition; award: UserBadge } | null {
  if (!badges || badges.length === 0 || !userBadges || userBadges.length === 0) return null;
  const mine = userBadges.filter((ub) => ub.userId === member.id);
  if (mine.length === 0) return null;

  const byId = new Map(badges.map((b) => [b.id, b]));
  if (member.pinnedBadgeId) {
    const pinnedAward = mine.find((ub) => ub.badgeId === member.pinnedBadgeId);
    const pinnedDef = byId.get(member.pinnedBadgeId);
    if (pinnedAward && pinnedDef) {
      return { badge: pinnedDef, award: pinnedAward };
    }
  }
  return null;
}
