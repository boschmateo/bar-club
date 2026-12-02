import { useEffect, useMemo, useRef, useState } from 'react';
import type { ClubSettings, ExerciseDefinition, Member } from '../types';
import { MEMBER_PALETTE } from '../types';
import { ApiError } from '../lib/api';
import {
  formatExerciseAmount,
  formatExerciseTotal,
  formatWeeklyIncrement,
  getActiveExercises,
  getEffectiveRequiredCount,
  getEffectiveWeeklyProgressionDays,
  getInitials,
} from '../lib/stats';
import {
  DIFFICULTY_PRESETS,
  MAX_BASELINE,
  MIN_BASELINE,
  buildFourWeekProgression,
  clampBaseline,
  computePresetBaselines,
  detectMatchingPreset,
  getBaselineStepDelta,
  hasStepOneErrors,
  normalizeUsernameClient,
  validateStepOne,
} from '../lib/onboarding';
import type { DifficultyPresetId, StepOneErrors } from '../lib/onboarding';
import type { AuthMode } from '../lib/routing';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ExerciseGlyph,
  FlameIcon,
  MinusIcon,
  PlusIcon,
  TrendUpIcon,
} from './Icons';

export interface AuthPanelProps {
  clubName: string;
  isFirstSetup: boolean;
  requiresInviteCode: boolean;
  exercises: ExerciseDefinition[];
  members: Member[];
  settings: ClubSettings;
  todayKey: string;
  defaultMode?: AuthMode;
  onModeChange?: (mode: AuthMode) => void;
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
}

function baselinesToStrings(map: Record<string, number>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) {
    out[k] = String(v);
  }
  return out;
}

