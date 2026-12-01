import type {
  DayLog,
  ExerciseKey,
  Member,
  MemberStats,
  RoutineTargets,
  SessionPeriod,
} from '../types';
import { addDays, formatLongDate, isWeekendKey } from '../lib/dates';
import { getSessionProgress, isSessionComplete } from '../lib/stats';
import { HangTimer } from './HangTimer';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FlameIcon,
  PullUpIcon,
  PushUpIcon,
  StopwatchIcon,
  SunAmIcon,
  SunsetPmIcon,
} from './Icons';

interface SessionConsoleProps {
  currentUser: Member | null;
  currentStats: MemberStats | null;
  selectedDate: string;
  todayKey: string;
  dayLog: DayLog;
  targets: RoutineTargets;
  onSelectDate: (dateKey: string) => void;
  onToggleExercise: (period: SessionPeriod, exercise: ExerciseKey) => void;
  onToggleWholeSession: (period: SessionPeriod) => void;
  onLogHangFromTimer: (period: SessionPeriod) => void;
  onOpenAuth: () => void;
}

export function SessionConsole({
  currentUser,
  currentStats,
  selectedDate,
  todayKey,
  dayLog,
  targets,
  onSelectDate,
  onToggleExercise,
  onToggleWholeSession,
  onLogHangFromTimer,
  onOpenAuth,
}: SessionConsoleProps) {
  const isToday = selectedDate === todayKey;
  const isFuture = selectedDate > todayKey;
  const weekend = isWeekendKey(selectedDate);
  const canEdit = Boolean(currentUser) && !isFuture;

  const amDone = isSessionComplete(dayLog.am);
  const pmDone = isSessionComplete(dayLog.pm);
  const amProgress = getSessionProgress(dayLog.am);
  const pmProgress = getSessionProgress(dayLog.pm);
  const fullDayDone = Boolean(currentUser) && amDone && pmDone;

  const currentHour = new Date().getHours();
  const defaultHangPeriod: SessionPeriod =
    !dayLog.am.hang && (currentHour < 13 || dayLog.pm.hang)
      ? 'am'
      : !dayLog.pm.hang
        ? 'pm'
        : currentHour < 13
          ? 'am'
          : 'pm';

  const exercises: Array<{
    key: ExerciseKey;
    label: string;
    Icon: typeof PullUpIcon;
  }> = [
    { key: 'pullUps', label: `${targets.pullUps}× Pull-ups`, Icon: PullUpIcon },
    { key: 'hang', label: `${targets.hangSeconds}s Dead Hang`, Icon: StopwatchIcon },
    { key: 'pushUps', label: `${targets.pushUps}× Push-ups`, Icon: PushUpIcon },
  ];

  const renderSessionCard = (period: SessionPeriod) => {
    const isAm = period === 'am';
    const session = dayLog[period];
    const done = isAm ? amDone : pmDone;
    const count = isAm ? amProgress : pmProgress;

    return (
      <div className={`session-panel is-${period} ${done ? 'is-complete' : ''}`}>
        <div className="session-head">
          <div className="session-title-group">
            <span className={`period-badge is-${period}`}>
              {isAm ? <SunAmIcon size={14} /> : <SunsetPmIcon size={14} />}
              <span>{isAm ? 'Morning · AM' : 'Afternoon · PM'}</span>
            </span>
            <span className="session-count">{count}/3</span>
          </div>

          <button
            type="button"
            className={`session-master-btn is-${period} ${done ? 'is-checked' : ''}`}
            onClick={() => (currentUser ? onToggleWholeSession(period) : onOpenAuth())}
            disabled={isFuture}
          >
            <CheckIcon size={14} />
            <span>
              {!currentUser
                ? `Sign in for ${period.toUpperCase()}`
                : done
                  ? `${period.toUpperCase()} Done`
                  : `Complete ${period.toUpperCase()}`}
            </span>
          </button>
        </div>

        <div className="exercise-list" role="group" aria-label={`${period.toUpperCase()} exercises`}>
          {exercises.map(({ key, label, Icon }) => {
            const checked = session[key];
            return (
              <button
                key={key}
                type="button"
                className={`exercise-row ${checked ? 'is-checked' : ''}`}
                onClick={() => (currentUser ? onToggleExercise(period, key) : onOpenAuth())}
                disabled={isFuture}
                aria-pressed={checked}
              >
                <span className="exercise-check">
                  {checked && <CheckIcon size={12} />}
                </span>
                <Icon size={15} className="exercise-icon" />
                <span className="exercise-label">{label}</span>
                <span className="exercise-state">
                  {!currentUser ? 'Sign in' : checked ? 'Logged' : 'Tap'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section className="panel console-panel" aria-label="Daily session check-in">
      <div className="console-header">
        <div className="console-date-block">
          <div className="console-title-row">
            <h1>{formatLongDate(selectedDate)}</h1>
            {isToday && <span className="status-tag is-today">Today</span>}
            {!isToday && !isFuture && <span className="status-tag is-past">Backfill</span>}
            {weekend && <span className="status-tag is-bonus">Weekend Bonus</span>}
            {fullDayDone && <span className="status-tag is-emerald">Full Day Complete</span>}
          </div>

          {currentUser && currentStats ? (
            <p className="console-sub">
              Signed in as <strong>{currentUser.name}</strong> (@{currentUser.username})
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
            </p>
          ) : (
            <p className="console-sub">
              Viewing office board in read-only mode.{' '}
              <button type="button" className="link-btn" onClick={onOpenAuth}>
                Sign in or create an account
              </button>{' '}
              to check off your sessions.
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

      <div className="session-split-grid">
        {renderSessionCard('am')}
        {renderSessionCard('pm')}
      </div>

      <HangTimer
        targetSeconds={targets.hangSeconds}
        defaultPeriod={defaultHangPeriod}
        amHangDone={dayLog.am.hang}
        pmHangDone={dayLog.pm.hang}
        onLogHang={(period) => {
          if (canEdit) {
            onLogHangFromTimer(period);
          }
        }}
      />
    </section>
  );
}
