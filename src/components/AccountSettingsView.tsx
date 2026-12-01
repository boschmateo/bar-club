import { useEffect, useMemo, useState } from 'react';
import type {
  AppState,
  BadgeCategory,
  BadgeDefinition,
  BadgeIconKind,
  BadgeMaterial,
  BadgeRule,
  BadgeShape,
  ClubSettings,
  ExerciseDefinition,
  ExerciseIconKind,
  ExerciseUnit,
  Member,
  PhysicalBadgeStatus,
  ProgressionAction,
  SessionPeriod,
  SessionWindows,
  UserBadge,
} from '../types';
import { MEMBER_PALETTE } from '../types';
import { ApiError, getClientTimezone } from '../lib/api';
import { formatEdition, getMemberUnlockedBadgeMap } from '../lib/badges';
import {
  DEFAULT_CLUB_TIMEZONE,
  DEFAULT_SESSION_WINDOWS,
  resolveSessionWindows,
  validateSessionWindows,
} from '../lib/dates';
import {
  DEFAULT_REQUIRED_EXERCISES,
  MAX_REQUIRED_EXERCISES,
  MAX_WEEKLY_PROGRESSION_DAYS,
  MIN_REQUIRED_EXERCISES,
  MIN_WEEKLY_PROGRESSION_DAYS,
  computeWeeklyProgressionStatus,
  formatExerciseAmount,
  formatWeeklyIncrement,
  getActiveExercises,
  getEffectiveRequiredCount,
  getEffectiveWeeklyProgressionDays,
  getInitials,
  getUserExerciseTarget,
  getVisibleExercisesForUser,
  resolveHoldLastTarget,
} from '../lib/stats';
import { AdminBadgeStudio } from './AdminBadgeStudio';
import { BadgeCoin2D } from './BadgeCoin2D';
import { ExerciseIconPicker } from './ExerciseIconPicker';
import { RemindersCard } from './RemindersCard';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  DownloadIcon,
  ExerciseGlyph,
  EyeIcon,
  EyeOffIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  TrendUpIcon,
  suggestIconForExerciseName,
} from './Icons';

interface AccountSettingsViewProps {
  state: AppState;
  currentUser: Member;
  todayKey: string;
  onLogout: () => Promise<void>;
  onUpdateProfile: (patch: {
    name?: string;
    role?: string;
    color?: string;
    baselines?: Record<string, number>;
    hiddenExerciseIds?: string[];
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<void>;
  onUpdateProgression: (payload: {
    action: ProgressionAction;
    exerciseId?: string;
  }) => Promise<void>;
  onReplayLevelUp?: () => void;
  onUpdateSettings: (patch: Partial<ClubSettings> & { clubName?: string }) => Promise<void>;
  onCreateExercise: (input: {
    name: string;
    unit: ExerciseUnit;
    defaultBaseline: number;
    weeklyIncrement: number;
    icon?: ExerciseIconKind;
  }) => Promise<void>;
  onUpdateExercise: (
    exerciseId: string,
    patch: {
      name?: string;
      unit?: ExerciseUnit;
      defaultBaseline?: number;
      weeklyIncrement?: number;
      icon?: ExerciseIconKind;
      sortOrder?: number;
      active?: boolean;
    },
  ) => Promise<void>;
  onAdminResetPassword: (userId: string, newPassword: string) => Promise<void>;
  onAdminDeleteUser: (userId: string) => Promise<void>;
  onExportJson: () => Promise<unknown>;
  onCreateBadge: (payload: {
    name: string;
    description: string;
    category?: BadgeCategory;
    shape?: BadgeShape;
    material?: BadgeMaterial;
    icon?: BadgeIconKind;
    rule: BadgeRule;
    isPhysical?: boolean;
    backfillExisting?: boolean;
  }) => Promise<number>;
  onUpdateBadge: (
    badgeId: string,
    patch: { isPhysical?: boolean; active?: boolean },
  ) => Promise<void>;
  onGrantBadge: (
    badgeId: string,
    payload: { userId: string; dedication?: string; physicalStatus?: PhysicalBadgeStatus },
  ) => Promise<void>;
  onUpdateBadgePhysicalStatus: (
    userId: string,
    badgeId: string,
    status: PhysicalBadgeStatus,
  ) => Promise<void>;
  onInspectBadge: (
    badge: BadgeDefinition,
    owner: Member,
    award: UserBadge | null,
    stlPreview?: boolean,
  ) => void;
  onOpenTrophyCase: () => void;
}

const REQUIRED_QUICK_OPTIONS = [1, 2, 3, 4, 5] as const;
const WEEKLY_DAYS_QUICK_OPTIONS = [1, 2, 3, 4, 5] as const;

const COMMON_TIMEZONES = [
  'Europe/Madrid',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Lisbon',
  'Europe/Amsterdam',
  'Europe/Rome',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
] as const;

const WINDOW_SLOT_ROWS: ReadonlyArray<{ slot: SessionPeriod; label: string }> = [
  { slot: 'am', label: 'Morning · AM' },
  { slot: 'pm', label: 'Afternoon · PM' },
  { slot: 'night', label: 'Night' },
];

function getSupportedTimezones(extraZones: Array<string | null | undefined>): {
  common: string[];
  all: string[];
} {
  const commonSet = new Set<string>(COMMON_TIMEZONES);
  for (const z of extraZones) {
    if (z && z.trim()) commonSet.add(z.trim());
  }
  const common = Array.from(commonSet);
  let supported: string[] = [];
  try {
    const intlWithSupported = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    if (typeof intlWithSupported.supportedValuesOf === 'function') {
      supported = intlWithSupported.supportedValuesOf('timeZone').filter((tz) => !commonSet.has(tz));
    }
  } catch {
    supported = [];
  }
  return { common, all: supported };
}

function parseClampedInt(raw: string, min: number, max: number, fallback: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const val = Number(trimmed);
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function AccountSettingsView({
  state,
  currentUser: me,
  todayKey,
  onLogout,
  onUpdateProfile,
  onUpdateProgression,
  onReplayLevelUp,
  onUpdateSettings,
  onCreateExercise,
  onUpdateExercise,
  onAdminResetPassword,
  onAdminDeleteUser,
  onExportJson,
  onCreateBadge,
  onUpdateBadge,
  onGrantBadge,
  onUpdateBadgePhysicalStatus,
  onInspectBadge,
  onOpenTrophyCase,
}: AccountSettingsViewProps) {
  const myUnlockedMap = useMemo(
    () => getMemberUnlockedBadgeMap(state.userBadges, me.id),
    [state.userBadges, me.id],
  );
  const myUnlockedPairs = useMemo(() => {
    const defs = state.badges ?? [];
    return defs
      .map((badge) => ({ badge, award: myUnlockedMap.get(badge.id) ?? null }))
      .filter((p): p is { badge: BadgeDefinition; award: UserBadge } => p.award !== null)
      .sort((a, b) => {
        const aPin = me.pinnedBadgeId === a.badge.id ? 1 : 0;
        const bPin = me.pinnedBadgeId === b.badge.id ? 1 : 0;
        return bPin - aPin || b.award.unlockedAt.localeCompare(a.award.unlockedAt);
      });
  }, [state.badges, myUnlockedMap, me.pinnedBadgeId]);
  const activeExercises = getActiveExercises(state.exercises);
  const archivedExercises = state.exercises.filter((e) => !e.active);
  const configuredRequired =
    state.settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES;
  const effectiveRequired = getEffectiveRequiredCount(
    activeExercises.length,
    configuredRequired,
  );
  const configuredWeeklyMinDays = getEffectiveWeeklyProgressionDays(
    state.settings.weeklyProgressionMinDays,
  );
  const isSubsetCatalog = activeExercises.length > effectiveRequired;
  const weeklyProgression = useMemo(
    () =>
      computeWeeklyProgressionStatus(me, state.exercises, state.logs[me.id], todayKey, state.settings),
    [me, state.exercises, state.logs, todayKey, state.settings],
  );
  const [progressionBusyKey, setProgressionBusyKey] = useState<string | null>(null);

  const [name, setName] = useState(me.name);
  const [role, setRole] = useState(me.role);
  const [color, setColor] = useState(me.color || MEMBER_PALETTE[0]);
  const [baselines, setBaselines] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const ex of state.exercises) {
      map[ex.id] = me.targets?.[ex.id]?.baseline ?? ex.defaultBaseline;
    }
    return map;
  });
  const [hiddenExerciseIds, setHiddenExerciseIds] = useState<string[]>(
    () => me.hiddenExerciseIds ?? [],
  );
  const [lineupNote, setLineupNote] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const configuredWindows = useMemo(
    () => resolveSessionWindows(state.settings.sessionWindows),
    [state.settings.sessionWindows],
  );
  const configuredClubTz = state.settings.clubTimezone ?? DEFAULT_CLUB_TIMEZONE;
  const browserTz = getClientTimezone();

