import type { ExerciseDefinition, Member, SessionPeriod } from '../types';
import type { DayWindowSchedule } from '../lib/dates';
import {
  formatExerciseAmount,
  getActiveExercises,
  getEffectiveRequiredCount,
  getInitials,
  getUserExerciseTarget,
  getVisibleExercisesForUser,
} from '../lib/stats';
import {
  CheckIcon,
  ClockIcon,
  ExerciseGlyph,
  ShareIosIcon,
  SmartphoneIcon,
} from './Icons';

interface WelcomeLaunchpadProps {
  clubName: string;
  currentUser: Member;
  exercises: ExerciseDefinition[];
  requiredExercisesPerSession?: number;
  todayKey: string;
  daySchedule: DayWindowSchedule;
  onStartStopwatch: () => void;
  onCheckFirstSession: (period: SessionPeriod) => void;
  onDismiss: () => void;
}

const PERIOD_TITLE: Record<SessionPeriod, string> = {
  am: 'Morning AM',
  pm: 'Afternoon PM',
  night: 'Night',
};

export function WelcomeLaunchpad({
  clubName,
  currentUser,
  exercises,
  requiredExercisesPerSession,
  todayKey,
  daySchedule,
  onStartStopwatch,
  onCheckFirstSession,
  onDismiss,
}: WelcomeLaunchpadProps) {
  const activeSlot = daySchedule.activeSlot;
  const activeExercises = getActiveExercises(exercises);
  const effectiveRequired = getEffectiveRequiredCount(
    activeExercises.length,
    requiredExercisesPerSession,
  );
  const visibleExercises = getVisibleExercisesForUser(
    activeExercises,
    currentUser.hiddenExerciseIds,
    requiredExercisesPerSession,
  );
  const isSubsetCatalog = visibleExercises.length > effectiveRequired;
  const firstTimed = visibleExercises.find((ex) => ex.unit === 'seconds') ?? null;
  const firstTimedTarget = firstTimed
    ? getUserExerciseTarget(currentUser, firstTimed, todayKey).target
    : null;

  return (
    <section
      className="panel welcome-launchpad"
      aria-label={`Welcome to ${clubName}`}
    >
      <div className="launchpad-head">
        <div className="launchpad-identity">
          <span
            className="avatar-dot avatar-sm"
            style={{ backgroundColor: currentUser.color }}
            aria-hidden="true"
          >
            {getInitials(currentUser.name)}
          </span>
          <div>
            <div className="launchpad-title-row">
              <h2>You’re on the board, {currentUser.name}</h2>
              <span className="status-tag is-emerald">Week 1 Ready</span>
            </div>
            <p className="panel-sub">
              Check off your first exercise below—this welcome checklist clears automatically once
              you log.
            </p>
          </div>
        </div>

        <button type="button" className="btn btn-ghost btn-xs" onClick={onDismiss}>
          Got it
        </button>
      </div>

      <div className="launchpad-body">
        <div className="launchpad-main">
          <div className="launchpad-checklist">
            <div className="launchpad-step is-done">
              <span className="launchpad-step-mark" aria-hidden="true">
                <CheckIcon size={11} />
              </span>
              <div className="launchpad-step-copy">
                <span className="launchpad-step-label">
                  {isSubsetCatalog
                    ? `Active Week 1 targets (pick any ${effectiveRequired} of ${visibleExercises.length} per set)`
                    : 'Active Week 1 targets (per set)'}
                </span>
                <div className="launchpad-target-pills">
                  {visibleExercises.map((ex) => {
                    const { target } = getUserExerciseTarget(currentUser, ex, todayKey);
                    return (
                      <span key={ex.id} className="launchpad-target-chip">
                        <ExerciseGlyph kind={ex.icon} size={13} className="exercise-icon" />
                        <strong>{formatExerciseAmount(target, ex.unit)}</strong>
                        <span>{ex.name}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="launchpad-step">
              <span className="launchpad-step-mark is-open" aria-hidden="true">
                2
              </span>
              <div className="launchpad-step-copy">
                <span className="launchpad-step-label">
                  Log your first set to kick off your Day 1 streak
                </span>
                <div className="launchpad-actions">
                  {firstTimed && firstTimedTarget !== null && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={onStartStopwatch}
                    >
                      <ExerciseGlyph kind={firstTimed.icon} size={14} />
                      <span>
                        Run {firstTimedTarget}s {firstTimed.name} Stopwatch
                      </span>
                    </button>
                  )}

                  {activeSlot ? (
                    <button
                      type="button"
                      className={`btn ${firstTimed ? 'btn-secondary' : 'btn-primary'} btn-sm`}
                      onClick={() => onCheckFirstSession(activeSlot)}
                    >
                      <CheckIcon size={14} />
                      <span>
                        {isSubsetCatalog
                          ? `Complete ${effectiveRequired} for ${PERIOD_TITLE[activeSlot]}`
                          : `Mark ${PERIOD_TITLE[activeSlot]} Done`}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled
                    >
                      <ClockIcon size={14} />
                      <span>
                        {PERIOD_TITLE[daySchedule.nextOpening.slot]} opens at{' '}
                        {daySchedule.nextOpening.start}
                        {daySchedule.nextOpening.tomorrow ? ' tomorrow' : ''}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="launchpad-ios-tip">
          <div className="launchpad-ios-head">
            <SmartphoneIcon size={15} />
            <h3>Install on iPhone Home Screen</h3>
          </div>
          <p className="launchpad-ios-copy">
            Open {clubName} in <strong>Safari</strong>, tap{' '}
            <span className="ios-share-inline">
              <ShareIosIcon size={12} />
              <strong>Share</strong>
            </span>
            , then choose <strong>Add to Home Screen</strong> for one-tap daily check-ins.
          </p>
        </div>
      </div>
    </section>
  );
}
