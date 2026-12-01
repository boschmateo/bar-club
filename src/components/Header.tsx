import type { AppView, ExerciseDefinition, Member } from '../types';
import {
  formatExerciseAmount,
  getActiveExercises,
  getEffectiveRequiredCount,
  getInitials,
  getUserExerciseTarget,
  getVisibleExercisesForUser,
} from '../lib/stats';
import {
  BellIcon,
  CalendarIcon,
  MatrixIcon,
  RefreshIcon,
  TrophyIcon,
  UsersIcon,
} from './Icons';

interface HeaderProps {
  clubName: string;
  exercises: ExerciseDefinition[];
  requiredExercisesPerSession?: number;
  todayKey: string;
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  currentUser: Member | null;
  syncStatus: 'idle' | 'saving' | 'saved' | 'error';
  onRefreshSync: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenReminders: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  shortLabel: string;
  Icon: typeof CalendarIcon;
}> = [
  { id: 'board', label: 'Board', shortLabel: 'Board', Icon: CalendarIcon },
  { id: 'matrix', label: 'Wall Matrix', shortLabel: 'Matrix', Icon: MatrixIcon },
  { id: 'leaderboard', label: 'Leaderboard', shortLabel: 'Standings', Icon: TrophyIcon },
  { id: 'account', label: 'Account & Club', shortLabel: 'Account', Icon: UsersIcon },
];

export function Header({
  clubName,
  exercises,
  requiredExercisesPerSession,
  todayKey,
  activeView,
  onChangeView,
  currentUser,
  syncStatus,
  onRefreshSync,
  onOpenAuth,
  onOpenReminders,
  onLogout,
}: HeaderProps) {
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
  const isSubsetVisible = visibleExercises.length > effectiveRequired;
  const fullFormulaSummary = visibleExercises
    .map((ex) => {
      const { target } = getUserExerciseTarget(currentUser, ex, todayKey);
      return `${formatExerciseAmount(target, ex.unit)} ${ex.name}`;
    })
    .join(' · ');
  const compactFormulaSummary = visibleExercises
    .slice(0, 4)
    .map((ex) => {
      const { target } = getUserExerciseTarget(currentUser, ex, todayKey);
      return `${formatExerciseAmount(target, ex.unit)} ${ex.name}`;
    })
    .join(' · ');

  const syncLabel =
    syncStatus === 'saving'
      ? 'Saving…'
      : syncStatus === 'error'
        ? 'Sync error'
        : 'SQLite live';

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <button
              type="button"
              className="brand-btn"
              onClick={() => onChangeView('board')}
              aria-label={`${clubName} home`}
            >
              <span className="brand-mark">
                <img
                  src="/logo-128.png?v=3"
                  alt=""
                  className="brand-logo-img"
                  width={40}
                  height={40}
                />
              </span>
              <span className="brand-copy">
                <span className="brand-name">{clubName}</span>
                <span className="brand-formula" title={fullFormulaSummary || undefined}>
                  {isSubsetVisible
                    ? `Pick ${effectiveRequired} of ${visibleExercises.length} workouts · 3×/day`
                    : `${compactFormulaSummary}${visibleExercises.length > 4 ? ` +${visibleExercises.length - 4}` : ''} · 3×/day`}
                </span>
              </span>
            </button>
          </div>

          <nav className="topnav" aria-label="Primary views">
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={`nav-tab ${activeView === id ? 'is-active' : ''}`}
                onClick={() => onChangeView(id)}
                aria-current={activeView === id ? 'page' : undefined}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <div className="topbar-right">
            <button
              type="button"
              className={`sync-pill is-${syncStatus}`}
              onClick={onRefreshSync}
              title={`Reload latest board state from SQLite (${syncLabel})`}
              aria-label={`Sync status: ${syncLabel}. Tap to refresh.`}
            >
              <span className="sync-dot" />
              <span className="sync-text">{syncLabel}</span>
              <RefreshIcon size={12} className="sync-refresh-icon" />
            </button>

            {currentUser ? (
              <>
                <button
                  type="button"
                  className="icon-btn topbar-bell-btn"
                  onClick={onOpenReminders}
                  aria-label="Phone and desktop reminders"
                  title="Phone & desktop reminders"
                >
                  <BellIcon size={16} />
                </button>
                <div className="user-pill">
                  <button
                    type="button"
                    className="user-pill-btn"
                    onClick={() => onChangeView('account')}
                    title={`Signed in as @${currentUser.username}`}
                  >
                    <span
                      className="avatar-dot avatar-xs"
                      style={{ backgroundColor: currentUser.color }}
                      aria-hidden="true"
                    >
                      {getInitials(currentUser.name)}
                    </span>
                    <span className="user-pill-name">{currentUser.name}</span>
                  </button>
                  <button type="button" className="user-signout-btn" onClick={onLogout}>
                    Sign out
                  </button>
                </div>
              </>
            ) : (
              <div className="topbar-auth-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm topbar-signin-btn"
                  onClick={() => onOpenAuth('login')}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm topbar-join-btn"
                  onClick={() => onOpenAuth('register')}
                >
                  <span className="join-label-full">Join Board</span>
                  <span className="join-label-short">Join</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map(({ id, shortLabel, Icon }) => {
          const isActive = activeView === id;
          return (
            <button
              key={id}
              type="button"
              className={`bottom-nav-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => onChangeView(id)}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="bottom-nav-indicator" aria-hidden="true" />
              <span className="bottom-nav-icon">
                <Icon size={20} />
              </span>
              <span className="bottom-nav-label">{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