  const [clubName, setClubName] = useState(state.clubName);
  const [inviteCode, setInviteCode] = useState(state.settings.inviteCode ?? '');
  const [requiredInput, setRequiredInput] = useState(String(configuredRequired));
  const [weeklyMinDaysInput, setWeeklyMinDaysInput] = useState(String(configuredWeeklyMinDays));
  const [sessionWindows, setSessionWindows] = useState<SessionWindows>(configuredWindows);
  const [lastNightCustomEnd, setLastNightCustomEnd] = useState<string>(
    configuredWindows.night.end === '24:00' ? '23:30' : configuredWindows.night.end,
  );
  const [clubTimezone, setClubTimezone] = useState<string>(configuredClubTz);
  const [clubMsg, setClubMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const timezoneOptions = useMemo(
    () => getSupportedTimezones([configuredClubTz, clubTimezone, browserTz]),
    [configuredClubTz, clubTimezone, browserTz],
  );
  const windowsValidation = useMemo(
    () => validateSessionWindows(sessionWindows),
    [sessionWindows],
  );
  const hasBlockGaps =
    windowsValidation.ok &&
    (sessionWindows.am.end !== sessionWindows.pm.start ||
      sessionWindows.pm.end !== sessionWindows.night.start);

  // Create workout form state
  const [newExName, setNewExName] = useState('');
  const [newExUnit, setNewExUnit] = useState<ExerciseUnit>('reps');
  const [newExDefault, setNewExDefault] = useState('10');
  const [newExInc, setNewExInc] = useState('1');
  const [newExIcon, setNewExIcon] = useState<ExerciseIconKind>('generic');
  const [newExIconManual, setNewExIconManual] = useState(false);
  const [creatingEx, setCreatingEx] = useState(false);

  // Inline edit workout state
  const [editingExId, setEditingExId] = useState<string | null>(null);
  const [editExName, setEditExName] = useState('');
  const [editExUnit, setEditExUnit] = useState<ExerciseUnit>('reps');
  const [editExDefault, setEditExDefault] = useState('10');
  const [editExInc, setEditExInc] = useState('1');
  const [editExIcon, setEditExIcon] = useState<ExerciseIconKind>('generic');
  const [savingEdit, setSavingEdit] = useState(false);
  const [reorderingExId, setReorderingExId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [exMsg, setExMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [adminMsg, setAdminMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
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

  useEffect(() => {
    setHiddenExerciseIds(me.hiddenExerciseIds ?? []);
    setLineupNote(null);
  }, [me.hiddenExerciseIds]);

  useEffect(() => {
    setRequiredInput(String(configuredRequired));
  }, [configuredRequired]);

  useEffect(() => {
    setWeeklyMinDaysInput(String(configuredWeeklyMinDays));
  }, [configuredWeeklyMinDays]);

  useEffect(() => {
    setSessionWindows(configuredWindows);
    if (configuredWindows.night.end !== '24:00') {
      setLastNightCustomEnd(configuredWindows.night.end);
    }
  }, [configuredWindows]);

  useEffect(() => {
    setClubTimezone(configuredClubTz);
  }, [configuredClubTz]);

  const handleProgressionAction = async (action: ProgressionAction, exerciseId?: string) => {
    const busyKey = `${action}:${exerciseId ?? 'all'}`;
    setProfileMsg(null);
    setProgressionBusyKey(busyKey);
    try {
      await onUpdateProgression({ action, exerciseId });
    } catch (err) {
      setProfileMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to update progression pace.',
      });
    } finally {
      setProgressionBusyKey(null);
    }
  };

  const effectiveVisibleExercises = getVisibleExercisesForUser(
    activeExercises,
    hiddenExerciseIds,
    configuredRequired,
  );
  const effectiveVisibleIds = new Set(effectiveVisibleExercises.map((e) => e.id));
  const effectiveHiddenIds = activeExercises
    .filter((ex) => !effectiveVisibleIds.has(ex.id))
    .map((ex) => ex.id);

  const handleToggleAccountVisibility = (exerciseId: string) => {
    if (effectiveVisibleIds.has(exerciseId)) {
      if (effectiveVisibleExercises.length <= effectiveRequired) {
        setLineupNote(
          `Keep at least ${effectiveRequired} ${effectiveRequired === 1 ? 'workout' : 'workouts'} visible — show another workout first to swap.`,
        );
        return;
      }
      setLineupNote(null);
      setHiddenExerciseIds([...effectiveHiddenIds, exerciseId]);
    } else {
      setLineupNote(null);
      setHiddenExerciseIds(effectiveHiddenIds.filter((id) => id !== exerciseId));
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    try {
      await onUpdateProfile({
        name: name.trim(),
        role: role.trim(),
        color,
        baselines,
        hiddenExerciseIds: effectiveHiddenIds,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      setCurrentPassword('');
      setNewPassword('');
      setLineupNote(null);
      setProfileMsg({ kind: 'ok', text: 'Profile, board visibility, and personal targets saved.' });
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
    const validated = validateSessionWindows(sessionWindows);
    if (!validated.ok) {
      setClubMsg({ kind: 'err', text: validated.error });
      return;
    }
    const parsedRequired = parseClampedInt(
      requiredInput,
      MIN_REQUIRED_EXERCISES,
      MAX_REQUIRED_EXERCISES,
      configuredRequired,
    );
    const parsedWeeklyMinDays = parseClampedInt(
      weeklyMinDaysInput,
      MIN_WEEKLY_PROGRESSION_DAYS,
      MAX_WEEKLY_PROGRESSION_DAYS,
      configuredWeeklyMinDays,
    );
    try {
      await onUpdateSettings({
        clubName,
        inviteCode,
        requiredExercisesPerSession: parsedRequired,
        weeklyProgressionMinDays: parsedWeeklyMinDays,
        clubTimezone,
        sessionWindows: validated.windows,
      });
      setRequiredInput(String(parsedRequired));
      setWeeklyMinDaysInput(String(parsedWeeklyMinDays));
      setClubMsg({ kind: 'ok', text: 'Club rules & daily time blocks saved to SQLite.' });
    } catch (err) {
      setClubMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to update rules.',
      });
    }
  };

  const handleUpdateWindowField = (
    slot: SessionPeriod,
    field: 'start' | 'end',
    value: string,
  ) => {
    setClubMsg(null);
    if (slot === 'night' && field === 'end' && value !== '24:00' && value) {
      setLastNightCustomEnd(value);
    }
    setSessionWindows((prev) => ({
      ...prev,
      [slot]: {
        ...prev[slot],
        [field]: value,
      },
    }));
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
    const defaultBaseline = parseClampedInt(
      newExDefault,
      1,
      600,
      newExUnit === 'seconds' ? 30 : 10,
    );
    const weeklyIncrement = parseClampedInt(newExInc, 0, 120, 0);
    setCreatingEx(true);
    try {
      await onCreateExercise({
        name: trimmed,
        unit: newExUnit,
        defaultBaseline,
        weeklyIncrement,
        icon: newExIcon,
      });
      setNewExName('');
      setNewExUnit('reps');
      setNewExDefault('10');
      setNewExInc('1');
      setNewExIcon('generic');
      setNewExIconManual(false);
      setExMsg({
        kind: 'ok',
        text: `Added "${trimmed}" to the workout catalog for all teammates.`,
      });
    } catch (err) {
      setExMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Could not add workout.',
      });
    } finally {
      setCreatingEx(false);
    }
  };

  const startEditingExercise = (ex: ExerciseDefinition) => {
    setExMsg(null);
    setEditingExId(ex.id);
    setEditExName(ex.name);
    setEditExUnit(ex.unit);
    setEditExDefault(String(ex.defaultBaseline));
    setEditExInc(String(ex.weeklyIncrement));
    setEditExIcon(ex.icon);
  };

  const cancelEditingExercise = () => {
    setEditingExId(null);
  };

  const handleSaveExerciseEdit = async (e: React.FormEvent, exId: string) => {
    e.preventDefault();
    setExMsg(null);
    const trimmed = editExName.trim();
    if (!trimmed) {
      setExMsg({ kind: 'err', text: 'Workout name cannot be empty.' });
      return;
    }
    const defaultBaseline = parseClampedInt(
      editExDefault,
      1,
      600,
      editExUnit === 'seconds' ? 30 : 10,
    );
    const weeklyIncrement = parseClampedInt(editExInc, 0, 120, 0);
    setSavingEdit(true);
    try {
      await onUpdateExercise(exId, {
        name: trimmed,
        unit: editExUnit,
        defaultBaseline,
        weeklyIncrement,
        icon: editExIcon,
      });
      setEditingExId(null);
      setExMsg({ kind: 'ok', text: `Updated "${trimmed}".` });
    } catch (err) {
      setExMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Could not update workout.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleMoveExercise = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= activeExercises.length) return;
    const current = activeExercises[index];
    const neighbor = activeExercises[targetIdx];
    if (!current || !neighbor) return;

    setExMsg(null);
    setReorderingExId(current.id);
    try {
      const sameOrder = current.sortOrder === neighbor.sortOrder;
      const nextCurrentOrder = sameOrder ? targetIdx : neighbor.sortOrder;
      const nextNeighborOrder = sameOrder ? index : current.sortOrder;
      await onUpdateExercise(current.id, { sortOrder: nextCurrentOrder });
      await onUpdateExercise(neighbor.id, { sortOrder: nextNeighborOrder });
    } catch (err) {
      setExMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Could not reorder workout.',
      });
    } finally {
      setReorderingExId(null);
    }
  };

