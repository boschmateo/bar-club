import type {
  AppState,
  BadgeCategory,
  BadgeDefinition,
  BadgeIconKind,
  BadgeMaterial,
  BadgeRule,
  BadgeShape,
  BadgeTier,
  ClubSettings,
  DayLog,
  ExerciseIconKind,
  ExerciseUnit,
  PhysicalBadgeStatus,
  ProgressionAction,
  PushStatusResponse,
  ReminderPreferences,
  SessionPeriod,
  UserBadge,
} from '../types';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const TRANSIENT_STATUSES = new Set([502, 503, 504]);
const DEFAULT_RETRY_DELAYS_MS = [350, 750, 1400];

export function isTransientApiError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return TRANSIENT_STATUSES.has(err.status);
  }
  return err instanceof TypeError;
}

export function getClientTimezone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim() ? tz.trim() : null;
  } catch {
    return null;
  }
}

export interface RetryOptions {
  retryDelaysMs?: readonly number[];
  fetchImpl?: typeof fetch;
}

function waitMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const res = await fetchImpl(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status);
  }
  return data;
}

async function requestJsonWithTransientRetry<T>(
  url: string,
  init: RequestInit = {},
  options: RetryOptions = {},
): Promise<T> {
  const delays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  let attempt = 0;
  for (;;) {
    try {
      return await requestJson<T>(url, init, fetchImpl);
    } catch (err) {
      if (!isTransientApiError(err) || attempt >= delays.length) {
        throw err;
      }
      await waitMs(delays[attempt] ?? 0);
      attempt += 1;
    }
  }
}

export function fetchBoard(options?: RetryOptions): Promise<AppState> {
  return requestJsonWithTransientRetry<AppState>('/api/board', {}, options);
}

