import { useEffect, useRef, useState } from 'react';
import type {
  ClubSettings,
  DayLog,
  ExerciseDefinition,
  Member,
  MemberStats,
  SessionPeriod,
} from '../types';
import { SESSION_PERIODS } from '../types';
import type { DayWindowSchedule } from '../lib/dates';
import {
  SLOT_DISPLAY_NAMES,
  addDays,
  formatCountdown,
  formatLongDate,
  formatSlotLockReason,
  formatWindowRange,
  getSlotStateForDate,
  isLockedPastDate,
  isWeekendKey,
} from '../lib/dates';
import { getClientTimezone } from '../lib/api';
import { triggerHaptic } from '../lib/audio';
import {
  computeWeeklyProgressionStatus,
  formatExerciseAmount,
  getActiveExercises,
  getEffectiveRequiredCount,
  getSlotStatus,
  getUserExerciseTarget,
  getVisibleExercisesForUser,
  selectExercisesToCompleteSlot,
} from '../lib/stats';
import { HangTimer } from './HangTimer';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  ExerciseGlyph,
  FlameIcon,
  LockIcon,
  MoonNightIcon,
  SunAmIcon,
  SunsetPmIcon,
} from './Icons';

interface SessionConsoleProps {
  currentUser: Member | null;
  currentStats: MemberStats | null;
  exercises: ExerciseDefinition[];
  settings: ClubSettings;
  memberLogs?: Record<string, DayLog>;
  requiredExercisesPerSession?: number;
  selectedDate: string;
  todayKey: string;
  daySchedule: DayWindowSchedule;
  dayLog: DayLog;
  timerStartSignal?: number;
  onSelectDate: (dateKey: string) => void;
  onToggleExercise: (period: SessionPeriod, exerciseId: string) => void;
  onToggleWholeSession: (period: SessionPeriod) => void;
  onLogTimedExercise: (period: SessionPeriod, exerciseId: string) => void;
  onOpenTargetsSettings: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const SLOT_META: Record<
  SessionPeriod,
  { title: string; short: string; Icon: typeof SunAmIcon }
> = {
  am: { title: 'Morning', short: 'AM', Icon: SunAmIcon },
  pm: { title: 'Afternoon', short: 'PM', Icon: SunsetPmIcon },
  night: { title: 'Night', short: 'Night', Icon: MoonNightIcon },
};

export function SessionConsole({
  currentUser,
  currentStats,
  exercises,
  settings,
  memberLogs,
  requiredExercisesPerSession,
  selectedDate,
  todayKey,
  daySchedule,
  dayLog,
  timerStartSignal,
  onSelectDate,
  onToggleExercise,
  onToggleWholeSession,
  onLogTimedExercise,
  onOpenTargetsSettings,
  onOpenAuth,
}: SessionConsoleProps) {
  const activeExercises = getActiveExercises(exercises);
  const effectiveRequired = getEffectiveRequiredCount(
    activeExercises.length,
    requiredExercisesPerSession,
  );
  const visibleExercises = getVisibleExercisesForUser(
    activeExercises,
    currentUser?.hiddenExerciseIds,
    requiredExercisesPerSession,
  );
  const visibleIdSet = new Set(visibleExercises.map((e) => e.id));
  const hiddenCount = Math.max(0, activeExercises.length - visibleExercises.length);
  const isSubsetVisible = visibleExercises.length > effectiveRequired;
  const timedExercises = visibleExercises.filter((e) => e.unit === 'seconds');

  const weeklyProgression = currentUser
    ? computeWeeklyProgressionStatus(currentUser, exercises, memberLogs, todayKey, settings)
    : null;

  const isToday = selectedDate === todayKey;
  const isFuture = selectedDate > todayKey;
  const isLockedPast = isLockedPastDate(selectedDate, todayKey);
  const weekend = isWeekendKey(selectedDate);
  const activeSlotToday = isToday ? daySchedule.activeSlot : null;
  const activeSlotState = activeSlotToday ? daySchedule.slots[activeSlotToday] : null;
  const browserTz = getClientTimezone();
  const showClubTzHint = Boolean(browserTz && browserTz !== daySchedule.timezone);

  const slotStatuses = {
    am: getSlotStatus(dayLog.am, activeExercises, requiredExercisesPerSession),
    pm: getSlotStatus(dayLog.pm, activeExercises, requiredExercisesPerSession),
    night: getSlotStatus(dayLog.night, activeExercises, requiredExercisesPerSession),
  };
  const completedSlotsCount =
    (slotStatuses.am.done ? 1 : 0) +
    (slotStatuses.pm.done ? 1 : 0) +
    (slotStatuses.night.done ? 1 : 0);
  const fullDayDone = Boolean(currentUser) && completedSlotsCount === 3;

  // On mobile, focus the currently live block (or next upcoming block if in a gap)
  const smartMobileSlot: SessionPeriod = isToday
    ? (daySchedule.activeSlot ?? daySchedule.nextSlot ?? 'night')
    : 'am';

  const [mobilePeriod, setMobilePeriod] = useState<SessionPeriod>(smartMobileSlot);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastFocusKeyRef = useRef(`${currentUser?.id ?? 'guest'}:${selectedDate}`);
  const lastLiveTransitionRef = useRef<string>(
    isToday ? `${daySchedule.activeSlot ?? 'none'}:${daySchedule.nextSlot ?? 'none'}` : 'other',
  );

  // Refocus mobile tab when switching days, signing in, or crossing a live window boundary
  useEffect(() => {
    const focusKey = `${currentUser?.id ?? 'guest'}:${selectedDate}`;
    const liveKey = isToday
      ? `${daySchedule.activeSlot ?? 'none'}:${daySchedule.nextSlot ?? 'none'}`
      : 'other';
    if (lastFocusKeyRef.current !== focusKey || lastLiveTransitionRef.current !== liveKey) {
      lastFocusKeyRef.current = focusKey;
      lastLiveTransitionRef.current = liveKey;
      setMobilePeriod(smartMobileSlot);
    }
  }, [
    currentUser?.id,
    selectedDate,
    isToday,
    daySchedule.activeSlot,
    daySchedule.nextSlot,
    smartMobileSlot,
  ]);

  // User's week number based on first visible exercise
  const sampleWeek =
    currentUser && visibleExercises[0]
      ? getUserExerciseTarget(currentUser, visibleExercises[0], selectedDate).weekNumber
      : 1;

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.25) return;