  const handleToggleExerciseActive = async (ex: ExerciseDefinition) => {
    setExMsg(null);
    try {
      await onUpdateExercise(ex.id, { active: !ex.active });
      if (editingExId === ex.id && ex.active) {
        setEditingExId(null);
      }
    } catch (err) {
      setExMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Could not update workout.',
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
      a.download = `spbaroffice-export-${todayKey}.json`;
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
    const allTargetSummaries = activeExercises.map((ex) => {
      const { target } = getUserExerciseTarget(member, ex, todayKey);
      return `${formatExerciseAmount(target, ex.unit)} ${ex.name}`;
    });
    const shownTargets = allTargetSummaries.slice(0, 4).join(' · ');
    const hiddenTargetsCount = Math.max(0, allTargetSummaries.length - 4);
    const progressingForMember = activeExercises.filter((ex) => ex.weeklyIncrement > 0);
    const memberAllHolding =
      progressingForMember.length > 0 &&
      progressingForMember.every(
        (ex) => getUserExerciseTarget(member, ex, todayKey).isHolding,
      );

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
              {memberAllHolding && <span className="you-tag is-hold-tag">Holding</span>}
            </div>
            <div className="roster-meta" title={allTargetSummaries.join(' · ')}>
              {member.role} · {shownTargets}
              {hiddenTargetsCount > 0 ? ` +${hiddenTargetsCount} more` : ''}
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

  const minWorkoutsHelper = isSubsetCatalog
    ? `Members complete any ${effectiveRequired} of ${activeExercises.length} active workouts to mark AM, PM, or Night done. Extra workouts count as bonus volume.`
    : activeExercises.length < configuredRequired
      ? `Only ${activeExercises.length} active ${activeExercises.length === 1 ? 'workout' : 'workouts'} right now, so completing all ${effectiveRequired} marks a session done (will require ${configuredRequired} once more workouts are added).`
      : `Completing all ${effectiveRequired} active ${effectiveRequired === 1 ? 'workout' : 'workouts'} marks a session done. Add more workouts above to let members pick any ${configuredRequired}.`;

  const streakRuleDesc =
    state.settings.streakRule === 'full'
      ? 'all 3 sessions (AM + PM + Night)'
      : state.settings.streakRule === 'two'
        ? 'at least 2 of 3 sessions'
        : 'at least 1 session';
  const weeklyMinDaysHelper = `Members must log at least ${configuredWeeklyMinDays} qualifying ${configuredWeeklyMinDays === 1 ? 'day' : 'days'} (${streakRuleDesc}) in a Mon–Sun week to advance on Monday. Missed or quiet weeks stay flat.`;

  const previewDefaultNum = parseClampedInt(
    newExDefault,
    1,
    600,
    newExUnit === 'seconds' ? 30 : 10,
  );
  const previewIncNum = parseClampedInt(newExInc, 0, 120, 0);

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

          <div id="my-targets" className="baseline-box">
            <div className="baseline-box-head">
              <span className="baseline-box-title">
                My Targets &amp; Weekly Progression
                {activeExercises.length > 5 ? ` · ${activeExercises.length} workouts` : ''}
              </span>
              <span className="baseline-box-note">
                {isSubsetCatalog
                  ? `Showing ${effectiveVisibleExercises.length}/${activeExercises.length} on board · min ${effectiveRequired}`
                  : `Steps up Mondays after ${configuredWeeklyMinDays} qualifying ${configuredWeeklyMinDays === 1 ? 'day' : 'days'} — or hold anytime`}
              </span>
            </div>

            {weeklyProgression.progressingCount > 0 && (
              <div
                className={`baseline-pace-bar ${weeklyProgression.allHolding ? 'is-holding' : weeklyProgression.unlocked ? 'is-unlocked' : ''}`}
              >
                <div className="baseline-pace-info">
                  <span className="baseline-pace-icon" aria-hidden="true">
                    {weeklyProgression.allHolding ? (
                      <PauseIcon size={12} />
                    ) : (
                      <TrendUpIcon size={13} />
                    )}
                  </span>
                  <div className="baseline-pace-copy">
                    <span className="baseline-pace-title">
                      {weeklyProgression.allHolding
                        ? 'Holding pace across all workouts'
                        : weeklyProgression.unlocked
                          ? `Monday level-up unlocked (${weeklyProgression.qualifyingDays}/${weeklyProgression.requiredDays} days)`
                          : `This week: ${weeklyProgression.qualifyingDays}/${weeklyProgression.requiredDays} qualifying ${weeklyProgression.requiredDays === 1 ? 'day' : 'days'}`}
                    </span>
                    <span className="baseline-pace-sub">
                      {weeklyProgression.allHolding
                        ? 'Targets stay flat on Mondays until you resume.'
                        : weeklyProgression.someHolding
                          ? `${weeklyProgression.holdingCount} of ${weeklyProgression.progressingCount} workouts holding pace.`
                          : weeklyProgression.hasStepBackTarget
                            ? 'Bumped on Monday — stay at your last completed numbers anytime if it feels too steep.'
                            : 'Missed or quiet weeks stay flat automatically.'}
                    </span>
                  </div>
                </div>
                <div className="baseline-pace-actions">
                  {weeklyProgression.leveledUpThisWeek && onReplayLevelUp && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={onReplayLevelUp}
                    >
                      <TrendUpIcon size={11} />
                      <span>Replay level-up</span>
                    </button>
                  )}
                  {!weeklyProgression.allHolding && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      disabled={progressionBusyKey !== null}
                      onClick={() => void handleProgressionAction('hold_last')}
                    >
                      <PauseIcon size={11} />
                      <span>
                        {weeklyProgression.hasStepBackTarget
                          ? 'Stay at last numbers'
                          : 'Hold all'}
                      </span>
                    </button>
                  )}
                  {weeklyProgression.someHolding && (
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={progressionBusyKey !== null}
                      onClick={() => void handleProgressionAction('resume')}
                    >
                      <PlayIcon size={11} />
                      <span>Resume all</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {isSubsetCatalog && (
              <div className="account-lineup-section">
                <div className="account-lineup-head">
                  <span className="account-lineup-label">
                    Show / Hide on My Board (min {effectiveRequired})
                  </span>
                  {effectiveHiddenIds.length > 0 && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setLineupNote(null);
                        setHiddenExerciseIds([]);
                      }}
                    >
                      Show all
                    </button>
                  )}
                </div>
                <div className="lineup-chip-grid is-compact" role="group" aria-label="Show or hide workouts on your board">
                  {activeExercises.map((ex) => {
                    const isVisible = effectiveVisibleIds.has(ex.id);
                    const lockedAtMin =
                      isVisible && effectiveVisibleExercises.length <= effectiveRequired;
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        className={`lineup-chip ${isVisible ? 'is-visible' : 'is-hidden'} ${lockedAtMin ? 'is-min-locked' : ''}`}
                        aria-pressed={isVisible}
                        onClick={() => handleToggleAccountVisibility(ex.id)}
                      >
                        <span className="lineup-chip-eye" aria-hidden="true">
                          {isVisible ? <EyeIcon size={12} /> : <EyeOffIcon size={12} />}
                        </span>
                        <ExerciseGlyph kind={ex.icon} size={13} className="exercise-icon" />
                        <span className="lineup-chip-name">{ex.name}</span>
                      </button>
                    );
                  })}
                </div>
                {(lineupNote || effectiveVisibleExercises.length <= effectiveRequired) && (
                  <p className={`lineup-drawer-note ${lineupNote ? 'is-alert' : ''}`} role="status">
                    {lineupNote ??
                      `Minimum ${effectiveRequired} visible — turn on another workout first to swap.`}
                  </p>
                )}
              </div>
            )}

