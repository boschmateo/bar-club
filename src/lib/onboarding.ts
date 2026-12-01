import type { DayLog, ExerciseDefinition, SessionPeriod } from '../types';
import { SESSION_PERIODS } from '../types';
import { addDays, formatShortDate, getStartOfWeekKey } from './dates';
import { getActiveExercises } from './stats';

export const MIN_BASELINE = 1;
export const MAX_BASELINE = 600;

export type DifficultyPresetId = 'starter' | 'standard' | 'strong';

export interface DifficultyPreset {
  id: DifficultyPresetId;
  label: string;
  summary: string;
  multiplier: number;
}

export const DIFFICULTY_PRESETS: readonly DifficultyPreset[] = [
  {
    id: 'starter',
    label: 'Starter',
    summary: 'Ease in & lock the streak',
    multiplier: 0.5,
  },
  {
    id: 'standard',
    label: 'Club Standard',
    summary: 'Office default pace',
    multiplier: 1,
  },
  {
    id: 'strong',
    label: 'Strong',
    summary: 'Higher starting bar',
    multiplier: 1.5,
  },
];

export interface ProgressionWeekColumn {
  weekNumber: number;
  mondayKey: string;
  label: string;
  shortDate: string;
}

export interface ProgressionPreviewRow {
  exercise: ExerciseDefinition;
  baseline: number;
  weekTargets: number[];
  dailyWeekOneTotal: number;
}

export interface ProgressionPreview {
  weeks: ProgressionWeekColumn[];
  rows: ProgressionPreviewRow[];
}

export interface StepOneInput {
  username: string;
  password: string;
  name: string;
  inviteCode: string;
  requiresInviteCode: boolean;
  isFirstSetup: boolean;
  existingUsernames?: string[];
}