    const currentIdx = SESSION_PERIODS.indexOf(mobilePeriod);
    const nextIdx = dx < 0 ? Math.min(2, currentIdx + 1) : Math.max(0, currentIdx - 1);
    const nextSlot = SESSION_PERIODS[nextIdx];
    if (nextSlot && nextSlot !== mobilePeriod) {
      triggerHaptic('tap');
      setMobilePeriod(nextSlot);
    }
  };

  const renderSessionCard = (period: SessionPeriod) => {
    const { title, short, Icon } = SLOT_META[period];
    const session = dayLog[period];
    const status = slotStatuses[period];
    const slotState = getSlotStateForDate(selectedDate, period, daySchedule);
    const isOpen = isToday && slotState.status === 'open';
    const isClosed = !isFuture && slotState.status === 'closed';
    const isUpcoming = isFuture || slotState.status === 'upcoming';
    const isNextUpToday = isToday && isUpcoming && daySchedule.nextSlot === period;
    const lockReason = !isOpen ? formatSlotLockReason(selectedDate, period, daySchedule) : undefined;
    const isMobileActive = mobilePeriod === period;
    const remainingToDone = Math.max(0, status.requiredCount - status.completedCount);
    const nextToCheck = selectExercisesToCompleteSlot(
      session,
      activeExercises,
      requiredExercisesPerSession,
      visibleExercises,
    );
    const slotExercises = activeExercises.filter(
      (ex) => visibleIdSet.has(ex.id) || Boolean(session.exercises[ex.id]?.completed),
    );
    const masterLabel = !isOpen
      ? isClosed
        ? status.done
          ? 'Completed'
          : 'Closed'
        : `Opens ${slotState.start}`
      : !currentUser
        ? 'Join'
        : status.done
          ? `${short} Done`
          : isSubsetVisible
            ? status.completedCount === 0
              ? `Complete ${status.requiredCount}`
              : `Finish +${remainingToDone}`
            : status.completedCount > 0 && remainingToDone < status.requiredCount
              ? `Finish +${remainingToDone}`
              : `All ${short}`;
    const masterTitle = !isOpen
      ? lockReason
      : !currentUser
        ? 'Create an account to log sessions'
        : status.done
          ? `Uncheck ${title} (${status.completedCount} logged)`
          : isSubsetVisible && nextToCheck.length > 0
            ? `Check ${nextToCheck.map((e) => e.name).join(', ')} to finish ${title} (${status.requiredCount}/${status.requiredCount})`
            : `Mark ${title} workouts done`;

    const countdownText = isOpen ? formatCountdown(slotState.remainingMs) : '';

    return (
      <div
        key={period}
        className={[
          'session-panel',
          `is-${period}`,
          status.done && 'is-complete',
          isOpen && 'is-live',
          isOpen && slotState.isUrgent && 'is-urgent',
          isClosed && (status.done ? 'is-closed-done' : 'is-closed-missed'),
          isUpcoming && 'is-upcoming',
          isMobileActive && 'is-mobile-active',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="session-head">
          <div className="session-head-info">
            <div className="session-title-group">
              <span className={`period-badge is-${period}`}>
                <Icon size={14} />
                <span>{title}</span>
              </span>
              <span
                className={`session-count ${status.done ? 'is-done' : ''} ${status.bonusCount > 0 ? 'is-bonus' : ''}`}
                title={
                  isSubsetVisible || hiddenCount > 0
                    ? `${status.completedCount} of ${status.requiredCount} required workouts (${visibleExercises.length} shown of ${status.totalCount})`
                    : `${status.completedCount} of ${status.requiredCount} workouts`
                }
              >
                {status.completedCount}/{status.requiredCount}
                {status.bonusCount > 0 && (
                  <span className="session-bonus-pill">+{status.bonusCount}</span>
                )}
              </span>
            </div>

            <div className="session-window-row">
              {isOpen ? (
                <span
                  className={`slot-window-pill is-live is-${period} ${slotState.isUrgent ? 'is-urgent' : ''}`}
                  title={`Live until ${slotState.end} (${daySchedule.timezone})`}
                >
                  <span className="live-dot" aria-hidden="true" />
                  <span>{slotState.isUrgent ? `${countdownText} left` : `Live · ${countdownText}`}</span>
                </span>
              ) : isClosed ? (
                status.done ? (
                  <span className="slot-window-pill is-locked-done" title={lockReason}>
                    <LockIcon size={11} />
                    <span>Locked</span>
                  </span>
                ) : (
                  <span className="slot-window-pill is-missed" title={lockReason}>
                    <LockIcon size={11} />
                    <span>Missed</span>
                  </span>
                )
              ) : (
                <span className="slot-window-pill is-upcoming" title={lockReason}>
                  <ClockIcon size={11} />
                  <span>
                    {isNextUpToday
                      ? `In ${formatCountdown(slotState.remainingMs)}`
                      : `Opens ${slotState.start}`}
                  </span>
                </span>
              )}
              <span className="slot-window-hours">{formatWindowRange(slotState)}</span>
            </div>
          </div>

          <button
            type="button"
            className={`session-master-btn is-${period} ${status.done ? 'is-checked' : ''} ${!isOpen ? 'is-locked' : ''}`}
            onClick={() => (currentUser ? onToggleWholeSession(period) : onOpenAuth('register'))}
            disabled={!isOpen}
            title={masterTitle}
          >
            {isClosed ? (
              <LockIcon size={12} />
            ) : isUpcoming ? (
              <ClockIcon size={12} />
            ) : (
              <CheckIcon size={13} />
            )}
            <span>{masterLabel}</span>
          </button>
        </div>

        <div className="exercise-list" role="group" aria-label={`${title} exercises`}>
          {slotExercises.map((ex) => {
            const entry = session.exercises[ex.id];
            const checked = Boolean(entry?.completed);
            const isHiddenExercise = !visibleIdSet.has(ex.id);
            const targetInfo = getUserExerciseTarget(currentUser, ex, selectedDate);
            const shownTarget = checked && entry?.target ? entry.target : targetInfo.target;
            const showHoldTag =
              Boolean(currentUser) && isToday && targetInfo.isHolding && ex.weeklyIncrement > 0;
            const showLevelUpTag =
              Boolean(currentUser) &&
              isToday &&
              !targetInfo.isHolding &&
              targetInfo.leveledUpThisWeek &&
              ex.weeklyIncrement > 0;
            const trailingState = !currentUser
              ? !checked && isOpen
                ? 'Join'
                : ''
              : checked && isHiddenExercise
                ? 'Hidden'
                : '';

            return (
              <button
                key={ex.id}
                type="button"
                className={`exercise-row ${checked ? 'is-checked' : ''} ${isHiddenExercise ? 'is-hidden-logged' : ''}`}
                onClick={() =>
                  currentUser ? onToggleExercise(period, ex.id) : onOpenAuth('register')
                }
                disabled={!isOpen}
                title={lockReason}
                aria-pressed={checked}
              >
                <span className="exercise-check">
                  {checked && <CheckIcon size={12} />}
                </span>
                <ExerciseGlyph kind={ex.icon} size={15} className="exercise-icon" />
                <span className="exercise-label">
                  <span className="exercise-amount">
                    {formatExerciseAmount(shownTarget, ex.unit)}
                  </span>{' '}
                  <span className="exercise-name">{ex.name}</span>
                </span>
                {(showHoldTag || showLevelUpTag) && (
                  <span
                    className={`exercise-prog-tag ${showHoldTag ? 'is-hold' : 'is-up'}`}
                    title={
                      showHoldTag
                        ? 'Holding pace — target stays flat on Monday'
                        : 'Earned Monday level-up this week'
                    }
                  >
                    {showHoldTag ? 'Hold' : '↑'}
                  </span>
                )}
                {trailingState && <span className="exercise-state">{trailingState}</span>}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section
      id="session-console"
      className={`panel console-panel ${isLockedPast ? 'is-locked-date' : ''}`}
      aria-label="Daily session check-in"
    >
      <div className="console-header">
        <div className="console-header-top">
          <div className="console-title-row">
            <h1>{formatLongDate(selectedDate)}</h1>
            <div className="console-status-tags">
              {isToday && <span className="status-tag is-today console-desktop-tag">Today</span>}
              {isToday && activeSlotToday && activeSlotState && (
                <span
                  className={`status-tag is-live-now is-${activeSlotToday} ${activeSlotState.isUrgent ? 'is-urgent' : ''} console-desktop-tag`}
                  title={`${SLOT_DISPLAY_NAMES[activeSlotToday]} closes at ${activeSlotState.end} (${daySchedule.timezone})`}
                >
                  <span className="live-dot" aria-hidden="true" />
                  <span>
                    {SLOT_META[activeSlotToday].short} ·{' '}
                    {formatCountdown(activeSlotState.remainingMs)} left
                  </span>
                </span>
              )}
              {isToday && !activeSlotToday && (
                <span className="status-tag is-between console-desktop-tag">
                  <ClockIcon size={11} />
                  <span>
                    {SLOT_META[daySchedule.nextOpening.slot].short} opens at{' '}
                    {daySchedule.nextOpening.start}
                  </span>
                </span>
              )}
              {isLockedPast && (
                <span
                  className="status-tag is-locked"
                  title="Read-only history — only today's active time block can be logged."
                >
                  <LockIcon size={11} />
                  <span>Read-only</span>
                </span>
              )}
              {isFuture && <span className="status-tag is-locked">Upcoming</span>}
              {weekend && <span className="status-tag is-bonus">Weekend Bonus</span>}
              {currentUser && (
                <span className="status-tag is-week console-desktop-tag">Week {sampleWeek}</span>
              )}
              {isSubsetVisible && (
                <span
                  className="status-tag is-subset"
                  title={`Complete any ${effectiveRequired} of your ${visibleExercises.length} visible workouts to finish a session`}
                >
                  Pick {effectiveRequired}/{visibleExercises.length}
                </span>
              )}
              {fullDayDone && <span className="status-tag is-emerald">3/3 Sweep</span>}
            </div>
          </div>

          <div className="date-nav">
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                triggerHaptic('tap');
                onSelectDate(addDays(selectedDate, -1));
              }}
              aria-label="Previous day"
            >
              <ChevronLeftIcon size={16} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm date-today-btn"
              onClick={() => {
                triggerHaptic('tap');
                onSelectDate(todayKey);
              }}
              disabled={isToday}
            >
              Today
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                triggerHaptic('tap');
                onSelectDate(addDays(selectedDate, 1));
              }}
              disabled={selectedDate >= todayKey}
              aria-label="Next day"
            >
              <ChevronRightIcon size={16} />
            </button>
          </div>
        </div>

        {currentUser && currentStats ? (
          isLockedPast ? (
            <p className="console-sub console-lock-note">
              <LockIcon size={13} />
              <span>
                Read-only history — only today’s active block can be logged.{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    triggerHaptic('tap');
                    onSelectDate(todayKey);
                  }}
                >
                  Jump to Today
                </button>
              </span>
            </p>
          ) : (
            <div className="console-meta-bar">
              <span className="console-meta-item console-meta-user">
                <strong>{currentUser.name}</strong>’s targets
              </span>
              <span className="console-meta-sep" aria-hidden="true">
                ·
              </span>
              {currentStats.currentStreak > 0 ? (
                <span className="console-meta-item inline-streak">
                  <FlameIcon size={13} />
                  <span>
                    {currentStats.currentStreak}-day streak
                    {currentStats.streakAtRiskToday && isToday ? (
                      <span className="console-risk-note"> — extend today</span>
                    ) : null}
                  </span>
                </span>
              ) : (
                <span className="console-meta-item">Start a streak today</span>
              )}
              <span className="status-tag is-week console-mobile-week">Wk {sampleWeek}</span>
              {isToday && weeklyProgression && weeklyProgression.progressingCount > 0 ? (
                <span className="console-meta-item progression-hint">
                  <span className="console-meta-sep" aria-hidden="true">
                    ·
                  </span>
                  {weeklyProgression.allHolding ? (
                    <>
                      <span>Holding pace</span>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={onOpenTargetsSettings}
                      >
                        Settings
                      </button>
                    </>
                  ) : weeklyProgression.leveledUpThisWeek ? (
                    <>
                      <span>New week</span>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={onOpenTargetsSettings}
                      >
                        Adjust
                      </button>
                    </>
                  ) : weeklyProgression.unlocked ? (
                    <span>
                      {weeklyProgression.qualifyingDays}/{weeklyProgression.requiredDays}d ·
                      Monday unlocked
                    </span>
                  ) : (
                    <span>
                      {weeklyProgression.qualifyingDays}/{weeklyProgression.requiredDays}d toward
                      Monday
                    </span>
                  )}
                </span>
              ) : null}
              {showClubTzHint ? (
                <span className="console-meta-item club-tz-hint">
                  <span className="console-meta-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>{daySchedule.timezone}</span>
                </span>
              ) : null}
            </div>
          )
        ) : (
          <p className="console-sub">
            Read-only board.{' '}
            <button type="button" className="link-btn" onClick={() => onOpenAuth('register')}>
              Join with your pace
            </button>{' '}
            or{' '}
            <button type="button" className="link-btn" onClick={() => onOpenAuth('login')}>
              sign in
            </button>{' '}
            to log sets.
          </p>
        )}

        {isToday && !activeSlotToday && (
          <div className="console-gap-banner" role="status">
            <ClockIcon size={13} />
            <span>
              Between blocks —{' '}
              <strong>{SLOT_DISPLAY_NAMES[daySchedule.nextOpening.slot]}</strong> opens at{' '}
              <strong>{daySchedule.nextOpening.start}</strong>
              {daySchedule.nextOpening.tomorrow
                ? ' tomorrow'
                : ` (in ${formatCountdown(daySchedule.nextOpening.msUntilOpen)})`}
              {showClubTzHint ? ` · ${daySchedule.timezone}` : ''}.
            </span>
          </div>
        )}

        <div
          className="daily-progress-strip"
          aria-label={`Daily completion: ${completedSlotsCount} of 3 sessions complete`}
        >
          {SESSION_PERIODS.map((slot) => {
            const st = slotStatuses[slot];
            const ratio = Math.min(1, st.requiredCount > 0 ? st.completedCount / st.requiredCount : 0);
            return (
              <div key={slot} className="daily-progress-track">
                <div
                  className={`daily-progress-fill is-${slot} ${st.done ? 'is-done' : ''}`}
                  style={{ transform: `scaleX(${ratio})` }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile reactive AM / PM / Night switcher */}
      <div className="mobile-session-tabs" role="tablist" aria-label="Select daily session">
        {SESSION_PERIODS.map((slot) => {
          const { short, Icon } = SLOT_META[slot];
          const st = slotStatuses[slot];
          const slotState = getSlotStateForDate(selectedDate, slot, daySchedule);
          const isSlotLive = isToday && slotState.status === 'open';
          const isSlotClosed = !isFuture && slotState.status === 'closed';
          const isSlotUpcoming = isFuture || slotState.status === 'upcoming';
          const isSelected = mobilePeriod === slot;
          return (
            <button
              key={slot}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={[
                'mobile-slot-tab',
                `is-${slot}`,
                isSelected && 'is-selected',
                st.done && 'is-done',
                isSlotLive && 'is-live',
                isSlotLive && slotState.isUrgent && 'is-urgent',
                isSlotClosed && 'is-closed',
                isSlotUpcoming && 'is-upcoming',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => {
                triggerHaptic('tap');
                setMobilePeriod(slot);
              }}
            >
              {isSlotLive ? (
                <span className="live-dot" aria-hidden="true" />
              ) : (
                <Icon size={14} />
              )}
              <span className="mobile-slot-label">{short}</span>
              <span className="mobile-slot-badge">
                {st.done ? (
                  <>
                    <CheckIcon size={10} />
                    {st.bonusCount > 0 ? (
                      <span className="mobile-slot-bonus">+{st.bonusCount}</span>
                    ) : null}
                  </>
                ) : isSlotClosed ? (
                  <LockIcon size={10} />
                ) : (
                  `${st.completedCount}/${st.requiredCount}`
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div
        className="session-split-grid is-three"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {SESSION_PERIODS.map(renderSessionCard)}
      </div>

      {timedExercises.length > 0 && (
        <HangTimer
          timedExercises={timedExercises}
          currentUser={currentUser}
          selectedDate={selectedDate}
          todayKey={todayKey}
          daySchedule={daySchedule}
          dayLog={dayLog}
          startSignal={timerStartSignal}
          onLogTimedExercise={onLogTimedExercise}
        />
      )}
    </section>
  );
}
