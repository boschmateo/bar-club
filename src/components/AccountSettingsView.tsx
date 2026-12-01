import { useState } from 'react';
import type { AppState, ClubSettings, Member } from '../types';
import { MEMBER_PALETTE } from '../types';
import { ApiError } from '../lib/api';
import { getTodayKey } from '../lib/dates';
import { getInitials } from '../lib/stats';
import { AuthPanel } from './AuthPanel';
import { DownloadIcon, TrashIcon } from './Icons';

interface AccountSettingsViewProps {
  state: AppState;
  onLogin: (username: string, password: string) => Promise<void>;
  onRegister: (input: {
    username: string;
    password: string;
    name: string;
    role: string;
    color: string;
    inviteCode?: string;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  onUpdateProfile: (patch: {
    name?: string;
    role?: string;
    color?: string;
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<void>;
  onUpdateSettings: (patch: Partial<ClubSettings> & { clubName?: string }) => Promise<void>;
  onAdminResetPassword: (userId: string, newPassword: string) => Promise<void>;
  onAdminDeleteUser: (userId: string) => Promise<void>;
  onExportJson: () => Promise<unknown>;
}

export function AccountSettingsView({
  state,
  onLogin,
  onRegister,
  onLogout,
  onUpdateProfile,
  onUpdateSettings,
  onAdminResetPassword,
  onAdminDeleteUser,
  onExportJson,
}: AccountSettingsViewProps) {
  const me = state.currentUser;

  const [name, setName] = useState(me?.name ?? '');
  const [role, setRole] = useState(me?.role ?? '');
  const [color, setColor] = useState(me?.color ?? MEMBER_PALETTE[0]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [clubName, setClubName] = useState(state.clubName);
  const [inviteCode, setInviteCode] = useState(state.settings.inviteCode ?? '');
  const [pullUps, setPullUps] = useState(state.settings.targets.pullUps);
  const [hangSeconds, setHangSeconds] = useState(state.settings.targets.hangSeconds);
  const [pushUps, setPushUps] = useState(state.settings.targets.pushUps);
  const [clubMsg, setClubMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [adminMsg, setAdminMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!me) {
    return (
      <div className="auth-center-wrap">
        <AuthPanel
          isFirstSetup={state.members.length === 0}
          requiresInviteCode={Boolean(state.settings.hasInviteCode)}
          onLogin={onLogin}
          onRegister={onRegister}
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
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      setCurrentPassword('');
      setNewPassword('');
      setProfileMsg({ kind: 'ok', text: 'Profile updated.' });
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
      await onUpdateSettings({
        clubName,
        inviteCode,
        targets: { pullUps, hangSeconds, pushUps },
      });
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

  const handleExport = async () => {
    try {
      const data = await onExportJson();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bar-club-sqlite-export-${getTodayKey()}.json`;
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
              {member.role} · Joined {member.joinedAt}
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
      {/* Left column: Profile & Password */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h1>My Account</h1>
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
              Save Profile
            </button>
          </div>
        </form>

        <div className="hosting-box">
          <h3>Database &amp; Export</h3>
          <p className="field-help">
            All users, sessions, and daily AM/PM logs are stored in SQLite on your server.
          </p>
          <div style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport()}>
              <DownloadIcon size={14} />
              <span>Export JSON Snapshot</span>
            </button>
          </div>
        </div>
      </section>

      {/* Right column: Club Rules & Roster */}
      <div className="settings-stack">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Club Rules &amp; Routine</h2>
              <p className="panel-sub">
                {me.isAdmin
                  ? 'Changes apply immediately to everyone’s streak calculation.'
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
              <span>What Extends a Streak?</span>
              <div className="seg-control seg-full">
                <button
                  type="button"
                  disabled={!me.isAdmin}
                  className={`seg-btn ${state.settings.streakRule === 'full' ? 'is-active' : ''}`}
                  onClick={() => void handleQuickRule({ streakRule: 'full' })}
                >
                  Full Day (AM + PM)
                </button>
                <button
                  type="button"
                  disabled={!me.isAdmin}
                  className={`seg-btn ${state.settings.streakRule === 'any' ? 'is-active' : ''}`}
                  onClick={() => void handleQuickRule({ streakRule: 'any' })}
                >
                  Any Session (AM or PM)
                </button>
              </div>
            </div>

            <div className="targets-row">
              <label className="field">
                <span>Pull-ups / set</span>
                <input
                  type="number"
                  className="text-input num-input"
                  min={1}
                  max={100}
                  disabled={!me.isAdmin}
                  value={pullUps}
                  onChange={(e) => setPullUps(Number(e.target.value))}
                />
              </label>
              <label className="field">
                <span>Hang (seconds)</span>
                <input
                  type="number"
                  className="text-input num-input"
                  min={5}
                  max={600}
                  disabled={!me.isAdmin}
                  value={hangSeconds}
                  onChange={(e) => setHangSeconds(Number(e.target.value))}
                />
              </label>
              <label className="field">
                <span>Push-ups / set</span>
                <input
                  type="number"
                  className="text-input num-input"
                  min={1}
                  max={200}
                  disabled={!me.isAdmin}
                  value={pushUps}
                  onChange={(e) => setPushUps(Number(e.target.value))}
                />
              </label>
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
                  When set, new coworkers must enter this code to register on your public URL.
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
