import { describe, expect, it } from 'vitest';
import { ApiError, fetchBoard, isTransientApiError, saveDayLog, saveSlotLog } from './api';

describe('API transient restart resilience & slot persistence', () => {
  it('identifies transient restart statuses and network errors', () => {
    expect(isTransientApiError(new ApiError('Bad Gateway', 502))).toBe(true);
    expect(isTransientApiError(new ApiError('Service Unavailable', 503))).toBe(true);
    expect(isTransientApiError(new ApiError('Gateway Timeout', 504))).toBe(true);
    expect(isTransientApiError(new TypeError('Failed to fetch'))).toBe(true);

    expect(isTransientApiError(new ApiError('Bad Request', 400))).toBe(false);
    expect(isTransientApiError(new ApiError('Unauthorized', 401))).toBe(false);
    expect(isTransientApiError(new ApiError('Internal Error', 500))).toBe(false);
  });

  it('retries fetchBoard across transient 502/503 and network drops during deploy restarts', async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async (_input, init) => {
      calls += 1;
      expect(init?.credentials).toBe('same-origin');
      expect(init?.cache).toBe('no-store');

      if (calls === 1) {
        return new Response(JSON.stringify({ error: 'Bad Gateway' }), { status: 502 });
      }
      if (calls === 2) {
        throw new TypeError('network reset');
      }
      return new Response(
        JSON.stringify({
          version: 3,
          clubName: 'SPBarOffice',
          updatedAt: '2026-12-01T12:00:00Z',
          serverNow: '2026-12-01T12:00:00Z',
          settings: { schedule: 'weekdays', streakRule: 'full' },
          exercises: [],
          members: [],
          logs: {},
          currentUser: { id: 'u1', username: 'ru', name: 'Ru' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const board = await fetchBoard({ retryDelaysMs: [0, 0, 0], fetchImpl: mockFetch });
    expect(calls).toBe(3);
    expect(board.currentUser?.username).toBe('ru');
  });

  it('does not retry non-transient 4xx lock errors on saveSlotLog or saveDayLog', async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({ error: 'Morning AM closed at 13:00 and can no longer be changed.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    };

    await expect(
      saveSlotLog(
        '2026-12-01',
        'am',
        { pull_ups: true },
        { retryDelaysMs: [0, 0], fetchImpl: mockFetch },
      ),
    ).rejects.toMatchObject({
      status: 400,
      message: 'Morning AM closed at 13:00 and can no longer be changed.',
    });
    expect(calls).toBe(1);

    await expect(
      saveDayLog(
        '2026-11-20',
        { am: {}, pm: {}, night: {} },
        { retryDelaysMs: [0, 0], fetchImpl: mockFetch },
      ),
    ).rejects.toMatchObject({
      status: 400,
      message: 'Morning AM closed at 13:00 and can no longer be changed.',
    });
    expect(calls).toBe(2);
  });

  it('sends slot-scoped PUT /api/logs/:dateKey/:slot and retries transient 503 once', async () => {
    let calls = 0;
    let seenUrl = '';
    let seenBody = '';

    const mockFetch: typeof fetch = async (input, init) => {
      calls += 1;
      seenUrl = String(input);
      seenBody = String(init?.body ?? '');
      if (calls === 1) {
        return new Response('', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          dateKey: '2026-12-01',
          slot: 'pm',
          dayLog: { am: { exercises: {} }, pm: { exercises: {} }, night: { exercises: {} } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const res = await saveSlotLog(
      '2026-12-01',
      'pm',
      { pull_ups: true },
      { retryDelaysMs: [0, 0], fetchImpl: mockFetch },
    );
    expect(calls).toBe(2);
    expect(seenUrl).toBe('/api/logs/2026-12-01/pm');
    expect(JSON.parse(seenBody)).toEqual({ pull_ups: true });
    expect(res.ok).toBe(true);
    expect(res.slot).toBe('pm');
  });
});
