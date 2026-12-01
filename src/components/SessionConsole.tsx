import { useEffect, useRef, useState } from 'react';
import type {
  DayLog,
  ExerciseDefinition,
  Member,
  MemberStats,
  SessionPeriod,
} from '../types';
import { SESSION_PERIODS } from '../types';
import {
  addDays,
  formatLongDate,
  isEditableDate,
  isLockedPastDate,
  isWeekendKey,
} from '../lib/dates';
import { triggerHaptic } from '../lib/audio';
import {
  formatExerciseAmount,
  formatWeeklyIncrement,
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
  requiredExercisesPerSession?: number;
  selectedDate: string;
  todayKey: string;
  dayLog: DayLog;
  timerStartSignal?: number;
  onSelectDate: (dateKey: string) => void;
  onToggleExercise: (period: SessionPeriod, exerciseId: string) => void;
  onToggleWholeSession: (period: SessionPeriod) => void;
  onLogTimedExercise: (period: SessionPeriod, exerciseId: string) => void;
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
  requiredExercisesPerSession,
  selectedDate,
  todayKey,
  dayLog,
  timerStartSignal,
  onSelectDate,
  onToggleExercise,
  onToggleWholeSession,
  onLogTimedExercise,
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

  const isToday = selectedDate === todayKey;
  const isFuture = selectedDate > todayKey;
  const isLockedPast = isLockedPastDate(selectedDate, todayKey);
  const dateEditable = isEditableDate(selectedDate, todayKey);
  const weekend = isWeekendKey(selectedDate);
  const canEdit = Boolean(currentUser) && dateEditable;
  const lockTooltip = isLockedPast
    ? 'Locked — you can only edit logs for today and yesterday.'
    : isFuture
      ? 'Cannot log future dates.'
      : undefined;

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

  // Smart default stopwatch & mobile tab slot based on time of day & completion
  const hour = new Date().getHours();
  const preferredByHour: SessionPeriod = hour < 12 ? 'am' : hour < 18 ? 'pm' : 'night';
  const defaultTimerPeriod: SessionPeriod =
    !slotStatuses[preferredByHour].done
      ? preferredByHour
      : (SESSION_PERIODS.find((p) => !slotStatuses[p].done) ?? preferredByHour);

  const [mobilePeriod, setMobilePeriod] = useState<SessionPeriod>(defaultTimerPeriod);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastFocusKeyRef = useRef(`${currentUser?.id ?? 'guest'}:${selectedDate}`);

  // When switching days or signing in, refocus the smartest incomplete period on mobile
  useEffect(() => {
    const focusKey = `${currentUser?.id ?? 'guest'}:${selectedDate}`;
    if (lastFocusKeyRef.current !== focusKey) {
      lastFocusKeyRef.current = focusKey;
      setMobilePeriod(defaultTimerPeriod);
    }
  }, [currentUser?.id, selectedDate, defaultTimerPeriod]);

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
    const masterLabel = !currentUser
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
    const masterTitle = !currentUser
      ? 'Create an account to log sessions'
      : status.done
        ? `Uncheck ${title} (${status.completedCount} logged)`
        : isSubsetVisible && nextToCheck.length > 0
          ? `Check ${nextToCheck.map((e) => e.name).join(', ')} to finish ${title} (${status.requiredCount}/${status.requiredCount})`
          : `Mark ${title} workouts done`;

    return (
      <div
        key={period}
        className={`session-panel is-${period} ${status.done ? 'is-complete' : ''} ${isMobileActive ? 'is-mobile-active' : ''}`}
      >
        <div className="session-head">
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

          <button
            type="button"
            className={`session-master-btn is-${period} ${status.done ? 'is-checked' : ''} ${isLockedPast ? 'is-locked' : ''}`}
            onClick={() => (currentUser ? onToggleWholeSession(period) : onOpenAuth('register'))}
            disabled={!dateEditable}
            title={lockTooltip ?? masterTitle}
          >
            {isLockedPast ? <LockIcon size={12} /> : <CheckIcon size={13} />}
            <span>
              {isLockedPast
                ? status.done
                  ? `${short} Done`
                  : 'Locked'
                : masterLabel}
            </span>
          </button>
        </div>

        <div className="exercise-list" role="group" aria-label={`${title} exercises`}>
          {slotExercises.map((ex) => {
            const entry = session.exercises[ex.id];
            const checked = Boolean(entry?.completed);
            const isHiddenExercise = !visibleIdSet.has(ex.id);
            const { target } = getUserExerciseTarget(currentUser, ex, selectedDate);
            const shownTarget = checked && entry?.target ? entry.target : target;

            return (
              <button
                key={ex.id}
                type="button"
                className={`exercise-row ${checked ? 'is-checked' : ''} ${isHiddenExercise ? 'is-hidden-logged' : ''}`}
                onClick={() =>
                  currentUser ? onToggleExercise(period, ex.id) : onOpenAuth('register')
                }
                disabled={!dateEditable}
                title={lockTooltip}
                aria-pressed={checked}
              >
                <span className="exercise-check">
                  {checked && <CheckIcon size={12} />}
                </span>
                <ExerciseGlyph kind={ex.icon} size={15} className="exercise-icon" />
                <span className="exercise-label">
                  <strong>{formatExerciseAmount(shownTarget, ex.unit)}</strong> {ex.name}
                </span>
                <span className="exercise-state">
                  {!currentUser
                    ? checked
                      ? 'Done'
                      : dateEditable
                        ? 'Join to log'
                        : ''
                    : checked
                      ? isHiddenExercise
                        ? 'Done · Hidden'
                        : 'Done'
                      : ''}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const progressingExercises = visibleExercises.filter((e) => e.weeklyIncrement > 0);
  const fullProgressionNote = progressingExercises
    .map((e) => `${e.name} ${formatWeeklyIncrement(e.weeklyIncrement, e.unit)}`)
    .join(' · ');
  const progressionNote =
    progressingExercises.length > 4
      ? `${progressingExercises
          .slice(0, 4)
          .map((e) => `${e.name} ${formatWeeklyIncrement(e.weeklyIncrement, e.unit)}`)
          .join(' · ')} +${progressingExercises.length - 4} more`
      : fullProgressionNote;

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
            {isToday && <span className="status-tag is-today">Today</span>}
            {!isToday && dateEditable && <span className="status-tag is-past">Backfill</span>}
            {isLockedPast && (
              <span className="status-tag is-locked" title={lockTooltip}>
                <LockIcon size={11} />
                <span>Locked · Read-only</span>
              </span>
            )}
            {isFuture && <span className="status-tag is-locked">Upcoming</span>}
            {weekend && <span className="status-tag is-bonus">Weekend Bonus</span>}
            {currentUser && <span className="status-tag is-week">Week {sampleWeek}</span>}
            {isSubsetVisible && (
              <span
                className="status-tag is-subset"
                title={`Complete any ${effectiveRequired} of your ${visibleExercises.length} visible workouts to finish a session`}
              >
                Pick {effectiveRequired} of {visibleExercises.length}
              </span>
            )}
            {fullDayDone && <span className="status-tag is-emerald">3/3 Sweep</span>}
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
              className="btn btn-ghost btn-sm"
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
                Read-only history — logs can only be edited for today and yesterday.{' '}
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
            <p className="console-sub">
              <strong>{currentUser.name}</strong>’s targets
              {' · '}
              {currentStats.currentStreak > 0 ? (
                <span className="inline-streak">
                  <FlameIcon size={13} />
                  {currentStats.currentStreak}-day streak
                  {currentStats.streakAtRiskToday && isToday ? ' — complete today to extend' : ''}
                </span>
              ) : (
                <span>Start a new streak today</span>
              )}
              {progressionNote ? (
                <span className="progression-hint" title={fullProgressionNote}>
                  {' '}
                  · {progressionNote}
                </span>
              ) : null}
            </p>
          )
        ) : (
          <p className="console-sub">
            Browsing the live board in read-only mode.{' '}
            <button type="button" className="link-btn" onClick={() => onOpenAuth('register')}>
              Join with your own starting numbers
            </button>{' '}
            or{' '}
            <button type="button" className="link-btn" onClick={() => onOpenAuth('login')}>
              sign in
            </button>{' '}
            to log sessions.
          </p>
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
          const isSelected = mobilePeriod === slot;
          return (
            <button
              key={slot}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`mobile-slot-tab is-${slot} ${isSelected ? 'is-selected' : ''} ${st.done ? 'is-done' : ''}`}
              onClick={() => {
                triggerHaptic('tap');
                setMobilePeriod(slot);
              }}
            >
              <Icon size={14} />
              <span className="mobile-slot-label">{short}</span>
              <span className="mobile-slot-badge">
                {st.done ? (
                  <>
                    <CheckIcon size={10} />
                    {st.bonusCount > 0 ? (
                      <span className="mobile-slot-bonus">+{st.bonusCount}</span>
                    ) : null}
                  </>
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
          dayLog={dayLog}
          defaultPeriod={defaultTimerPeriod}
          syncedPeriod={mobilePeriod}
          canEdit={canEdit}
          startSignal={timerStartSignal}
          onChangeTargetPeriod={setMobilePeriod}
          onLogTimedExercise={onLogTimedExercise}
        />
      )}
    </section>
  );
}