export function loginAccount(payload: { username: string; password: string }): Promise<AppState> {
  return requestJson<AppState>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function registerAccount(payload: {
  username: string;
  password: string;
  name: string;
  role: string;
  color: string;
  inviteCode?: string;
  baselines: Record<string, number>;
  hiddenExerciseIds?: string[];
}): Promise<AppState> {
  return requestJson<AppState>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutAccount(): Promise<AppState> {
  return requestJson<AppState>('/api/auth/logout', { method: 'POST' });
}

export function updateProfile(payload: {
  name?: string;
  role?: string;
  color?: string;
  baselines?: Record<string, number>;
  hiddenExerciseIds?: string[];
  currentPassword?: string;
  newPassword?: string;
}): Promise<AppState> {
  return requestJson<AppState>('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function updateProgression(payload: {
  action: ProgressionAction;
  exerciseId?: string;
}): Promise<AppState> {
  return requestJson<AppState>('/api/auth/progression', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function saveSlotLog(
  dateKey: string,
  slot: SessionPeriod,
  checks: Record<string, boolean>,
  options?: RetryOptions,
): Promise<{
  ok: boolean;
  dateKey: string;
  slot: SessionPeriod;
  dayLog: DayLog;
  newlyUnlockedBadges?: UserBadge[];
}> {
  return requestJsonWithTransientRetry(
    `/api/logs/${dateKey}/${slot}`,
    {
      method: 'PUT',
      body: JSON.stringify(checks),
    },
    { retryDelaysMs: options?.retryDelaysMs ?? [350, 800], fetchImpl: options?.fetchImpl },
  );
}

export function saveDayLog(
  dateKey: string,
  slots: Record<SessionPeriod, Record<string, boolean>>,
  options?: RetryOptions,
): Promise<{
  ok: boolean;
  dateKey: string;
  dayLog: DayLog;
  newlyUnlockedBadges?: UserBadge[];
}> {
  return requestJsonWithTransientRetry(
    `/api/logs/${dateKey}`,
    {
      method: 'PUT',
      body: JSON.stringify(slots),
    },
    { retryDelaysMs: options?.retryDelaysMs ?? [350, 800], fetchImpl: options?.fetchImpl },
  );
}

export function pinBadge(badgeId: string | null): Promise<AppState> {
  return requestJson<AppState>('/api/badges/pin', {
    method: 'PATCH',
    body: JSON.stringify({ badgeId }),
  });
}

export function createBadge(payload: {
  name: string;
  description: string;
  category?: BadgeCategory;
  tier?: BadgeTier;
  shape?: BadgeShape;
  material?: BadgeMaterial;
  icon?: BadgeIconKind;
  rule: BadgeRule;
  isPhysical?: boolean;
  backfillExisting?: boolean;
}): Promise<AppState & { createdBadge?: BadgeDefinition; newlyAwardedCount?: number }> {
  return requestJson<AppState & { createdBadge?: BadgeDefinition; newlyAwardedCount?: number }>(
    '/api/badges',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function updateBadge(
  badgeId: string,
  patch: {
    name?: string;
    description?: string;
    category?: BadgeCategory;
    tier?: BadgeTier;
    shape?: BadgeShape;
    material?: BadgeMaterial;
    icon?: BadgeIconKind;
    rule?: BadgeRule;
    isPhysical?: boolean;
    active?: boolean;
  },
): Promise<AppState> {
  return requestJson<AppState>(`/api/badges/${encodeURIComponent(badgeId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function grantBadge(
  badgeId: string,
  payload: {
    userId: string;
    dedication?: string;
    physicalStatus?: PhysicalBadgeStatus;
  },
): Promise<AppState & { awarded?: UserBadge }> {
  return requestJson<AppState & { awarded?: UserBadge }>(
    `/api/badges/${encodeURIComponent(badgeId)}/grant`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function updateBadgePhysicalStatus(
  userId: string,
  badgeId: string,
  status: PhysicalBadgeStatus,
  dedication?: string,
): Promise<AppState> {
  return requestJson<AppState>(
    `/api/admin/user-badges/${encodeURIComponent(userId)}/${encodeURIComponent(badgeId)}/physical`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(dedication !== undefined ? { dedication } : {}) }),
    },
  );
}

export function updateClubSettings(
  patch: Partial<ClubSettings> & { clubName?: string },
): Promise<AppState> {
  return requestJson<AppState>('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function createExercise(payload: {
  name: string;
  unit: ExerciseUnit;
  defaultBaseline: number;
  weeklyIncrement: number;
  icon?: ExerciseIconKind;
}): Promise<AppState> {
  return requestJson<AppState>('/api/exercises', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateExercise(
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
): Promise<AppState> {
  return requestJson<AppState>(`/api/exercises/${encodeURIComponent(exerciseId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function adminResetPassword(userId: string, newPassword: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(userId)}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ newPassword }),
  });
}

export function adminDeleteUser(userId: string): Promise<AppState> {
  return requestJson<AppState>(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function exportBoardData(): Promise<unknown> {
  return requestJson('/api/admin/export');
}

export function fetchPushStatus(): Promise<PushStatusResponse> {
  return requestJson<PushStatusResponse>('/api/push/status');
}

export function subscribePush(payload: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceLabel: string;
  timezone: string;
}): Promise<{
  ok: boolean;
  preferences: ReminderPreferences;
  subscriptions: PushStatusResponse['subscriptions'];
}> {
  return requestJson('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function unsubscribePush(endpoint: string): Promise<{
  ok: boolean;
  preferences: ReminderPreferences;
  subscriptions: PushStatusResponse['subscriptions'];
}> {
  return requestJson('/api/push/unsubscribe', {
    method: 'POST',
    body: JSON.stringify({ endpoint }),
  });
}

export function updateReminderPreferences(
  patch: Partial<ReminderPreferences>,
): Promise<{ ok: boolean; preferences: ReminderPreferences }> {
  return requestJson('/api/push/preferences', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function sendTestPush(): Promise<{ ok: boolean; sent: number; failed: number; removed: number }> {
  return requestJson('/api/push/test', { method: 'POST' });
}