            <div className={`baseline-grid ${activeExercises.length > 6 ? 'is-many' : ''}`}>
              {activeExercises.map((ex) => {
                const live = getUserExerciseTarget(me, ex, todayKey);
                const holdPreview = resolveHoldLastTarget(me, ex, todayKey);
                const isHiddenOnBoard = isSubsetCatalog && !effectiveVisibleIds.has(ex.id);
                const draftBaseline = baselines[ex.id] ?? live.baseline;
                const livePreviewTarget = Math.max(1, draftBaseline + live.earnedIncrement);
                const stepSize = ex.weeklyIncrement > 0 ? ex.weeklyIncrement : 1;
                const stepBackTarget = Math.max(
                  live.baseline,
                  live.target - stepSize,
                );
                const showPaceControls =
                  ex.weeklyIncrement > 0 || live.earnedIncrement > 0 || live.isHolding;

                return (
                  <div
                    key={ex.id}
                    className={`baseline-target-card ${isHiddenOnBoard ? 'is-hidden-baseline' : ''} ${live.isHolding ? 'is-holding' : ''}`}
                  >
                    <label className="field">
                      <span className="baseline-field-label">
                        <span className="baseline-ex-title">
                          <ExerciseGlyph kind={ex.icon} size={14} className="exercise-icon" />
                          <span>{ex.name}</span>
                        </span>
                        <span
                          className={`increment-tag ${live.isHolding ? 'is-hold' : ''}`}
                          title={
                            live.earnedIncrement > 0
                              ? `Week 1 start ${formatExerciseAmount(draftBaseline, ex.unit)} + ${formatExerciseAmount(live.earnedIncrement, ex.unit)} earned`
                              : `Week 1 start ${formatExerciseAmount(draftBaseline, ex.unit)}`
                          }
                        >
                          {isHiddenOnBoard
                            ? 'Hidden'
                            : `Now: ${formatExerciseAmount(livePreviewTarget, ex.unit)}`}
                        </span>
                      </span>

                      <span className="baseline-target-meta">
                        <span>
                          {live.isHolding
                            ? 'Holding pace'
                            : ex.weeklyIncrement === 0
                              ? 'Flat target'
                              : live.leveledUpThisWeek
                                ? `Leveled up ↑ · ${formatWeeklyIncrement(ex.weeklyIncrement, ex.unit)}`
                                : `Auto · ${formatWeeklyIncrement(ex.weeklyIncrement, ex.unit)}`}
                        </span>
                        {live.earnedIncrement > 0 && (
                          <span className="baseline-earned-chip">
                            +{ex.unit === 'seconds' ? `${live.earnedIncrement}s` : live.earnedIncrement}
                          </span>
                        )}
                      </span>

                      <div className="unit-input-wrap">
                        <input
                          type="number"
                          className="text-input num-input"
                          aria-label={`${ex.name} Week 1 starting baseline`}
                          min={1}
                          max={600}
                          value={draftBaseline}
                          onChange={(e) =>
                            setBaselines((prev) => ({
                              ...prev,
                              [ex.id]: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                        />
                        <span className="unit-suffix">
                          {ex.unit === 'seconds' ? 'wk1 s' : 'wk1'}
                        </span>
                      </div>
                    </label>

                    {showPaceControls && (
                      <div className="baseline-card-controls">
                        {live.isHolding ? (
                          <>
                            <button
                              type="button"
                              className="pace-mini-btn is-resume"
                              disabled={progressionBusyKey !== null}
                              onClick={() => void handleProgressionAction('resume', ex.id)}
                            >
                              <PlayIcon size={10} />
                              <span>Resume</span>
                            </button>
                            {live.earnedIncrement > 0 && (
                              <button
                                type="button"
                                className="pace-mini-btn"
                                disabled={progressionBusyKey !== null}
                                title={`Drop back 1 step to ${formatExerciseAmount(stepBackTarget, ex.unit)}`}
                                onClick={() => void handleProgressionAction('step_back', ex.id)}
                              >
                                Drop to {formatExerciseAmount(stepBackTarget, ex.unit)}
                              </button>
                            )}
                          </>
                        ) : holdPreview.willStepBack ? (
                          <>
                            <button
                              type="button"
                              className="pace-mini-btn is-stepback"
                              disabled={progressionBusyKey !== null}
                              title={`Drop back to your last completed target (${formatExerciseAmount(holdPreview.holdTarget, ex.unit)}) and pause Monday increases`}
                              onClick={() => void handleProgressionAction('hold_last', ex.id)}
                            >
                              <PauseIcon size={10} />
                              <span>
                                Stay at {formatExerciseAmount(holdPreview.holdTarget, ex.unit)}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="pace-mini-btn"
                              disabled={progressionBusyKey !== null}
                              title={`Hold at ${formatExerciseAmount(live.target, ex.unit)} without dropping back`}
                              onClick={() => void handleProgressionAction('hold_current', ex.id)}
                            >
                              Hold {formatExerciseAmount(live.target, ex.unit)}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="pace-mini-btn"
                              disabled={progressionBusyKey !== null}
                              title={`Hold at ${formatExerciseAmount(live.target, ex.unit)} so Monday stays flat`}
                              onClick={() => void handleProgressionAction('hold_last', ex.id)}
                            >
                              <PauseIcon size={10} />
                              <span>Hold {formatExerciseAmount(live.target, ex.unit)}</span>
                            </button>
                            {live.earnedIncrement > 0 && (
                              <button
                                type="button"
                                className="pace-mini-btn"
                                disabled={progressionBusyKey !== null}
                                title={`Drop back 1 step to ${formatExerciseAmount(stepBackTarget, ex.unit)} and hold`}
                                onClick={() => void handleProgressionAction('step_back', ex.id)}
                              >
                                Drop to {formatExerciseAmount(stepBackTarget, ex.unit)}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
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

        {me.isAdmin && (
          <div className="hosting-box">
            <h3>Database Snapshot</h3>
            <p className="field-help">
              All accounts, personalized targets, workouts, and AM/PM/Night logs live in SQLite.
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
        )}
      </section>

      {/* Right column: My Trophies, Reminders, Workouts, Club Rules, Badge Studio, Roster */}
      <div className="settings-stack">
        <section className="panel my-trophies-card">
          <div className="panel-head">
            <div>
              <h2>My Trophies</h2>
              <p className="panel-sub">
                {myUnlockedPairs.length} earned of {(state.badges ?? []).filter((b) => b.active).length} club trophies. Tap any trophy to spin in 3D or pin it.
              </p>
            </div>
            <button type="button" className="btn btn-ghost btn-xs" onClick={onOpenTrophyCase}>
              All Trophies →
            </button>
          </div>

          {myUnlockedPairs.length === 0 ? (
            <div className="my-trophies-body">
              <p className="field-help">
                Complete your first session on the board to unlock your first trophy.
              </p>
            </div>
          ) : (
            <div className="my-trophies-body">
              <div className="my-trophies-strip">
                {myUnlockedPairs.slice(0, 6).map(({ badge, award }) => (
                  <button
                    key={badge.id}
                    type="button"
                    className={`mini-trophy-pill ${me.pinnedBadgeId === badge.id ? 'is-pinned' : ''}`}
                    onClick={() => onInspectBadge(badge, me, award)}
                  >
                    <BadgeCoin2D
                      shape={badge.shape}
                      material={badge.material}
                      icon={badge.icon}
                      size={38}
                    />
                    <span className="mini-trophy-name">{badge.name}</span>
                    <span className="mini-trophy-ed">{formatEdition(award.editionNumber)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <RemindersCard
          sessionWindows={state.settings.sessionWindows}
          clubTimezone={state.settings.clubTimezone}
        />

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Workouts &amp; Weekly Progression</h2>
              <p className="panel-sub">
                {me.isAdmin
                  ? 'Define club workouts, logos, default starts, and earned Monday increases.'
                  : `Hit ${configuredWeeklyMinDays} qualifying ${configuredWeeklyMinDays === 1 ? 'day' : 'days'} in a week to advance by the step below on Monday (or hold anytime).`}
              </p>
            </div>
            <span className="rule-badge">
              {isSubsetCatalog
                ? `${activeExercises.length} active · min ${effectiveRequired}/set`
                : `${activeExercises.length} active`}
            </span>
          </div>

          <ul className="roster-list workout-catalog-list">
            {activeExercises.map((ex, idx) => {
              const isEditing = me.isAdmin && editingExId === ex.id;
              const isOnlyActive = activeExercises.length <= 1;

              if (isEditing) {
                return (
                  <li key={ex.id} className="workout-edit-item">
                    <form
                      className="workout-edit-form"
                      onSubmit={(e) => void handleSaveExerciseEdit(e, ex.id)}
                    >
                      <div className="workout-edit-head">
                        <span className="workout-edit-title">
                          <span className="workout-logo-badge is-preview">
                            <ExerciseGlyph kind={editExIcon} size={16} />
                          </span>
                          <span>Edit {ex.name}</span>
                        </span>
                        <span className="increment-tag">
                          {formatExerciseAmount(
                            parseClampedInt(editExDefault, 1, 600, ex.defaultBaseline),
                            editExUnit,
                          )}{' '}
                          · {formatWeeklyIncrement(parseClampedInt(editExInc, 0, 120, 0), editExUnit)}
                        </span>
                      </div>

                      <div className="form-row">
                        <label className="field">
                          <span>Workout Name</span>
                          <input
                            type="text"
                            className="text-input"
                            value={editExName}
                            onChange={(e) => setEditExName(e.target.value)}
                            maxLength={32}
                            required
                          />
                        </label>
                        <label className="field">
                          <span>Measurement</span>
                          <select
                            className="select-input"
                            value={editExUnit}
                            onChange={(e) => setEditExUnit(e.target.value as ExerciseUnit)}
                          >
                            <option value="reps">Reps (count)</option>
                            <option value="seconds">Seconds (uses Stopwatch)</option>
                          </select>
                        </label>
                      </div>

                      <div className="form-row">
                        <label className="field">
                          <span>Default Start ({editExUnit === 'seconds' ? 'sec' : 'reps'})</span>
                          <input
                            type="number"
                            className="text-input num-input"
                            min={1}
                            max={600}
                            value={editExDefault}
                            onChange={(e) => setEditExDefault(e.target.value)}
                            required
                          />
                        </label>
                        <label className="field">
                          <span>
                            Weekly Increase (+{editExUnit === 'seconds' ? 'sec' : 'reps'}/wk)
                          </span>
                          <input
                            type="number"
                            className="text-input num-input"
                            min={0}
                            max={120}
                            value={editExInc}
                            onChange={(e) => setEditExInc(e.target.value)}
                            required
                          />
                          <span className="field-help">Set 0 for flat (no weekly increase).</span>
                        </label>
                      </div>

                      <ExerciseIconPicker
                        value={editExIcon}
                        onChange={setEditExIcon}
                        label="Workout Logo"
                      />

                      <div className="workout-edit-actions">
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          disabled={savingEdit}
                        >
                          {savingEdit ? 'Saving…' : 'Save Workout'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={cancelEditingExercise}
                          disabled={savingEdit}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  </li>
                );
              }

              return (
                <li key={ex.id} className="roster-item workout-row">
                  <div className="workout-row-identity">
                    <span className="workout-logo-badge" aria-hidden="true">
                      <ExerciseGlyph kind={ex.icon} size={17} />
                    </span>
                    <div className="workout-row-copy">
                      <div className="roster-name">{ex.name}</div>
                      <div className="roster-meta">
                        Default: {formatExerciseAmount(ex.defaultBaseline, ex.unit)} ·{' '}
                        {formatWeeklyIncrement(ex.weeklyIncrement, ex.unit)} ·{' '}
                        {ex.unit === 'seconds' ? 'Stopwatch' : 'Reps'}
                      </div>
                    </div>
                  </div>

                  {me.isAdmin && (
                    <div className="workout-row-actions">
                      <div className="workout-order-btns" role="group" aria-label={`Reorder ${ex.name}`}>
                        <button
                          type="button"
                          className="icon-btn icon-btn-xs"
                          disabled={idx === 0 || reorderingExId !== null}
                          onClick={() => void handleMoveExercise(idx, -1)}
                          aria-label={`Move ${ex.name} up`}
                          title="Move up"
                        >
                          <ChevronUpIcon size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-xs"
                          disabled={idx === activeExercises.length - 1 || reorderingExId !== null}
                          onClick={() => void handleMoveExercise(idx, 1)}
                          aria-label={`Move ${ex.name} down`}
                          title="Move down"
                        >
                          <ChevronDownIcon size={13} />
                        </button>
                      </div>

                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => startEditingExercise(ex)}
                      >
                        <PencilIcon size={12} />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={isOnlyActive}
                        title={
                          isOnlyActive
                            ? 'Keep at least one active workout in the catalog'
                            : `Archive ${ex.name}`
                        }
                        onClick={() => void handleToggleExerciseActive(ex)}
                      >
                        Archive
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {me.isAdmin && archivedExercises.length > 0 && (
            <div className="archived-workouts-bar">
              <button
                type="button"
                className="link-btn archived-toggle-btn"
                aria-expanded={showArchived}
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived
                  ? `Hide archived (${archivedExercises.length})`
                  : `Restore archived (${archivedExercises.length})`}
              </button>
              {showArchived && (
                <ul className="roster-list archived-workouts-list">
                  {archivedExercises.map((ex) => (
                    <li key={ex.id} className="roster-item workout-row is-archived">
                      <div className="workout-row-identity">
                        <span className="workout-logo-badge" aria-hidden="true">
                          <ExerciseGlyph kind={ex.icon} size={17} />
                        </span>
                        <div className="workout-row-copy">
                          <div className="roster-name">
                            {ex.name}
                            <span className="you-tag">Archived</span>
                          </div>
                          <div className="roster-meta">
                            Default: {formatExerciseAmount(ex.defaultBaseline, ex.unit)} ·{' '}
                            {formatWeeklyIncrement(ex.weeklyIncrement, ex.unit)} ·{' '}
                            {ex.unit === 'seconds' ? 'Stopwatch' : 'Reps'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => void handleToggleExerciseActive(ex)}
                      >
                        Restore
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {exMsg && (
            <p className={`feedback-msg is-${exMsg.kind}`} style={{ marginTop: 12 }} role="status">
              {exMsg.text}
            </p>
          )}

          {me.isAdmin && (
            <form className="add-member-form workout-create-form" onSubmit={handleAddExercise}>
              <div className="workout-create-head">
                <h3>Add Workout to Catalog</h3>
                <span className="workout-create-preview">
                  <ExerciseGlyph kind={newExIcon} size={14} className="exercise-icon" />
                  <span>
                    {formatExerciseAmount(previewDefaultNum, newExUnit)} ·{' '}
                    {formatWeeklyIncrement(previewIncNum, newExUnit)}
                  </span>
                </span>
              </div>

              <div className="form-row">
                <label className="field">
                  <span>New Workout Name</span>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="e.g. Dips, Plank, Squats"
                    value={newExName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setNewExName(nextName);
                      if (!newExIconManual) {
                        setNewExIcon(suggestIconForExerciseName(nextName, newExUnit));
                      }
                    }}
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
                      setNewExDefault(u === 'seconds' ? '30' : '10');
                      setNewExInc(u === 'seconds' ? '5' : '1');
                      if (!newExIconManual) {
                        setNewExIcon(suggestIconForExerciseName(newExName, u));
                      }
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
                    onChange={(e) => setNewExDefault(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>Weekly Increase (+{newExUnit === 'seconds' ? 'sec' : 'reps'}/wk)</span>
                  <input
                    type="number"
                    className="text-input num-input"
                    min={0}
                    max={120}
                    value={newExInc}
                    onChange={(e) => setNewExInc(e.target.value)}
                    required
                  />
                  <span className="field-help">Set 0 for flat (no weekly step-up).</span>
                </label>
              </div>

              <ExerciseIconPicker
                value={newExIcon}
                onChange={(kind) => {
                  setNewExIcon(kind);
                  setNewExIconManual(true);
                }}
                label="Workout Logo"
              />

              <div>
                <button type="submit" className="btn btn-primary btn-sm" disabled={creatingEx}>
                  <PlusIcon size={14} />
                  <span>{creatingEx ? 'Adding…' : 'Add Workout'}</span>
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
                  ? 'Controls session requirements, streaks, and new signups.'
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

            <div className="field">
              <span>Min Workouts Per Session (AM / PM / Night)</span>
              <div className="min-workouts-control">
                <div className="seg-control min-workouts-presets" role="group" aria-label="Quick minimum workouts per session">
                  {REQUIRED_QUICK_OPTIONS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={!me.isAdmin}
                      className={`seg-btn ${configuredRequired === n ? 'is-active' : ''}`}
                      onClick={() => {
                        setRequiredInput(String(n));
                        void handleQuickRule({ requiredExercisesPerSession: n });
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="min-workouts-custom">
                  <input
                    type="number"
                    className="text-input num-input min-workouts-input"
                    min={MIN_REQUIRED_EXERCISES}
                    max={MAX_REQUIRED_EXERCISES}
                    disabled={!me.isAdmin}
                    aria-label="Minimum workouts required per session"
                    value={requiredInput}
                    onChange={(e) => setRequiredInput(e.target.value)}
                    onBlur={() => {
                      const parsed = parseClampedInt(
                        requiredInput,
                        MIN_REQUIRED_EXERCISES,
                        MAX_REQUIRED_EXERCISES,
                        configuredRequired,
                      );
                      setRequiredInput(String(parsed));
                      if (me.isAdmin && parsed !== configuredRequired) {
                        void handleQuickRule({ requiredExercisesPerSession: parsed });
                      }
                    }}
                  />
                  <span className="min-workouts-suffix">min</span>
                </div>
              </div>
              <span className="field-help">{minWorkoutsHelper}</span>
            </div>

            <div className="field">
              <span>Weekly Level-Up Requirement (Qualifying Days / Week)</span>
              <div className="min-workouts-control">
                <div
                  className="seg-control min-workouts-presets"
                  role="group"
                  aria-label="Quick weekly qualifying days requirement"
                >
                  {WEEKLY_DAYS_QUICK_OPTIONS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={!me.isAdmin}
                      className={`seg-btn ${configuredWeeklyMinDays === n ? 'is-active' : ''}`}
                      onClick={() => {
                        setWeeklyMinDaysInput(String(n));
                        void handleQuickRule({ weeklyProgressionMinDays: n });
                      }}
                    >
                      {n}d
                    </button>
                  ))}
                </div>
                <div className="min-workouts-custom">
                  <input
                    type="number"
                    className="text-input num-input min-workouts-input"
                    min={MIN_WEEKLY_PROGRESSION_DAYS}
                    max={MAX_WEEKLY_PROGRESSION_DAYS}
                    disabled={!me.isAdmin}
                    aria-label="Qualifying days per week required to level up on Monday"
                    value={weeklyMinDaysInput}
                    onChange={(e) => setWeeklyMinDaysInput(e.target.value)}
                    onBlur={() => {
                      const parsed = parseClampedInt(
                        weeklyMinDaysInput,
                        MIN_WEEKLY_PROGRESSION_DAYS,
                        MAX_WEEKLY_PROGRESSION_DAYS,
                        configuredWeeklyMinDays,
                      );
                      setWeeklyMinDaysInput(String(parsed));
                      if (me.isAdmin && parsed !== configuredWeeklyMinDays) {
                        void handleQuickRule({ weeklyProgressionMinDays: parsed });
                      }
                    }}
                  />
                  <span className="min-workouts-suffix">days</span>
                </div>
              </div>
              <span className="field-help">{weeklyMinDaysHelper}</span>
            </div>

            <div className="time-blocks-box">
              <div className="time-blocks-head">
                <span className="time-blocks-title">
                  <ClockIcon size={14} />
                  <span>Daily Live Time Blocks (BeReal Windows)</span>
                </span>
                {me.isAdmin && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setClubMsg(null);
                      setSessionWindows({
                        am: { ...DEFAULT_SESSION_WINDOWS.am },
                        pm: { ...DEFAULT_SESSION_WINDOWS.pm },
                        night: { ...DEFAULT_SESSION_WINDOWS.night },
                      });
                    }}
                  >
                    Reset defaults
                  </button>
                )}
              </div>

              <div className="time-blocks-list">
                {WINDOW_SLOT_ROWS.map(({ slot, label }) => {
                  const win = sessionWindows[slot];
                  const isNightMidnight = slot === 'night' && win.end === '24:00';
                  return (
                    <div key={slot} className="time-block-row">
                      <span className={`period-badge is-${slot}`}>{label}</span>
                      <div className="time-block-inputs">
                        <input
                          type="time"
                          className="text-input time-input"
                          aria-label={`${label} start time`}
                          value={win.start}
                          disabled={!me.isAdmin}
                          onChange={(e) => handleUpdateWindowField(slot, 'start', e.target.value)}
                          required
                        />
                        <span className="time-block-sep" aria-hidden="true">
                          –
                        </span>
                        {isNightMidnight ? (
                          <div className="time-midnight-wrap">
                            <span
                              className="time-midnight-chip"
                              title="End of day (24:00 midnight)"
                            >
                              24:00
                            </span>
                            {me.isAdmin && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() =>
                                  handleUpdateWindowField(slot, 'end', lastNightCustomEnd || '23:30')
                                }
                              >
                                Custom
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="time-midnight-wrap">
                            <input
                              type="time"
                              className="text-input time-input"
                              aria-label={`${label} end time`}
                              value={win.end}
                              disabled={!me.isAdmin}
                              onChange={(e) => handleUpdateWindowField(slot, 'end', e.target.value)}
                              required
                            />
                            {slot === 'night' && me.isAdmin && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                title="Extend Night window to midnight (24:00)"
                                onClick={() => handleUpdateWindowField('night', 'end', '24:00')}
                              >
                                24:00
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <label className="field time-blocks-tz-field">
                <span className="time-blocks-tz-label">
                  <span>Club Timezone</span>
                  {me.isAdmin && browserTz && browserTz !== clubTimezone && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setClubMsg(null);
                        setClubTimezone(browserTz);
                      }}
                    >
                      Use {browserTz}
                    </button>
                  )}
                </span>
                <select
                  className="select-input"
                  value={clubTimezone}
                  disabled={!me.isAdmin}
                  onChange={(e) => {
                    setClubMsg(null);
                    setClubTimezone(e.target.value);
                  }}
                >
                  <optgroup label="Common Timezones">
                    {timezoneOptions.common.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </optgroup>
                  {timezoneOptions.all.length > 0 && (
                    <optgroup label="All IANA Timezones">
                      {timezoneOptions.all.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>

              {!windowsValidation.ok ? (
                <p className="feedback-msg is-err inline-feedback" role="alert">
                  {windowsValidation.error}
                </p>
              ) : (
                <span className="field-help">
                  Members can only log workouts during today’s active block in{' '}
                  <strong>{clubTimezone}</strong>. Once a block closes, it locks permanently.
                  {hasBlockGaps
                    ? ' Gaps between blocks stay read-only until the next window opens.'
                    : ''}
                </span>
              )}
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
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={!windowsValidation.ok}
                >
                  Save Club Rules
                </button>
              </div>
            )}
          </form>
        </section>

        {me.isAdmin && (
          <AdminBadgeStudio
            state={state}
            todayKey={todayKey}
            onCreateBadge={onCreateBadge}
            onUpdateBadge={onUpdateBadge}
            onGrantBadge={onGrantBadge}
            onUpdatePhysicalStatus={onUpdateBadgePhysicalStatus}
            onInspectBadge={onInspectBadge}
          />
        )}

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