export function AuthPanel({
  clubName,
  isFirstSetup,
  requiresInviteCode,
  exercises,
  members,
  settings,
  todayKey,
  defaultMode,
  onModeChange,
  onLogin,
  onRegister,
}: AuthPanelProps) {
  const activeExercises = useMemo(() => getActiveExercises(exercises), [exercises]);
  const existingUsernames = useMemo(() => members.map((m) => m.username), [members]);

  const [mode, setMode] = useState<AuthMode>(
    isFirstSetup ? 'register' : (defaultMode ?? 'register'),
  );
  const [step, setStep] = useState<1 | 2>(1);
  const [mobileMechanicsOpen, setMobileMechanicsOpen] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [color, setColor] = useState(
    () => MEMBER_PALETTE[members.length % MEMBER_PALETTE.length] ?? MEMBER_PALETTE[0],
  );
  const [inviteCode, setInviteCode] = useState('');
  const [fieldErrors, setFieldErrors] = useState<StepOneErrors>({});

  const [baselines, setBaselines] = useState<Record<string, number>>(() =>
    computePresetBaselines(exercises, 'standard'),
  );
  const [baselineInputs, setBaselineInputs] = useState<Record<string, string>>(() =>
    baselinesToStrings(computePresetBaselines(exercises, 'standard')),
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const inviteRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isFirstSetup) {
      setMode('register');
    } else if (defaultMode) {
      setMode(defaultMode);
      setError(null);
      setFieldErrors({});
    }
  }, [defaultMode, isFirstSetup]);

  useEffect(() => {
    setBaselines((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const ex of activeExercises) {
        if (next[ex.id] === undefined) {
          next[ex.id] = ex.defaultBaseline;
          changed = true;
        }
      }
      if (changed) {
        setBaselineInputs((prevStr) => {
          const nextStr = { ...prevStr };
          for (const ex of activeExercises) {
            if (nextStr[ex.id] === undefined) {
              nextStr[ex.id] = String(ex.defaultBaseline);
            }
          }
          return nextStr;
        });
      }
      return changed ? next : prev;
    });
  }, [activeExercises]);

  const switchMode = (nextMode: AuthMode) => {
    if (isFirstSetup || nextMode === mode) return;
    setMode(nextMode);
    setError(null);
    setFieldErrors({});
    if (nextMode === 'register') {
      setStep(1);
    }
    onModeChange?.(nextMode);
  };

  const activePreset = useMemo(
    () => detectMatchingPreset(activeExercises, baselines),
    [activeExercises, baselines],
  );

  const progressionPreview = useMemo(
    () => buildFourWeekProgression(activeExercises, baselines, todayKey, 4),
    [activeExercises, baselines, todayKey],
  );

  const presetSummaries = useMemo(() => {
    const summaries = {} as Record<DifficultyPresetId, string>;
    const overflow = activeExercises.length > 3 ? ` +${activeExercises.length - 3}` : '';
    for (const preset of DIFFICULTY_PRESETS) {
      const vals = computePresetBaselines(activeExercises, preset.id);
      summaries[preset.id] =
        activeExercises
          .slice(0, 3)
          .map((ex) => formatExerciseAmount(vals[ex.id] ?? ex.defaultBaseline, ex.unit))
          .join(' · ') + overflow;
    }
    return summaries;
  }, [activeExercises]);

  const applyPreset = (presetId: DifficultyPresetId) => {
    const computed = computePresetBaselines(activeExercises, presetId);
    setBaselines(computed);
    setBaselineInputs(baselinesToStrings(computed));
  };

  const setExerciseBaseline = (exerciseId: string, nextValue: number) => {
    const clamped = clampBaseline(nextValue);
    setBaselines((prev) => ({ ...prev, [exerciseId]: clamped }));
    setBaselineInputs((prev) => ({ ...prev, [exerciseId]: String(clamped) }));
  };

  const handleBaselineInputChange = (exerciseId: string, raw: string) => {
    setBaselineInputs((prev) => ({ ...prev, [exerciseId]: raw }));
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= MIN_BASELINE) {
      setBaselines((prev) => ({ ...prev, [exerciseId]: clampBaseline(parsed) }));
    }
  };

  const handleBaselineInputBlur = (exerciseId: string, fallback: number) => {
    const raw = baselineInputs[exerciseId] ?? '';
    const parsed = Number(raw);
    const finalValue =
      raw.trim() === '' || !Number.isFinite(parsed) ? fallback : clampBaseline(parsed);
    setExerciseBaseline(exerciseId, finalValue);
  };

  const runStepOneValidation = (): boolean => {
    const errors = validateStepOne({
      username,
      password,
      name,
      inviteCode,
      requiresInviteCode,
      isFirstSetup,
      existingUsernames,
    });
    setFieldErrors(errors);
    if (hasStepOneErrors(errors)) {
      if (errors.username) usernameRef.current?.focus();
      else if (errors.password) passwordRef.current?.focus();
      else if (errors.name) nameRef.current?.focus();
      else if (errors.inviteCode) inviteRef.current?.focus();
      return false;
    }
    return true;
  };

  const handleAdvanceStep = () => {
    setError(null);
    if (runStepOneValidation()) {
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(username, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      handleAdvanceStep();
      return;
    }

    setError(null);
    setSubmitting(true);

    const sanitizedBaselines: Record<string, number> = {};
    for (const ex of activeExercises) {
      const rawStr = baselineInputs[ex.id];
      const parsedRaw = rawStr !== undefined && rawStr.trim() !== '' ? Number(rawStr) : NaN;
      sanitizedBaselines[ex.id] = Number.isFinite(parsedRaw)
        ? clampBaseline(parsedRaw)
        : clampBaseline(baselines[ex.id] ?? ex.defaultBaseline);
    }

    try {
      await onRegister({
        username: normalizeUsernameClient(username),
        password,
        name: name.trim() || normalizeUsernameClient(username),
        role: role.trim() || 'Office',
        color,
        inviteCode: inviteCode.trim() || undefined,
        baselines: sanitizedBaselines,
      });
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Something went wrong. Please try again.';

      // Route Step-1 field errors (duplicate username, invalid join code, etc.) back to Step 1
      const lower = message.toLowerCase();
      if (lower.includes('join code')) {
        setStep(1);
        setFieldErrors((prev) => ({ ...prev, inviteCode: message }));
        requestAnimationFrame(() => inviteRef.current?.focus());
      } else if (lower.includes('username')) {
        setStep(1);
        setFieldErrors((prev) => ({ ...prev, username: message }));
        requestAnimationFrame(() => usernameRef.current?.focus());
      } else if (lower.includes('password')) {
        setStep(1);
        setFieldErrors((prev) => ({ ...prev, password: message }));
        requestAnimationFrame(() => passwordRef.current?.focus());
      } else if (lower.includes('display name')) {
        setStep(1);
        setFieldErrors((prev) => ({ ...prev, name: message }));
        requestAnimationFrame(() => nameRef.current?.focus());
      } else {
        setError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const normalizedPreviewUser = normalizeUsernameClient(username) || 'username';
  const previewDisplayName = name.trim() || username.trim() || 'Your Name';
  const previewRole = role.trim() || 'Office';

  const scheduleSummary = settings.schedule === 'weekdays' ? 'Mon–Fri streaks' : '7-day streaks';
  const streakRuleSummary =
    settings.streakRule === 'full'
      ? 'all 3 sessions'
      : settings.streakRule === 'two'
        ? '2+ of 3 sessions'
        : 'any session';
  const effectiveRequired = getEffectiveRequiredCount(
    activeExercises.length,
    settings.requiredExercisesPerSession,
  );
  const weeklyMinDays = getEffectiveWeeklyProgressionDays(settings.weeklyProgressionMinDays);
  const isSubsetCatalog = activeExercises.length > effectiveRequired;
  const hasManyExercises = activeExercises.length > 5;

  return (
    <section
      className={`panel auth-panel ${mode === 'register' ? 'is-onboarding' : 'is-signin'}`}
      aria-label={mode === 'login' ? `Sign in to ${clubName}` : `Create account for ${clubName}`}
    >
      <div className="auth-timing-bar" aria-hidden="true">
        <span className="auth-timing-seg is-am" />
        <span className="auth-timing-seg is-pm" />
        <span className="auth-timing-seg is-night" />
      </div>

      <div className="panel-head auth-panel-head">
        <div className="auth-head-copy">
          <div className="auth-title-row">
            <h1>
              {isFirstSetup
                ? `Set up ${clubName}`
                : mode === 'login'
                  ? `Sign in to ${clubName}`
                  : `Join ${clubName}`}
            </h1>
            {isFirstSetup && <span className="status-tag is-week">Club Admin</span>}
          </div>

          {isFirstSetup ? (
            <p className="panel-sub">
              Create the first account to become Club Admin—you can customize exercises, streak
              rules, and an optional join code anytime.
            </p>
          ) : mode === 'login' ? (
            <p className="panel-sub">
              Welcome back. Sign in to log your Morning, Afternoon, and Night sessions.
            </p>
          ) : (
            <div className="auth-social-sub">
              {members.length > 0 && (
                <span className="teammate-stack" aria-hidden="true">
                  {members.slice(0, 4).map((m) => (
                    <span
                      key={m.id}
                      className="avatar-dot avatar-xs teammate-stack-dot"
                      style={{ backgroundColor: m.color }}
                    >
                      {getInitials(m.name)}
                    </span>
                  ))}
                </span>
              )}
              <p className="panel-sub">
                {members.length > 0
                  ? `Log 3 short sets a day alongside ${members.length} ${members.length === 1 ? 'teammate' : 'teammates'}. Setup takes under a minute.`
                  : 'Pick starting numbers that fit you. Consistency counts, not starting reps.'}
              </p>
            </div>
          )}
        </div>

        {!isFirstSetup && (
          <div className="auth-header-controls">
            <div className="seg-control auth-mode-tabs" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`seg-btn ${mode === 'login' ? 'is-active' : ''}`}
                onClick={() => switchMode('login')}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={`seg-btn ${mode === 'register' ? 'is-active' : ''}`}
                onClick={() => switchMode('register')}
              >
                Create Account
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compact 3-mechanic rule strip (collapsible on narrow mobile so the form stays above the fold) */}
      {mode === 'register' && (
        <div
          className={`onboarding-mechanics-wrap ${mobileMechanicsOpen ? 'is-mobile-open' : ''}`}
          aria-label={`How ${clubName} works`}
        >
          <button
            type="button"
            className="onboarding-mechanics-toggle"
            aria-expanded={mobileMechanicsOpen}
            onClick={() => setMobileMechanicsOpen((v) => !v)}
          >
            <span className="mech-toggle-left">
              <span className="mech-slot-group" aria-hidden="true">
                <span className="mech-slot is-am">AM</span>
                <span className="mech-slot is-pm">PM</span>
                <span className="mech-slot is-night">Night</span>
              </span>
              <span className="mech-toggle-copy">
                How it works · {scheduleSummary} · Monday level-up
              </span>
            </span>
            <ChevronDownIcon
              size={15}
              className={`mech-toggle-chevron ${mobileMechanicsOpen ? 'is-open' : ''}`}
            />
          </button>

          <div className="onboarding-mechanics-body">
            <div className="onboarding-mechanics">
              <div className="mechanic-cell">
                <div className="mechanic-head">
                  <span className="mech-slot-group" aria-hidden="true">
                    <span className="mech-slot is-am">AM</span>
                    <span className="mech-slot is-pm">PM</span>
                    <span className="mech-slot is-night">Night</span>
                  </span>
                  <h3>3× Daily Check-ins</h3>
                </div>
                <p className="mechanic-desc">
                  Morning AM, Afternoon PM, and Night sessions
                  {isSubsetCatalog
                    ? ` — pick any ${effectiveRequired} of ${activeExercises.length} workouts per set.`
                    : '.'}{' '}
                  {scheduleSummary} ({streakRuleSummary}).
                </p>
              </div>

              <div className="mechanic-cell">
                <div className="mechanic-head">
                  <span className="mech-icon-chip is-emerald" aria-hidden="true">
                    <FlameIcon size={14} />
                  </span>
                  <h3>Your Own Starting Pace</h3>
                </div>
                <p className="mechanic-desc">
                  Pick numbers you can hit cleanly every day. Streaks and consistency decide the
                  board, not starting rep count.
                </p>
              </div>

              <div className="mechanic-cell">
                <div className="mechanic-head">
                  <span className="mech-icon-chip is-ink" aria-hidden="true">
                    <TrendUpIcon size={14} />
                  </span>
                  <h3>Earned Monday Level-Up</h3>
                </div>
                <p className="mechanic-desc">
                  Hit {weeklyMinDays} qualifying {weeklyMinDays === 1 ? 'day' : 'days'}/wk to step
                  up on Monday — missed weeks stay flat, or hold anytime.
                </p>
              </div>
            </div>

            <div className={`mech-ex-bar ${hasManyExercises ? 'is-compact' : ''}`}>
              <span className="mech-ex-bar-label">Monday step-ups:</span>
              <div className="mech-ex-list">
                {activeExercises.map((ex) => (
                  <span key={ex.id} className="mech-ex-chip">
                    <ExerciseGlyph kind={ex.icon} size={12} className="exercise-icon" />
                    <span>{ex.name}</span>
                    <span className="mech-ex-inc">
                      {formatWeeklyIncrement(ex.weeklyIncrement, ex.unit)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {mode === 'login' ? (
        <form className="auth-form auth-login-form" onSubmit={handleLoginSubmit}>
          <div className="auth-login-fields">
            <label className="field">
              <span>Username</span>
              <input
                type="text"
                className="text-input"
                placeholder="e.g. roger"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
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
                placeholder="Your password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                maxLength={128}
              />
            </label>
          </div>

          {error && (
            <p className="feedback-msg is-err auth-error" role="alert">
              {error}
            </p>
          )}

          <div className="auth-login-actions">
            <button type="submit" className="btn btn-primary auth-submit-btn" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>

            <div className="auth-login-switch">
              <span>New to {clubName}?</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => switchMode('register')}
              >
                Create an account
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form className="auth-form" onSubmit={handleRegisterSubmit} noValidate>
          <div className="wizard-steps" role="navigation" aria-label="Registration steps">
            <button
              type="button"
              className={`wizard-step ${step === 1 ? 'is-current' : 'is-done'}`}
              onClick={() => {
                setError(null);
                setStep(1);
              }}
              aria-current={step === 1 ? 'step' : undefined}
            >
              <span className="wizard-step-num">
                {step > 1 ? <CheckIcon size={12} /> : '1'}
              </span>
              <span className="wizard-step-copy">
                <span className="wizard-step-title">Account &amp; Badge</span>
                <span className="wizard-step-sub">Login, team &amp; board color</span>
              </span>
            </button>

            <span className="wizard-step-sep" aria-hidden="true" />

            <button
              type="button"
              className={`wizard-step ${step === 2 ? 'is-current' : ''}`}
              onClick={() => {
                if (step === 1) handleAdvanceStep();
              }}
              aria-current={step === 2 ? 'step' : undefined}
            >
              <span className="wizard-step-num">2</span>
              <span className="wizard-step-copy">
                <span className="wizard-step-title">Starting Numbers</span>
                <span className="wizard-step-sub">Presets &amp; 4-week preview</span>
              </span>
            </button>
          </div>

          {step === 1 ? (
            <div className="wizard-body">
              <div className="form-row">
                <label className="field">
                  <span>Username</span>
                  <input
                    ref={usernameRef}
                    type="text"
                    className={`text-input ${fieldErrors.username ? 'is-invalid' : ''}`}
                    placeholder="e.g. roger"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (fieldErrors.username) {
                        setFieldErrors((prev) => ({ ...prev, username: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.username)}
                    aria-describedby={fieldErrors.username ? 'err-username' : undefined}
                    maxLength={24}
                  />
                  {fieldErrors.username && (
                    <span id="err-username" className="field-error" role="alert">
                      {fieldErrors.username}
                    </span>
                  )}
                </label>

                <label className="field">
                  <span>Password</span>
                  <input
                    ref={passwordRef}
                    type="password"
                    className={`text-input ${fieldErrors.password ? 'is-invalid' : ''}`}
                    placeholder="At least 6 characters"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'err-password' : undefined}
                    maxLength={128}
                  />
                  {fieldErrors.password && (
                    <span id="err-password" className="field-error" role="alert">
                      {fieldErrors.password}
                    </span>
                  )}
                </label>
              </div>

              <div className="form-row">
                <label className="field">
                  <span>Display Name</span>
                  <input
                    ref={nameRef}
                    type="text"
                    className={`text-input ${fieldErrors.name ? 'is-invalid' : ''}`}
                    placeholder="e.g. Roger"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'err-name' : undefined}
                    maxLength={32}
                  />
                  {fieldErrors.name && (
                    <span id="err-name" className="field-error" role="alert">
                      {fieldErrors.name}
                    </span>
                  )}
                </label>

                <label className="field">
                  <span>Team / Desk</span>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="e.g. Data Eng, 4th Floor"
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
                    ref={inviteRef}
                    type="text"
                    className={`text-input ${fieldErrors.inviteCode ? 'is-invalid' : ''}`}
                    placeholder="Ask your club admin for the join code"
                    value={inviteCode}
                    onChange={(e) => {
                      setInviteCode(e.target.value);
                      if (fieldErrors.inviteCode) {
                        setFieldErrors((prev) => ({ ...prev, inviteCode: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.inviteCode)}
                    aria-describedby={fieldErrors.inviteCode ? 'err-invite' : undefined}
                  />
                  {fieldErrors.inviteCode && (
                    <span id="err-invite" className="field-error" role="alert">
                      {fieldErrors.inviteCode}
                    </span>
                  )}
                </label>
              )}

              <div className="badge-preview-box">
                <div className="badge-preview-live">
                  <span
                    className="avatar-dot avatar-md"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  >
                    {getInitials(previewDisplayName)}
                  </span>
                  <div className="badge-preview-meta">
                    <span className="badge-preview-name">
                      {previewDisplayName}
                      <span className="muted-split">@{normalizedPreviewUser}</span>
                      {isFirstSetup && <span className="you-tag">Admin</span>}
                    </span>
                    <span className="badge-preview-role">{previewRole} · Roll Call badge</span>
                  </div>
                </div>

                <div className="badge-preview-picker">
                  <span className="field-lbl">Badge color</span>
                  <div className="swatch-row" role="group" aria-label="Badge color">
                    {MEMBER_PALETTE.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`color-swatch ${color === hex ? 'is-selected' : ''}`}
                        style={{ backgroundColor: hex }}
                        onClick={() => setColor(hex)}
                        aria-label={`Select badge color ${hex}`}
                        aria-pressed={color === hex}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {error && (
                <p className="feedback-msg is-err auth-error" role="alert">
                  {error}
                </p>
              )}

              <div className="auth-actions">
                <button type="submit" className="btn btn-primary">
                  <span>Next: Pick Starting Numbers</span>
                  <ArrowRightIcon size={15} />
                </button>
                {!isFirstSetup && (
                  <button
                    type="button"
                    className="link-btn auth-switch-link"
                    onClick={() => switchMode('login')}
                  >
                    Already a member? Sign In
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="wizard-body">
              <div className="preset-section">
                <div className="preset-head">
                  <div>
                    <span className="baseline-box-title">Quick Starting Pace</span>
                    <span className="baseline-box-note">
                      Tap a preset or fine-tune any exercise below
                    </span>
                  </div>
                  {activePreset === null && <span className="you-tag">Custom</span>}
                </div>

                <div className="preset-grid" role="group" aria-label="Difficulty presets">
                  {DIFFICULTY_PRESETS.map((preset) => {
                    const isSelected = activePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`preset-btn ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => applyPreset(preset.id)}
                        aria-pressed={isSelected}
                      >
                        <span className="preset-btn-top">
                          <span className="preset-btn-label">{preset.label}</span>
                          {isSelected && (
                            <span className="preset-check" aria-hidden="true">
                              <CheckIcon size={11} />
                            </span>
                          )}
                        </span>
                        <span className="preset-btn-summary">{preset.summary}</span>
                        <span className="preset-btn-numbers">{presetSummaries[preset.id]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="baseline-box">
                <div className="baseline-box-head">
                  <span className="baseline-box-title">
                    Week 1 Targets (per set)
                    {hasManyExercises ? ` · ${activeExercises.length} workouts` : ''}
                  </span>
                  <span className="baseline-box-note">
                    {isSubsetCatalog
                      ? `Pick any ${effectiveRequired} of ${activeExercises.length} per set · editable anytime later`
                      : 'Logged across AM, PM & Night · editable anytime later'}
                  </span>
                </div>

                <div className={`baseline-stepper-grid ${hasManyExercises ? 'is-many' : ''}`}>
                  {activeExercises.map((ex) => {
                    const currentVal = baselines[ex.id] ?? ex.defaultBaseline;
                    const delta = getBaselineStepDelta(ex);
                    return (
                      <div key={ex.id} className="baseline-card">
                        <div className="baseline-field-label">
                          <span className="baseline-ex-title">
                            <ExerciseGlyph kind={ex.icon} size={14} className="exercise-icon" />
                            <span>{ex.name}</span>
                          </span>
                          <span className="increment-tag">
                            {formatWeeklyIncrement(ex.weeklyIncrement, ex.unit)}
                          </span>
                        </div>

                        <div className="baseline-stepper">
                          <button
                            type="button"
                            className="stepper-btn"
                            onClick={() => setExerciseBaseline(ex.id, currentVal - delta)}
                            disabled={currentVal <= MIN_BASELINE}
                            aria-label={`Decrease ${ex.name} starting target`}
                          >
                            <MinusIcon size={13} />
                          </button>

                          <div className="unit-input-wrap stepper-input-wrap">
                            <input
                              type="number"
                              inputMode="numeric"
                              className="text-input num-input"
                              min={MIN_BASELINE}
                              max={MAX_BASELINE}
                              aria-label={`${ex.name} starting target in ${ex.unit}`}
                              value={baselineInputs[ex.id] ?? String(currentVal)}
                              onChange={(e) => handleBaselineInputChange(ex.id, e.target.value)}
                              onBlur={() => handleBaselineInputBlur(ex.id, ex.defaultBaseline)}
                            />
                            <span className="unit-suffix">
                              {ex.unit === 'seconds' ? 'sec' : 'reps'}
                            </span>
                          </div>

                          <button
                            type="button"
                            className="stepper-btn"
                            onClick={() => setExerciseBaseline(ex.id, currentVal + delta)}
                            disabled={currentVal >= MAX_BASELINE}
                            aria-label={`Increase ${ex.name} starting target`}
                          >
                            <PlusIcon size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="progression-preview" aria-label="4-week progression preview">
                <div className="progression-head">
                  <span className="baseline-box-title">4-Week Progression Preview</span>
                  <span className="baseline-box-note">
                    Steps up on Mondays once you hit {weeklyMinDays} qualifying{' '}
                    {weeklyMinDays === 1 ? 'day' : 'days'}/wk — or hold anytime
                  </span>
                </div>

                <div className={`progression-table-scroll ${hasManyExercises ? 'is-many' : ''}`}>
                  <table className="progression-table">
                    <thead>
                      <tr>
                        <th scope="col">Workout</th>
                        {progressionPreview.weeks.map((week) => (
                          <th key={week.mondayKey} scope="col" className="num-col">
                            <span className="prog-wk-num">{week.label}</span>
                            <span className="prog-wk-date">{week.shortDate}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {progressionPreview.rows.map((row) => (
                        <tr key={row.exercise.id}>
                          <td>
                            <span className="prog-ex-cell">
                              <ExerciseGlyph
                                kind={row.exercise.icon}
                                size={13}
                                className="exercise-icon"
                              />
                              <span className="prog-ex-name">{row.exercise.name}</span>
                              <span className="prog-ex-step">
                                {formatWeeklyIncrement(
                                  row.exercise.weeklyIncrement,
                                  row.exercise.unit,
                                )}
                              </span>
                            </span>
                          </td>
                          {row.weekTargets.map((val, idx) => (
                            <td
                              key={`${row.exercise.id}-wk-${idx}`}
                              className={`num-col ${idx === 0 ? 'is-wk1' : ''} ${idx === row.weekTargets.length - 1 ? 'is-wk4' : ''}`}
                            >
                              {formatExerciseAmount(val, row.exercise.unit)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="progression-daily-summary">
                  <span className="prog-summary-label">
                    {isSubsetCatalog
                      ? `Per-workout Week 1 volume (if logged 3×/day):`
                      : 'Week 1 daily volume (3 sets):'}
                  </span>
                  <span className="prog-summary-values">
                    {progressionPreview.rows
                      .slice(0, 6)
                      .map(
                        (row) =>
                          `${formatExerciseTotal(row.dailyWeekOneTotal, row.exercise.unit)} ${row.exercise.name}`,
                      )
                      .join(' · ')}
                    {progressionPreview.rows.length > 6
                      ? ` +${progressionPreview.rows.length - 6} more`
                      : ''}
                  </span>
                </div>
              </div>

              {error && (
                <p className="feedback-msg is-err auth-error" role="alert">
                  {error}
                </p>
              )}

              <div className="auth-actions is-wizard-step2">
                <button
                  type="button"
                  className="btn btn-secondary auth-back-step-btn"
                  onClick={() => {
                    setError(null);
                    setStep(1);
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }}
                  disabled={submitting}
                >
                  <ArrowLeftIcon size={15} />
                  <span>Back</span>
                </button>

                <button
                  type="submit"
                  className="btn btn-primary auth-finish-btn"
                  disabled={submitting}
                >
                  {submitting
                    ? 'Creating account…'
                    : isFirstSetup
                      ? 'Create Admin Account'
                      : `Join ${clubName}`}
                </button>
              </div>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
