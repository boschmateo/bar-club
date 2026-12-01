import type {
  AppState,
  ClubSettings,
  DayLog,
  ExerciseIconKind,
  ExerciseUnit,
  SessionPeriod,
} from '../types';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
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

export function fetchBoard(): Promise<AppState> {
  return requestJson<AppState>('/api/board');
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
  currentPassword?: string;
  newPassword?: string;
}): Promise<AppState> {
  return requestJson<AppState>('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function saveDayLog(
  dateKey: string,
  slots: Record<SessionPeriod, Record<string, boolean>>,
): Promise<{ ok: boolean; dateKey: string; dayLog: DayLog }> {
  return requestJson(`/api/logs/${dateKey}`, {
    method: 'PUT',
    body: JSON.stringify(slots),
  });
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
