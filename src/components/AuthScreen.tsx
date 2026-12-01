import type { ClubSettings, ExerciseDefinition, Member } from '../types';
import type { AuthMode } from '../lib/routing';
import { getAuthReturnAction } from '../lib/routing';
import {
  formatExerciseAmount,
  getActiveExercises,
  getEffectiveRequiredCount,
  getUserExerciseTarget,
} from '../lib/stats';
import { AuthPanel } from './AuthPanel';
import { ArrowLeftIcon, ArrowRightIcon } from './Icons';

export interface AuthScreenProps {
  clubName: string;
  mode: AuthMode;
  isFirstSetup: boolean;
  canBrowseBoard: boolean;
  cameFromBoard: boolean;
  requiresInviteCode: boolean;
  exercises: ExerciseDefinition[];
  members: Member[];
  settings: ClubSettings;
  todayKey: string;
  onChangeMode: (mode: AuthMode) => void;
  onLogin: (username: string, password: string) => Promise<void>;
  onRegister: (input: {
    username: string;
    password: string;
    name: string;
    role: string;
    color: string;
    inviteCode?: string;
    baselines: Record<string, number>;
  }) => Promise<void>;
  onBrowseBoard: () => void;
}

export function AuthScreen({
  clubName,
  mode,
  isFirstSetup,
  canBrowseBoard,
  cameFromBoard,
  requiresInviteCode,
  exercises,
  members,
  settings,
  todayKey,
  onChangeMode,
  onLogin,
  onRegister,
  onBrowseBoard,
}: AuthScreenProps) {
  const effectiveMode: AuthMode = isFirstSetup ? 'register' : mode;
  const returnAction = getAuthReturnAction({ canBrowseBoard }, cameFromBoard);

  const activeExercises = getActiveExercises(exercises);
  const effectiveRequired = getEffectiveRequiredCount(
    activeExercises.length,
    settings.requiredExercisesPerSession,
  );
  const isSubsetCatalog = activeExercises.length > effectiveRequired;
  const formulaSummary = activeExercises
    .slice(0, 4)
    .map((ex) => {
      const { target } = getUserExerciseTarget(null, ex, todayKey);
      return `${formatExerciseAmount(target, ex.unit)} ${ex.name}`;
    })
    .join(' · ');

  const scheduleLabel = settings.schedule === 'weekdays' ? 'Mon–Fri streaks' : '7-day streaks';
  const streakRuleLabel =
    settings.streakRule === 'full'
      ? 'All 3 sessions (AM + PM + Night)'
      : settings.streakRule === 'two'
        ? '2+ of 3 sessions daily'
        : 'Any 1+ session daily';

  const brandContent = (
    <>
      <span className="auth-brand-mark">
        <img
          src="/logo-128.png?v=3"
          alt=""
          className="brand-logo-img"
          width={48}
          height={48}
        />
      </span>
      <span className="auth-brand-copy">
        <span className="auth-brand-name">{clubName}</span>
        {formulaSummary && (
          <span className="auth-brand-formula">
            {isSubsetCatalog
              ? `Pick ${effectiveRequired} of ${activeExercises.length} workouts · 3×/day`
              : `${formulaSummary}${activeExercises.length > 4 ? ` +${activeExercises.length - 4}` : ''} · 3×/day`}
          </span>
        )}
      </span>
    </>
  );

  return (
    <div
      className={`auth-screen ${effectiveMode === 'register' ? 'is-onboarding' : 'is-signin'}`}
    >
      <div className="auth-screen-inner">
        {returnAction === 'back-to-board' && (
          <div className="auth-screen-topbar">
            <button type="button" className="auth-back-link" onClick={onBrowseBoard}>
              <ArrowLeftIcon size={15} />
              <span>Back to Board</span>
            </button>
          </div>
        )}

        <header className="auth-brand-header">
          {canBrowseBoard ? (
            <button
              type="button"
              className="auth-brand-btn"
              onClick={onBrowseBoard}
              aria-label={`${clubName} — browse board`}
            >
              {brandContent}
            </button>
          ) : (
            <div className="auth-brand-lockup">{brandContent}</div>
          )}
        </header>

        <main className="auth-screen-main">
          <AuthPanel
            clubName={clubName}
            isFirstSetup={isFirstSetup}
            requiresInviteCode={requiresInviteCode}
            exercises={exercises}
            members={members}
            settings={settings}
            todayKey={todayKey}
            defaultMode={effectiveMode}
            onModeChange={onChangeMode}
            onLogin={onLogin}
            onRegister={onRegister}
          />
        </main>

        {returnAction === 'browse-board' && (
          <footer className="auth-screen-footer">
            <button
              type="button"
              className="btn btn-secondary btn-sm auth-browse-btn"
              onClick={onBrowseBoard}
            >
              <span>Browse Board (Read-Only)</span>
              <ArrowRightIcon size={14} />
            </button>
            <p className="auth-footer-note">
              Preview today’s office roll call, calendar &amp; standings without signing in.
            </p>
          </footer>
        )}

        {returnAction === 'back-to-board' && (
          <footer className="auth-screen-footer is-quiet">
            <span className="auth-footer-note">
              {scheduleLabel} · {streakRuleLabel}
            </span>
            <button type="button" className="link-btn" onClick={onBrowseBoard}>
              Back to Board
            </button>
          </footer>
        )}

        {returnAction === 'none' && (
          <footer className="auth-screen-footer is-quiet">
            <span className="auth-footer-note">
              First account becomes Club Admin · Stored locally in SQLite
            </span>
          </footer>
        )}
      </div>
    </div>
  );
}
