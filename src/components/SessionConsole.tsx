import type {
  DayLog,
  ExerciseDefinition,
  Member,
  MemberStats,
  SessionPeriod,
} from '../types';
import { SESSION_PERIODS } from '../types';
import { addDays, formatLongDate, isWeekendKey } from '../lib/dates';
import {
  formatExerciseAmount,
  formatWeeklyIncrement,
  getActiveExercises,
  getSlotStatus,
  getUserExerciseTarget,
} from '../lib/stats';
import { HangTimer } from './HangTimer';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExerciseGlyph,
  FlameIcon,
  MoonNightIcon,
  SunAmIcon,
  SunsetPmIcon,
} from './Icons';

interface SessionConsoleProps {
  currentUser: Member | null;
  currentStats: MemberStats | null;
  exercises: ExerciseDefinition[];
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
  const timedExercises = activeExercises.filter((e) => e.unit === 'seconds');

  const isToday = selectedDate === todayKey;
  const isFuture = selectedDate > todayKey;
  const weekend = isWeekendKey(selectedDate);
  const canEdit = Boolean(currentUser) && !isFuture;

  const slotStatuses = {
    am: getSlotStatus(dayLog.am, activeExercises),
    pm: getSlotStatus(dayLog.pm, activeExercises),
    night: getSlotStatus(dayLog.night, activeExercises),
  };
  const fullDayDone =
    Boolean(currentUser) && slotStatuses.am.done && slotStatuses.pm.done && slotStatuses.night.done;

  // Smart default stopwatch slot based on time of day & completion
  const hour = new Date().getHours();
  const preferredByHour: SessionPeriod = hour < 12 ? 'am' : hour < 18 ? 'pm' : 'night';
  const defaultTimerPeriod: SessionPeriod =
    !slotStatuses[preferredByHour].done
      ? preferredByHour
      : (SESSION_PERIODS.find((p) => !slotStatuses[p].done) ?? preferredByHour);

  // User's week number based on first active exercise
  const sampleWeek =
    currentUser && activeExercises[0]
      ? getUserExerciseTarget(currentUser, activeExercises[0], selectedDate).weekNumber
      : 1;

  const renderSessionCard = (period: SessionPeriod) => {
    const { title, short, Icon } = SLOT_META[period];
    const session = dayLog[period];
    const status = slotStatuses[period];

    return (
      <div key={period} className={`session-panel is-${period} ${status.done ? 'is-complete' : ''}`}>
        <div className="session-head">
          <div className="session-title-group">
            <span className={`period-badge is-${period}`}>
              <Icon size={14} />
              <span>{title}</span>
            </span>
            <span className="session-count">
              {status.completedCount}/{status.totalCount}
            </span>
          </div>

          <button
            type="button"
            className={`session-master-btn is-${period} ${status.done ? 'is-checked' : ''}`}
            onClick={() => (currentUser ? onToggleWholeSession(period) : onOpenAuth('register'))}
            disabled={isFuture}
          >
            <CheckIcon size={13} />
            <span>
              {!currentUser ? 'Join' : status.done ? `${short} Done` : `All ${short}`}
            </span>
          </button>
        </div>

        <div className="exercise-list" role="group" aria-label={`${title} exercises`}>
          {activeExercises.map((ex) => {
            const entry = session.exercises[ex.id];
            const checked = Boolean(entry?.completed);
            const { target } = getUserExerciseTarget(currentUser, ex, selectedDate);
            const shownTarget = checked && entry?.target ? entry.target : target;

            return (
              <button
                key={ex.id}
                type="button"
                className={`exercise-row ${checked ? 'is-checked' : ''}`}
                onClick={() =>
                  currentUser ? onToggleExercise(period, ex.id) : onOpenAuth('register')
                }
                disabled={isFuture}
                aria-pressed={checked}
              >
                <span className="exercise-check">
                  {checked && <CheckIcon size={11} />}
                </span>
                <ExerciseGlyph kind={ex.icon} size={14} className="exercise-icon" />
                <span className="exercise-label">
                  <strong>{formatExerciseAmount(shownTarget, ex.unit)}</strong> {ex.name}
                </span>
                <span className="exercise-state">
                  {!currentUser ? 'Join to log' : checked ? 'Done' : ''}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const progressionNote = activeExercises
    .filter((e) => e.weeklyIncrement > 0)
    .map((e) => `${e.name} ${formatWeeklyIncrement(e.weeklyIncrement, e.unit)}`)
    .join(' · ');

  return (
    <section className="panel console-panel" aria-label="Daily session check-in">
      <div className="console-header">
        <div className="console-date-block">
          <div className="console-title-row">
            <h1>{formatLongDate(selectedDate)}</h1>
            {isToday && <span className="status-tag is-today">Today</span>}
            {!isToday && !isFuture && <span className="status-tag is-past">Backfill</span>}
            {weekend && <span className="status-tag is-bonus">Weekend Bonus</span>}
            {currentUser && <span className="status-tag is-week">Week {sampleWeek}</span>}
            {fullDayDone && <span className="status-tag is-emerald">3/3 Sweep</span>}
          </div>

          {currentUser && currentStats ? (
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
              {progressionNote ? <span className="progression-hint"> · {progressionNote}</span> : null}
            </p>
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
        </div>

        <div className="date-nav">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onSelectDate(addDays(selectedDate, -1))}
            aria-label="Previous day"
          >
            <ChevronLeftIcon size={16} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onSelectDate(todayKey)}
            disabled={isToday}
          >
            Today
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onSelectDate(addDays(selectedDate, 1))}
            disabled={selectedDate >= todayKey}
            aria-label="Next day"
          >
            <ChevronRightIcon size={16} />
          </button>
        </div>
      </div>

      <div className="session-split-grid is-three">
        {SESSION_PERIODS.map(renderSessionCard)}
      </div>

      {timedExercises.length > 0 && (
        <HangTimer
          timedExercises={timedExercises}
          currentUser={currentUser}
          selectedDate={selectedDate}
          dayLog={dayLog}
          defaultPeriod={defaultTimerPeriod}
          canEdit={canEdit}
          startSignal={timerStartSignal}
          onLogTimedExercise={onLogTimedExercise}
        />
      )}
    </section>
  );
}
