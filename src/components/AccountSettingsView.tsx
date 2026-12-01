import { useEffect, useState } from 'react';
import type {
  AppState,
  ClubSettings,
  ExerciseDefinition,
  ExerciseUnit,
  Member,
} from '../types';
import { MEMBER_PALETTE } from '../types';
import { ApiError } from '../lib/api';
import { getTodayKey } from '../lib/dates';
import {
  formatExerciseAmount,
  formatWeeklyIncrement,
  getActiveExercises,
  getInitials,
  getUserExerciseTarget,
} from '../lib/stats';
import { AuthPanel } from './AuthPanel';
import { RemindersCard } from './RemindersCard';
import { DownloadIcon, PlusIcon, TrashIcon } from './Icons';

interface AccountSettingsViewProps {
  state: AppState;
  todayKey: string;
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
  onLogout: () => Promise<void>;
  onUpdateProfile: (patch: {
    name?: string;
    role?: string;
    color?: string;
    baselines?: Record<string, number>;
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<void>;
  onUpdateSettings: (patch: Partial<ClubSettings> & { clubName?: string }) => Promise<void>;
  onCreateExercise: (input: {
    name: string;
    unit: ExerciseUnit;
    defaultBaseline: number;
    weeklyIncrement: number;
  }) => Promise<void>;
  onUpdateExercise: (
    exerciseId: string,
    patch: {
      name?: string;
      defaultBaseline?: number;
      weeklyIncrement?: number;
      active?: boolean;
    },
  ) => Promise<void>;
  onAdminResetPassword: (userId: string, newPassword: string) => Promise<void>;
  onAdminDeleteUser: (userId: string) => Promise<void>;
  onExportJson: () => Promise<unknown>;
  onBrowseBoard: () => void;
}

export function AccountSettingsView({
  state,
  todayKey,
  onLogin,
  onRegister,
  onLogout,
  onUpdateProfile,
  onUpdateSettings,
  onCreateExercise,
  onUpdateExercise,
  onAdminResetPassword,
  onAdminDeleteUser,
  onExportJson,
  onBrowseBoard,
}: AccountSettingsViewProps) {
  const me = state.currentUser;
  const activeExercises = getActiveExercises(state.exercises);

  const [name, setName] = useState(me?.name ?? '');
  const [role, setRole] = useState(me?.role ?? '');
  const [color, setColor] = useState(me?.color ?? MEMBER_PALETTE[0]);
  const [baselines, setBaselines] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const ex of state.exercises) {
      map[ex.id] = me?.targets?.[ex.id]?.baseline ?? ex.defaultBaseline;
    }
    return map;
  });
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [clubName, setClubName] = useState(state.clubName);
  const [inviteCode, setInviteCode] = useState(state.settings.inviteCode ?? '');
  const [clubMsg, setClubMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [newExName, setNewExName] = useState('');
  const [newExUnit, setNewExUnit] = useState<ExerciseUnit>('reps');
  const [newExDefault, setNewExDefault] = useState(10);
  const [newExInc, setNewExInc] = useState(1);
  const [exMsg, setExMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [adminMsg, setAdminMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!me) return;
    setBaselines((prev) => {
      const next = { ...prev };
      for (const ex of state.exercises) {
        if (next[ex.id] === undefined) {
          next[ex.id] = me.targets?.[ex.id]?.baseline ?? ex.defaultBaseline;
        }
      }
      return next;
    });
  }, [me, state.exercises]);

  if (!me) {
    return (
      <div className="auth-center-wrap">
        <AuthPanel
          clubName={state.clubName}
          isFirstSetup={state.members.length === 0}
          requiresInviteCode={Boolean(state.settings.hasInviteCode)}
          exercises={state.exercises}
          members={state.members}
          settings={state.settings}
          todayKey={todayKey}
          defaultMode="register"
          onLogin={onLogin}
          onRegister={onRegister}
          onCancel={state.members.length > 0 ? onBrowseBoard : undefined}
        />
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    try {
      await onUpdateProfile({
        name: name.trim(),
        role: role.trim(),
        color,
        baselines,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      setCurrentPassword('');
      setNewPassword('');
      setProfileMsg({ kind: 'ok', text: 'Profile and personal targets saved.' });
    } catch (err) {
      setProfileMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to update profile.',
      });
    }
  };

  const handleSaveClub = async (e: React.FormEvent) => {
    e.preventDefault();
    setClubMsg(null);
    try {
      await onUpdateSettings({ clubName, inviteCode });
      setClubMsg({ kind: 'ok', text: 'Club rules saved to SQLite.' });
    } catch (err) {
      setClubMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to update rules.',
      });
    }
  };

  const handleQuickRule = async (patch: Partial<ClubSettings>) => {
    setClubMsg(null);
    try {
      await onUpdateSettings(patch);
    } catch (err) {
      setClubMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to update setting.',
      });
    }
  };

  const handleAddExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    setExMsg(null);
    const trimmed = newExName.trim();
    if (!trimmed) return;
    try {
      await onCreateExercise({
        name: trimmed,
        unit: newExUnit,
        defaultBaseline: newExDefault,
        weeklyIncrement: newExInc,
      });
      setNewExName('');
      setExMsg({
        kind: 'ok',
        text: `Added "${trimmed}" to the daily routine for all teammates.`,
      });
    } catch (err) {
      setExMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Could not add exercise.',
      });
    }
  };

  const handleToggleExerciseActive = async (ex: ExerciseDefinition) => {
    setExMsg(null);
    try {
      await onUpdateExercise(ex.id, { active: !ex.active });
    } catch (err) {
      setExMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Could not update exercise.',
      });
    }
  };

  const handleExport = async () => {
    try {
      const data = await onExportJson();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `spbaroffice-export-${getTodayKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAdminMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Export failed.',
      });
    }
  };

  const renderMemberRow = (member: Member) => {
    const isSelf = member.id === me.id;
    const isResetting = resetUserId === member.id;
    const isDeleting = confirmDeleteId === member.id;

    return (
      <li key={member.id} className="roster-item">
        <div className="roster-person">
          <span
            className="avatar-dot avatar-sm"
            style={{ backgroundColor: member.color }}
            aria-hidden="true"
          >
            {getInitials(member.name)}
          </span>
          <div>
            <div className="roster-name">
              {member.name}
              <span className="muted-split">@{member.username}</span>
              {member.isAdmin && <span className="you-tag">Admin</span>}
              {isSelf && <span className="you-tag">You</span>}
            </div>
            <div className="roster-meta">
              {member.role} ·{' '}
              {activeExercises
                .map((ex) => {
                  const { target } = getUserExerciseTarget(member, ex, todayKey);
                  return `${formatExerciseAmount(target, ex.unit)} ${ex.name}`;
                })
                .join(' · ')}
            </div>
          </div>
        </div>

        {me.isAdmin && !isSelf && (
          <div className="roster-actions">
            {isResetting ? (
              <form
                className="inline-confirm"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAdminMsg(null);
                  try {
                    await onAdminResetPassword(member.id, tempPassword);
                    setResetUserId(null);
                    setTempPassword('');
                    setAdminMsg({
                      kind: 'ok',
                      text: `Password updated for ${member.name}. Their old sessions were signed out.`,
                    });
                  } catch (err) {
                    setAdminMsg({
                      kind: 'err',
                      text: err instanceof ApiError ? err.message : 'Reset failed.',
                    });
                  }
                }}
              >
                <input
                  type="password"
                  className="text-input compact-input"
                  placeholder="New password (6+)"
                  minLength={6}
                  required
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                />
                <button type="submit" className="btn btn-primary btn-xs">
                  Set
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    setResetUserId(null);
                    setTempPassword('');
                  }}
                >
                  Cancel
                </button>
              </form>
            ) : isDeleting ? (
              <div className="inline-confirm">
                <span>Remove?</span>
                <button
                  type="button"
                  className="btn btn-danger-sm"
                  onClick={async () => {
                    await onAdminDeleteUser(member.id);
                    setConfirmDeleteId(null);
                  }}
                >
                  Yes
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setConfirmDeleteId(null)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    setResetUserId(member.id);
                  }}
                >
                  Reset Password
                </button>
                <button
                  type="button"
                  className="icon-btn is-danger"
                  onClick={() => {
                    setResetUserId(null);
                    setConfirmDeleteId(member.id);
                  }}
                  aria-label={`Remove ${member.name}`}
                >
                  <TrashIcon size={15} />
                </button>
              </>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="settings-grid">
      {/* Left column: My Profile & Personal Targets */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h1>My Account &amp; Targets</h1>
            <p className="panel-sub">
              Signed in as <strong>@{me.username}</strong>
              {me.isAdmin ? ' · Club Admin' : ''}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void onLogout()}>
            Sign Out
          </button>
        </div>

        <form className="settings-form" onSubmit={handleSaveProfile}>
          <div className="form-row">
            <label className="field">
              <span>Display Name</span>
              <input
                type="text"
                className="text-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={32}
              />
            </label>
            <label className="field">
              <span>Team / Desk</span>
              <input
                type="text"
                className="text-input"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                maxLength={28}
              />
            </label>
          </div>

          <div className="baseline-box">
            <div className="baseline-box-head">
              <span className="baseline-box-title">My Starting Baselines (Week 1)</span>
              <span className="baseline-box-note">
                Your live target auto-climbs every Monday
              </span>
            </div>
            <div className="baseline-grid">
              {activeExercises.map((ex) => {
                const live = getUserExerciseTarget(me, ex, todayKey);
                return (
                  <label key={ex.id} className="field">
                    <span className="baseline-field-label">
                      <span>{ex.name}</span>
                      <span className="increment-tag">
                        Now: {formatExerciseAmount(live.target, ex.unit)}
                      </span>
                    </span>
                    <div className="unit-input-wrap">
                      <input
                        type="number"
                        className="text-input num-input"
                        min={1}
                        max={600}
                        value={baselines[ex.id] ?? ex.defaultBaseline}
                        onChange={(e) =>
                          setBaselines((prev) => ({
                            ...prev,
                            [ex.id]: Math.max(1, Number(e.target.value) || 1),
                          }))
                        }
                      />
                      <span className="unit-suffix">
                        {ex.unit === 'seconds' ? 'sec' : 'reps'}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="color-picker-row">
            <span className="field-lbl">Badge color</span>
            <div className="swatch-row">
              {MEMBER_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`color-swatch ${color === hex ? 'is-selected' : ''}`}
                  style={{ backgroundColor: hex }}
                  onClick={() => setColor(hex)}
                  aria-label={`Select color ${hex}`}
                />
              ))}
            </div>
          </div>

          <div className="divider-line" />

          <div className="form-row">
            <label className="field">
              <span>Current Password (to change)</span>
              <input
                type="password"
                className="text-input"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Leave blank to keep"
              />
            </label>
            <label className="field">
              <span>New Password</span>
              <input
                type="password"
                className="text-input"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="6+ characters"
                minLength={6}
              />
            </label>
          </div>

          {profileMsg && (
            <p className={`feedback-msg is-${profileMsg.kind} inline-feedback`} role="status">
              {profileMsg.text}
            </p>
          )}

          <div>
            <button type="submit" className="btn btn-primary btn-sm">
              Save Profile &amp; Baselines
            </button>
          </div>
        </form>

        <div className="hosting-box">
          <h3>Database Snapshot</h3>
          <p className="field-help">
            All accounts, personalized targets, exercises, and AM/PM/Night logs live in SQLite.
          </p>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleExport()}
            >
              <DownloadIcon size={14} />
              <span>Export JSON Snapshot</span>
            </button>
          </div>
        </div>
      </section>

      {/* Right column: Reminders, Exercises, Club Rules, Roster */}
      <div className="settings-stack">
        <RemindersCard />

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Exercises &amp; Weekly Progression</h2>
              <p className="panel-sub">
                {me.isAdmin
                  ? 'Add new movements anytime—every exercise steps up automatically on Mondays.'
                  : 'Each Monday your personal targets increase by the weekly step below.'}
              </p>
            </div>
            <span className="rule-badge">{activeExercises.length} active</span>
          </div>

          <ul className="roster-list">
            {state.exercises.map((ex) => (
              <li key={ex.id} className={`roster-item ${!ex.active ? 'is-archived' : ''}`}>
                <div>
                  <div className="roster-name">
                    {ex.name}
                    {!ex.active && <span className="you-tag">Archived</span>}
                  </div>
                  <div className="roster-meta">
                    Default start: {formatExerciseAmount(ex.defaultBaseline, ex.unit)} ·{' '}
                    {formatWeeklyIncrement(ex.weeklyIncrement, ex.unit)}
                  </div>
                </div>

                {me.isAdmin && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => void handleToggleExerciseActive(ex)}
                  >
                    {ex.active ? 'Archive' : 'Restore'}
                  </button>
                )}
              </li>
            ))}
          </ul>

          {me.isAdmin && (
            <form className="add-member-form" onSubmit={handleAddExercise}>
              <div className="form-row">
                <label className="field">
                  <span>New Exercise Name</span>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="e.g. Dips, Plank, Squats"
                    value={newExName}
                    onChange={(e) => setNewExName(e.target.value)}
                    maxLength={32}
                    required
                  />
                </label>
                <label className="field">
                  <span>Measurement</span>
                  <select
                    className="select-input"
                    value={newExUnit}
                    onChange={(e) => {
                      const u = e.target.value as ExerciseUnit;
                      setNewExUnit(u);
                      setNewExDefault(u === 'seconds' ? 30 : 10);
                      setNewExInc(u === 'seconds' ? 5 : 1);
                    }}
                  >
                    <option value="reps">Reps (count)</option>
                    <option value="seconds">Seconds (uses Stopwatch)</option>
                  </select>
                </label>
              </div>

              <div className="form-row">
                <label className="field">
                  <span>Default Start ({newExUnit === 'seconds' ? 'sec' : 'reps'})</span>
                  <input
                    type="number"
                    className="text-input num-input"
                    min={1}
                    max={600}
                    value={newExDefault}
                    onChange={(e) => setNewExDefault(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                <label className="field">
                  <span>Weekly Increase (+/{newExUnit === 'seconds' ? 'sec' : 'rep'} Mon)</span>
                  <input
                    type="number"
                    className="text-input num-input"
                    min={0}
                    max={120}
                    value={newExInc}
                    onChange={(e) => setNewExInc(Math.max(0, Number(e.target.value) || 0))}
                  />
                </label>
              </div>

              {exMsg && (
                <p className={`feedback-msg is-${exMsg.kind} inline-feedback`} role="status">
                  {exMsg.text}
                </p>
              )}

              <div>
                <button type="submit" className="btn btn-primary btn-sm">
                  <PlusIcon size={14} />
                  <span>Add Exercise</span>
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Club Rules &amp; Join Code</h2>
              <p className="panel-sub">
                {me.isAdmin
                  ? 'Controls how streaks and new signups work.'
                  : 'Managed by your club admin.'}
              </p>
            </div>
            <span className="rule-badge">{me.isAdmin ? 'Admin' : 'Read-only'}</span>
          </div>

          <form className="settings-form" onSubmit={handleSaveClub}>
            <label className="field">
              <span>Board Name</span>
              <input
                type="text"
                className="text-input"
                value={clubName}
                onChange={(e) => setClubName(e.target.value)}
                disabled={!me.isAdmin}
                maxLength={40}
              />
            </label>

            <div className="field">
              <span>Streak Calendar Schedule</span>
              <div className="seg-control seg-full">
                <button
                  type="button"
                  disabled={!me.isAdmin}
                  className={`seg-btn ${state.settings.schedule === 'weekdays' ? 'is-active' : ''}`}
                  onClick={() => void handleQuickRule({ schedule: 'weekdays' })}
                >
                  Office Days (Mon–Fri)
                </button>
                <button
                  type="button"
                  disabled={!me.isAdmin}
                  className={`seg-btn ${state.settings.schedule === 'everyday' ? 'is-active' : ''}`}
                  onClick={() => void handleQuickRule({ schedule: 'everyday' })}
                >
                  Every Day (7 Days)
                </button>
              </div>
            </div>

            <div className="field">
              <span>What Extends a Daily Streak?</span>
              <div className="seg-control seg-full">
                <button
                  type="button"
                  disabled={!me.isAdmin}
                  className={`seg-btn ${state.settings.streakRule === 'full' ? 'is-active' : ''}`}
                  onClick={() => void handleQuickRule({ streakRule: 'full' })}
                >
                  All 3 (AM+PM+Night)
                </button>
                <button
                  type="button"
                  disabled={!me.isAdmin}
                  className={`seg-btn ${state.settings.streakRule === 'two' ? 'is-active' : ''}`}
                  onClick={() => void handleQuickRule({ streakRule: 'two' })}
                >
                  At least 2/3
                </button>
                <button
                  type="button"
                  disabled={!me.isAdmin}
                  className={`seg-btn ${state.settings.streakRule === 'any' ? 'is-active' : ''}`}
                  onClick={() => void handleQuickRule({ streakRule: 'any' })}
                >
                  Any 1+/3
                </button>
              </div>
            </div>

            {me.isAdmin && (
              <label className="field">
                <span>Optional Office Join Code</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Leave blank for open signup (or set e.g. OFFICE-BAR)"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  maxLength={40}
                />
                <span className="field-help">
                  When set, new coworkers must enter this code to create an account.
                </span>
              </label>
            )}

            {clubMsg && (
              <p className={`feedback-msg is-${clubMsg.kind} inline-feedback`} role="status">
                {clubMsg.text}
              </p>
            )}

            {me.isAdmin && (
              <div>
                <button type="submit" className="btn btn-primary btn-sm">
                  Save Club Rules
                </button>
              </div>
            )}
          </form>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Office Roster</h2>
              <p className="panel-sub">
                {state.members.length} registered {state.members.length === 1 ? 'account' : 'accounts'}
              </p>
            </div>
          </div>
          {adminMsg && (
            <p className={`feedback-msg is-${adminMsg.kind}`} style={{ marginTop: 12 }} role="status">
              {adminMsg.text}
            </p>
          )}
          <ul className="roster-list">{state.members.map(renderMemberRow)}</ul>
        </section>
      </div>
    </div>
  );
}
