import { describe, expect, it } from 'vitest';
import { ApiError, fetchBoard, isTransientApiError, saveDayLog } from './api';

describe('API transient restart resilience (IDEA-002)', () => {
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

  it('does not retry non-transient 4xx errors', async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({ error: 'You can only edit logs for today and yesterday.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    };

    await expect(
      saveDayLog(
        '2026-11-20',
        { am: {}, pm: {}, night: {} },
        { retryDelaysMs: [0, 0], fetchImpl: mockFetch },
      ),
    ).rejects.toMatchObject({
      status: 400,
      message: 'You can only edit logs for today and yesterday.',
    });
    expect(calls).toBe(1);
  });

  it('sends X-Timezone header on saveDayLog and retries transient 503 once', async () => {
    let calls = 0;
    let seenTimezoneHeader: string | undefined;

    const mockFetch: typeof fetch = async (_input, init) => {
      calls += 1;
      const headers = init?.headers as Record<string, string> | undefined;
      seenTimezoneHeader = headers?.['X-Timezone'];
      if (calls === 1) {
        return new Response('', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          dateKey: '2026-12-01',
          dayLog: { am: { exercises: {} }, pm: { exercises: {} }, night: { exercises: {} } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const res = await saveDayLog(
      '2026-12-01',
      { am: { pull_ups: true }, pm: {}, night: {} },
      { retryDelaysMs: [0, 0], fetchImpl: mockFetch },
    );
    expect(calls).toBe(2);
    expect(res.ok).toBe(true);
    expect(seenTimezoneHeader).toBeTruthy();
  });
});
