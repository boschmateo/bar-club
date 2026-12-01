import { useState } from 'react';
import { MEMBER_PALETTE } from '../types';
import { ApiError } from '../lib/api';

interface AuthPanelProps {
  isFirstSetup: boolean;
  requiresInviteCode: boolean;
  defaultMode?: 'login' | 'register';
  onLogin: (username: string, password: string) => Promise<void>;
  onRegister: (input: {
    username: string;
    password: string;
    name: string;
    role: string;
    color: string;
    inviteCode?: string;
  }) => Promise<void>;
  onCancel?: () => void;
}

export function AuthPanel({
  isFirstSetup,
  requiresInviteCode,
  defaultMode,
  onLogin,
  onRegister,
  onCancel,
}: AuthPanelProps) {
  const [mode, setMode] = useState<'login' | 'register'>(
    isFirstSetup ? 'register' : (defaultMode ?? 'login'),
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [color, setColor] = useState(MEMBER_PALETTE[0]);
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await onLogin(username, password);
      } else {
        await onRegister({
          username,
          password,
          name: name.trim() || username.trim(),
          role: role.trim() || 'Office',
          color,
          inviteCode: inviteCode.trim() || undefined,
        });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="panel auth-panel" aria-label="Account sign in">
      <div className="panel-head">
        <div>
          <h2>
            {isFirstSetup
              ? 'Create the First Account (Club Admin)'
              : mode === 'login'
                ? 'Sign in to Log Your Sets'
                : 'Join the Office Board'}
          </h2>
          <p className="panel-sub">
            {isFirstSetup
              ? 'You will be the club admin and can set streak rules or an optional join code.'
              : mode === 'login'
                ? 'Everyone logs their own AM and PM sets under their account.'
                : 'Pick a username and password to track your streaks on the board.'}
          </p>
        </div>

        {!isFirstSetup && (
          <div className="seg-control" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`seg-btn ${mode === 'login' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`seg-btn ${mode === 'register' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Create Account
            </button>
          </div>
        )}
      </div>

      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="form-row">
          <label className="field">
            <span>Username</span>
            <input
              type="text"
              className="text-input"
              placeholder="e.g. roger"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={2}
              maxLength={24}
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              className="text-input"
              placeholder={mode === 'register' ? 'At least 6 characters' : 'Your password'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              maxLength={128}
            />
          </label>
        </div>

        {mode === 'register' && (
          <>
            <div className="form-row">
              <label className="field">
                <span>Display Name</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="e.g. Roger"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={32}
                />
              </label>

              <label className="field">
                <span>Team / Desk</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="e.g. Data Eng"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  maxLength={28}
                />
              </label>
            </div>

            {requiresInviteCode && !isFirstSetup && (
              <label className="field">
                <span>Office Join Code</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Ask your club admin for the join code"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  required
                />
              </label>
            )}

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
          </>
        )}

        {error && (
          <p className="feedback-msg is-err auth-error" role="alert">
            {error}
          </p>
        )}

        <div className="auth-actions">
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting
              ? 'Working…'
              : isFirstSetup
                ? 'Create Admin Account'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
          </button>
          {onCancel && !isFirstSetup && (
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              Just Browse
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