export interface StepOneErrors {
  username?: string;
  password?: string;
  name?: string;
  inviteCode?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const GUEST_DISMISSED_KEY = 'spbaroffice:guest-browsing:v1';
const WELCOME_BANNER_PREFIX = 'spbaroffice:welcome-banner:v1:';
const LEVELUP_SEEN_PREFIX = 'spbaroffice:levelup-seen:v1:';

export function clampBaseline(value: number): number {
  if (!Number.isFinite(value)) return MIN_BASELINE;
  return Math.max(MIN_BASELINE, Math.min(MAX_BASELINE, Math.round(value)));
}

export function normalizeUsernameClient(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateStepOne(input: StepOneInput): StepOneErrors {
  const errors: StepOneErrors = {};
  const normalized = normalizeUsernameClient(input.username);

  if (normalized.length < 2 || normalized.length > 24) {
    errors.username = 'Username must be between 2 and 24 characters.';
  } else if (!/^[a-z0-9][a-z0-9._-]*$/.test(normalized)) {
    errors.username = 'Use letters, numbers, dots, underscores, or hyphens (start with a letter or number).';
  } else if (
    input.existingUsernames?.some((u) => normalizeUsernameClient(u) === normalized)
  ) {
    errors.username = `@${normalized} is already taken. Pick another or switch to Sign In.`;
  }

  if (input.password.length < 6) {
    errors.password = 'Password must be at least 6 characters.';
  } else if (input.password.length > 128) {
    errors.password = 'Password must be 128 characters or fewer.';
  }

  if (input.name.trim().length > 32) {
    errors.name = 'Display name must be 32 characters or fewer.';
  }

  if (input.requiresInviteCode && !input.isFirstSetup && !input.inviteCode.trim()) {
    errors.inviteCode = 'Enter the office join code from your club admin.';
  }

  return errors;
}

export function hasStepOneErrors(errors: StepOneErrors): boolean {
  return Boolean(errors.username || errors.password || errors.name || errors.inviteCode);
}

export function computePresetBaseline(
  exercise: ExerciseDefinition,
  presetId: DifficultyPresetId,
): number {
  const standard = clampBaseline(exercise.defaultBaseline);
  if (presetId === 'standard') return standard;

  const isFiveSecondStep = exercise.unit === 'seconds' && standard >= 15;

  if (presetId === 'starter') {
    if (isFiveSecondStep) {
      const scaled = Math.round((standard * 0.5) / 5) * 5;
      return clampBaseline(Math.min(standard - 5, Math.max(5, scaled)));
    }
    if (standard <= MIN_BASELINE) return MIN_BASELINE;
    const scaled = Math.round(standard * 0.5);
    return clampBaseline(Math.min(standard - 1, Math.max(MIN_BASELINE, scaled)));
  }

  // strong
  if (standard >= MAX_BASELINE) return MAX_BASELINE;
  if (isFiveSecondStep) {
    const scaled = Math.round((standard * 1.5) / 5) * 5;
    return clampBaseline(Math.max(standard + 5, scaled));
  }
  const scaled = Math.round(standard * 1.5);
  return clampBaseline(Math.max(standard + 1, scaled));
}

export function computePresetBaselines(
  exercises: ExerciseDefinition[],
  presetId: DifficultyPresetId,
): Record<string, number> {
  const active = getActiveExercises(exercises);
  const result: Record<string, number> = {};
  for (const ex of active) {
    result[ex.id] = computePresetBaseline(ex, presetId);
  }
  return result;
}

export function detectMatchingPreset(
  exercises: ExerciseDefinition[],
  baselines: Record<string, number>,
): DifficultyPresetId | null {
  const active = getActiveExercises(exercises);
  if (active.length === 0) return null;

  for (const preset of DIFFICULTY_PRESETS) {
    const matchesAll = active.every((ex) => {
      const current = clampBaseline(baselines[ex.id] ?? ex.defaultBaseline);
      return current === computePresetBaseline(ex, preset.id);
    });
    if (matchesAll) return preset.id;
  }
  return null;
}

export function getBaselineStepDelta(exercise: ExerciseDefinition): number {
  return exercise.unit === 'seconds' && exercise.defaultBaseline >= 15 ? 5 : 1;
}

export function buildFourWeekProgression(
  exercises: ExerciseDefinition[],
  baselines: Record<string, number>,
  todayKey: string,
  weekCount = 4,
): ProgressionPreview {
  const count = Math.max(1, Math.floor(weekCount));
  const startMonday = getStartOfWeekKey(todayKey);

  const weeks: ProgressionWeekColumn[] = [];
  for (let i = 0; i < count; i++) {
    const mondayKey = addDays(startMonday, i * 7);
    weeks.push({
      weekNumber: i + 1,
      mondayKey,
      label: `Wk ${i + 1}`,
      shortDate: i === 0 ? 'Now' : formatShortDate(mondayKey),
    });
  }

  const active = getActiveExercises(exercises);
  const rows: ProgressionPreviewRow[] = active.map((exercise) => {
    const baseline = clampBaseline(baselines[exercise.id] ?? exercise.defaultBaseline);
    const inc = Math.max(0, Math.round(exercise.weeklyIncrement));
    const weekTargets = Array.from({ length: count }, (_, idx) =>
      Math.max(1, baseline + idx * inc),
    );
    return {
      exercise,
      baseline,
      weekTargets,
      dailyWeekOneTotal: baseline * 3,
    };
  });

  return { weeks, rows };
}

export function hasUserLoggedAnyExercise(
  memberLogs: Record<string, DayLog> | undefined,
): boolean {
  if (!memberLogs) return false;
  for (const day of Object.values(memberLogs)) {
    if (!day) continue;
    for (const slot of SESSION_PERIODS) {
      const entries = day[slot]?.exercises;
      if (!entries) continue;
      for (const entry of Object.values(entries)) {
        if (entry?.completed) return true;
      }
    }
  }
  return false;
}

export function getPreferredPeriodForHour(hour: number): SessionPeriod {
  if (hour < 12) return 'am';
  if (hour < 18) return 'pm';
  return 'night';
}

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function hasGuestDismissedOnboarding(storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(GUEST_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markGuestDismissedOnboarding(storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(GUEST_DISMISSED_KEY, '1');
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function markWelcomeBannerPending(userId: string, storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store || !userId) return;
  try {
    store.setItem(`${WELCOME_BANNER_PREFIX}${userId}`, 'pending');
  } catch {
    // Ignore storage errors
  }
}

export function isWelcomeBannerPending(userId: string, storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store || !userId) return false;
  try {
    return store.getItem(`${WELCOME_BANNER_PREFIX}${userId}`) === 'pending';
  } catch {
    return false;
  }
}

export function dismissWelcomeBanner(userId: string, storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store || !userId) return;
  try {
    store.setItem(`${WELCOME_BANNER_PREFIX}${userId}`, 'dismissed');
  } catch {
    // Ignore storage errors
  }
}

export function hasSeenLevelUpCelebration(
  userId: string,
  weekMondayKey: string,
  storage?: StorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store || !userId || !weekMondayKey) return false;
  try {
    return store.getItem(`${LEVELUP_SEEN_PREFIX}${userId}:${weekMondayKey}`) === '1';
  } catch {
    return false;
  }
}

export function markLevelUpCelebrationSeen(
  userId: string,
  weekMondayKey: string,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store || !userId || !weekMondayKey) return;
  try {
    store.setItem(`${LEVELUP_SEEN_PREFIX}${userId}:${weekMondayKey}`, '1');
  } catch {
    // Ignore storage errors
  }
}
