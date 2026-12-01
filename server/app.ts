import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {
  RateLimiter,
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeUsername,
  parseCookies,
  validatePassword,
  validateUsername,
  verifyPassword,
} from './auth.ts';
import type {
  BarClubDb,
  ExerciseIconKind,
  ExerciseUnit,
  ProgressionAction,
  PublicUser,
  SessionLog,
  SessionPeriod,
  SessionWindows,
  StreakRule,
  StreakSchedule,
} from './db.ts';
import {
  SESSION_PERIODS,
  evaluateSessionWindows,
  formatNoActiveWindowError,
  formatSlotLockError,
  isExerciseIconKind,
  isValidDateKey,
  isValidTimezone,
  validateSessionWindows,
} from './db.ts';
import type {
  BadgeCategory,
  BadgeIconKind,
  BadgeMaterial,
  BadgeRule,
  BadgeShape,
  BadgeTier,
  PhysicalBadgeStatus,
} from './badges.ts';
import {
  isBadgeCategory,
  isBadgeIconKind,
  isBadgeMaterial,
  isBadgeShape,
  isBadgeTier,
  isPhysicalBadgeStatus,
  validateBadgeRule,
} from './badges.ts';
import type { PushService } from './push.ts';

const ALLOWED_COLORS = new Set([
  '#1D5CE0',
  '#D94B1F',
  '#147D55',
  '#7C3AED',
  '#B45309',
  '#0E7490',
  '#BE123C',
  '#374151',
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const MAX_BODY_BYTES = 64 * 1024;

export interface AppServerOptions {
  staticDir?: string;
  cookieSecure?: boolean;
  pushService?: PushService;
  now?: () => Date;
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, private',
    Pragma: 'no-cache',
    Vary: 'Cookie',
    ...extraHeaders,
  });
  res.end(payload);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('BODY_TOO_LARGE');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('INVALID_JSON');
  }
  return parsed as Record<string, unknown>;
}

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function isSecureRequest(req: http.IncomingMessage, forcedSecure: boolean): boolean {
  if (forcedSecure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return false;
}

function parseFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseHiddenExerciseIdsBody(raw: unknown): string[] | null | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
    }
  }
  return Array.from(new Set(out));
}

function parseBaselinesRecord(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 1) {
      out[k] = n;
    }
  }
  return out;
}

function parseSlotChecks(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  // Accept { exercises: { id: { completed: true } | true } }, { checks: { id: true } }, or { id: true }
  const source =
    obj.exercises && typeof obj.exercises === 'object' && !Array.isArray(obj.exercises)
      ? (obj.exercises as Record<string, unknown>)
      : obj.checks && typeof obj.checks === 'object' && !Array.isArray(obj.checks)
        ? (obj.checks as Record<string, unknown>)
        : obj;

  const checks: Record<string, boolean> = {};
  for (const [exId, value] of Object.entries(source)) {
    if (typeof value === 'boolean') {
      checks[exId] = value;
    } else if (value && typeof value === 'object' && 'completed' in value) {
      checks[exId] = Boolean((value as { completed?: unknown }).completed);
    }
  }
  return checks;
}

function areSlotChecksEqual(
  existing: SessionLog,
  requestedChecks: Record<string, boolean>,
): boolean {
  const existingIds = new Set<string>();
  for (const [exId, entry] of Object.entries(existing.exercises)) {
    if (entry?.completed) existingIds.add(exId);
  }
  const requestedIds = new Set<string>();
  for (const [exId, checked] of Object.entries(requestedChecks)) {
    if (checked) requestedIds.add(exId);
  }
  if (existingIds.size !== requestedIds.size) return false;
  for (const id of existingIds) {
    if (!requestedIds.has(id)) return false;
  }
  return true;
}

function parseSessionWindowsPatch(
  raw: unknown,
  current: SessionWindows,
): { ok: true; windows: SessionWindows } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'sessionWindows must be an object with am, pm, and night ranges.' };
  }
  const obj = raw as Record<string, unknown>;
  const candidate = {
    am: { ...current.am },
    pm: { ...current.pm },
    night: { ...current.night },
  } as SessionWindows;

  for (const slot of SESSION_PERIODS) {
    if (obj[slot] === undefined) continue;
    const slotRaw = obj[slot];
    if (!slotRaw || typeof slotRaw !== 'object' || Array.isArray(slotRaw)) {
      return { ok: false, error: `Invalid ${slot.toUpperCase()} time window.` };
    }
    const slotObj = slotRaw as Record<string, unknown>;
    if (typeof slotObj.start !== 'string' || typeof slotObj.end !== 'string') {
      return {
        ok: false,
        error: `${slot.toUpperCase()} window must include start and end times.`,
      };
    }
    candidate[slot] = { start: slotObj.start, end: slotObj.end };
  }

  return validateSessionWindows(candidate);
}

function buildBoardPayload(db: BarClubDb, currentUser: PublicUser | null, now: Date) {
  db.syncWeeklyProgression(now);
  const settings = db.getSettings(Boolean(currentUser?.isAdmin));
  const exercises = db.listExercises(true);
  const members = db.listPublicUsers(now);
  const logs = db.getAllLogs();
  const syncedCurrentUser = currentUser
    ? (members.find((m) => m.id === currentUser.id) ?? currentUser)
    : null;
  if (syncedCurrentUser) {
    db.evaluateAndAwardUserBadges(syncedCurrentUser.id, now);
  }
  const badges = db.listBadgeDefinitions(true);
  const userBadges = db.listAllUserBadges();
  return {
    version: 3,
    clubName: settings.clubName,
    updatedAt: settings.updatedAt,
    serverNow: now.toISOString(),
    settings: {
      schedule: settings.schedule,
      streakRule: settings.streakRule,
      requiredExercisesPerSession: settings.requiredExercisesPerSession,
      weeklyProgressionMinDays: settings.weeklyProgressionMinDays,
      clubTimezone: settings.clubTimezone,
      sessionWindows: settings.sessionWindows,
      hasInviteCode: settings.hasInviteCode,
      ...(syncedCurrentUser?.isAdmin ? { inviteCode: settings.inviteCode ?? '' } : {}),
    },
    exercises,
    members,
    logs,
    badges,
    userBadges,
    currentUser: syncedCurrentUser,
  };
}

export function createAppServer(db: BarClubDb, options: AppServerOptions = {}): http.Server {
  const authLimiter = new RateLimiter(25, 15 * 60 * 1000);
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : null;
  const forcedSecure = options.cookieSecure ?? process.env.COOKIE_SECURE === 'true';
  const pushService = options.pushService ?? null;
  const getNow = options.now ?? (() => new Date());

  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;
    const requestNow = getNow();

    if (pathname.startsWith('/api/')) {
      db.syncWeeklyProgression(requestNow);
    }

    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    const tokenHash = rawToken ? hashSessionToken(rawToken) : null;
    const session = tokenHash ? db.getSession(tokenHash, requestNow) : null;
    const currentUser = session?.user ?? null;
    const secureCookie = isSecureRequest(req, forcedSecure);

    const sendApiJson = (
      status: number,
      body: unknown,
      extraHeaders: Record<string, string> = {},
    ): void => {
      const headers: Record<string, string> = { ...extraHeaders };
      if (
        !('Set-Cookie' in headers) &&
        session &&
        rawToken &&
        (session.refreshed || (pathname === '/api/board' && method === 'GET'))
      ) {
        headers['Set-Cookie'] = buildSessionCookie(
          rawToken,
          secureCookie,
          session.expiresAt,
          requestNow.getTime(),
        );
      }
      sendJson(res, status, body, headers);
    };

    try {
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          storage: 'sqlite',
          users: db.countUsers(),
          exercises: db.listExercises(false).length,
        });
        return;
      }

      if (pathname === '/api/board' && method === 'GET') {
        sendApiJson(200, buildBoardPayload(db, currentUser, requestNow));
        return;
      }

      if (pathname === '/api/auth/register' && method === 'POST') {
        const rate = authLimiter.check(`reg:${getClientIp(req)}`);
        if (!rate.allowed) {
          sendJson(res, 429, { error: `Too many attempts. Try again in ${rate.retryAfterSec}s.` });
          return;
        }

        const body = await readJsonBody(req);
        const username = normalizeUsername(String(body.username ?? ''));
        const password = String(body.password ?? '');
        const displayName = String(body.name ?? body.username ?? '').trim();
        const role = String(body.role ?? 'Office').trim() || 'Office';
        const requestedColor = String(body.color ?? '#1D5CE0');
        const color = ALLOWED_COLORS.has(requestedColor) ? requestedColor : '#1D5CE0';
        const suppliedInviteCode = String(body.inviteCode ?? '').trim();
        const baselines = parseBaselinesRecord(body.baselines);
        const hiddenExerciseIds = parseHiddenExerciseIdsBody(body.hiddenExerciseIds);
        if (hiddenExerciseIds === null) {
          sendJson(res, 400, { error: 'hiddenExerciseIds must be an array of exercise IDs.' });
          return;
        }

        const userErr = validateUsername(username);
        if (userErr) {
          sendJson(res, 400, { error: userErr });
          return;
        }
        const passErr = validatePassword(password);
        if (passErr) {
          sendJson(res, 400, { error: passErr });
          return;
        }
        if (!displayName || displayName.length > 32) {
          sendJson(res, 400, { error: 'Display name must be 1 to 32 characters.' });
          return;
        }

        const isFirstUser = db.countUsers() === 0;
        const requiredInvite = db.getInviteCode();
        if (!isFirstUser && requiredInvite && suppliedInviteCode !== requiredInvite) {
          sendJson(res, 403, { error: 'Invalid office join code.' });
          return;
        }

        if (db.getUserByUsername(username)) {
          sendJson(res, 409, { error: 'That username is already taken.' });
          return;
        }

        let created: PublicUser;
        try {
          created = db.createUser(
            {
              username,
              displayName,
              role,
              color,
              passwordHash: hashPassword(password),
              baselines,
              hiddenExerciseIds,
            },
            requestNow,
          );
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('MIN_VISIBLE_EXERCISES:')) {
            const minCount = Number(err.message.split(':')[1]) || 3;
            sendJson(res, 400, {
              error: `Keep at least ${minCount} active ${minCount === 1 ? 'workout' : 'workouts'} visible.`,
            });
            return;
          }
          throw err;
        }

        const newSession = generateSessionToken();
        const expiresAt = db.createSession(created.id, newSession.tokenHash, requestNow);

        sendApiJson(201, buildBoardPayload(db, created, requestNow), {
          'Set-Cookie': buildSessionCookie(
            newSession.token,
            secureCookie,
            expiresAt,
            requestNow.getTime(),
          ),
        });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const rate = authLimiter.check(`login:${getClientIp(req)}`);
        if (!rate.allowed) {
          sendJson(res, 429, { error: `Too many login attempts. Try again in ${rate.retryAfterSec}s.` });
          return;
        }

        const body = await readJsonBody(req);
        const username = normalizeUsername(String(body.username ?? ''));
        const password = String(body.password ?? '');

        const user = db.getUserByUsername(username, requestNow);
        if (!user || !verifyPassword(password, user.passwordHash)) {
          sendJson(res, 401, { error: 'Invalid username or password.' });
          return;
        }

        db.pruneExpiredSessions(requestNow);
        const newSession = generateSessionToken();
        const expiresAt = db.createSession(user.id, newSession.tokenHash, requestNow);

        const publicUser: PublicUser = {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          color: user.color,
          isAdmin: user.isAdmin,
          joinedAt: user.joinedAt,
          targets: user.targets,
          hiddenExerciseIds: user.hiddenExerciseIds,
        };

        sendApiJson(200, buildBoardPayload(db, publicUser, requestNow), {
          'Set-Cookie': buildSessionCookie(
            newSession.token,
            secureCookie,
            expiresAt,
            requestNow.getTime(),
          ),
        });
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        if (tokenHash) {
          db.deleteSession(tokenHash);
        }
        sendJson(res, 200, buildBoardPayload(db, null, requestNow), {
          'Set-Cookie': buildClearSessionCookie(secureCookie),
        });
        return;
      }

      if (pathname === '/api/auth/profile' && method === 'PATCH') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        const body = await readJsonBody(req);
        const displayName =
          typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined;
        const role = typeof body.role === 'string' ? body.role.trim() : undefined;
        const color =
          typeof body.color === 'string' && ALLOWED_COLORS.has(body.color) ? body.color : undefined;
        const baselines = parseBaselinesRecord(body.baselines);
        const hiddenExerciseIds = parseHiddenExerciseIdsBody(body.hiddenExerciseIds);
        if (hiddenExerciseIds === null) {
          sendJson(res, 400, { error: 'hiddenExerciseIds must be an array of exercise IDs.' });
          return;
        }

        let nextPasswordHash: string | undefined;
        if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
          const currentPassword = String(body.currentPassword ?? '');
          const internal = db.getUserById(currentUser.id);
          if (!internal || !verifyPassword(currentPassword, internal.passwordHash)) {
            sendApiJson(400, { error: 'Current password is incorrect.' });
            return;
          }
          const passErr = validatePassword(body.newPassword);
          if (passErr) {
            sendApiJson(400, { error: passErr });
            return;
          }
          nextPasswordHash = hashPassword(body.newPassword);
        }

        try {
          const updated = db.updateUserProfile(
            currentUser.id,
            {
              displayName,
              role,
              color,
              passwordHash: nextPasswordHash,
              baselines,
              hiddenExerciseIds,
            },
            requestNow,
          );
          sendApiJson(200, buildBoardPayload(db, updated, requestNow));
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('MIN_VISIBLE_EXERCISES:')) {
            const minCount = Number(err.message.split(':')[1]) || 3;
            sendApiJson(400, {
              error: `Keep at least ${minCount} active ${minCount === 1 ? 'workout' : 'workouts'} visible.`,
            });
            return;
          }
          throw err;
        }
        return;
      }

      if (pathname === '/api/auth/progression' && method === 'PATCH') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        const body = await readJsonBody(req);
        const action = body.action;
        if (
          action !== 'hold_last' &&
          action !== 'hold_current' &&
          action !== 'step_back' &&
          action !== 'resume'
        ) {
          sendApiJson(400, {
            error: 'action must be one of "hold_last", "hold_current", "step_back", or "resume".',
          });
          return;
        }
        let exerciseId: string | undefined;
        if (body.exerciseId !== undefined && body.exerciseId !== null && body.exerciseId !== '') {
          if (typeof body.exerciseId !== 'string') {
            sendApiJson(400, { error: 'exerciseId must be a string.' });
            return;
          }
          exerciseId = body.exerciseId.trim();
        }
        try {
          const updated = db.updateUserProgression(
            currentUser.id,
            { action: action as ProgressionAction, exerciseId },
            requestNow,
          );
          sendApiJson(200, buildBoardPayload(db, updated, requestNow));
        } catch (err) {
          if (err instanceof Error && err.message === 'EXERCISE_NOT_FOUND') {
            sendApiJson(404, { error: 'Exercise not found.' });
            return;
          }
          throw err;
        }
        return;
      }

      const slotLogMatch = pathname.match(/^\/api\/logs\/(\d{4}-\d{2}-\d{2})\/(am|pm|night)$/);
      if (slotLogMatch && method === 'PUT') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Sign in to log your sessions.' });
          return;
        }
        const dateKey = slotLogMatch[1];
        const slot = slotLogMatch[2] as SessionPeriod;
        if (!isValidDateKey(dateKey)) {
          sendApiJson(400, { error: 'Invalid date key.' });
          return;
        }

        const settings = db.getSettings(false);
        const evaluated = evaluateSessionWindows(
          requestNow,
          settings.sessionWindows,
          settings.clubTimezone,
        );

        if (dateKey > evaluated.todayKey) {
          sendApiJson(400, { error: 'Cannot log future dates.' });
          return;
        }
        if (dateKey < evaluated.todayKey) {
          sendApiJson(400, {
            error: "You can only log workouts during today's active time block.",
          });
          return;
        }

        if (evaluated.slots[slot].status !== 'open') {
          sendApiJson(400, { error: formatSlotLockError(slot, evaluated) });
          return;
        }

        const body = await readJsonBody(req);
        const checks = parseSlotChecks(body);
        const saved = db.replaceUserSlotLog(currentUser, dateKey, slot, checks, requestNow);
        const newlyUnlockedBadges = db.evaluateAndAwardUserBadges(currentUser.id, requestNow);
        sendApiJson(200, { ok: true, dateKey, slot, dayLog: saved, newlyUnlockedBadges });
        return;
      }

      const logMatch = pathname.match(/^\/api\/logs\/(\d{4}-\d{2}-\d{2})$/);
      if (logMatch && method === 'PUT') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Sign in to log your sessions.' });
          return;
        }
        const dateKey = logMatch[1];
        if (!isValidDateKey(dateKey)) {
          sendApiJson(400, { error: 'Invalid date key.' });
          return;
        }

        const settings = db.getSettings(false);
        const evaluated = evaluateSessionWindows(
          requestNow,
          settings.sessionWindows,
          settings.clubTimezone,
        );

        if (dateKey > evaluated.todayKey) {
          sendApiJson(400, { error: 'Cannot log future dates.' });
          return;
        }
        if (dateKey < evaluated.todayKey) {
          sendApiJson(400, {
            error: "You can only log workouts during today's active time block.",
          });
          return;
        }

        const body = await readJsonBody(req);
        const existing = db.getUserDayLog(currentUser.id, dateKey);

        // Reject any attempt to modify closed or upcoming blocks so saved closed slots are never altered
        for (const slot of SESSION_PERIODS) {
          if (body[slot] === undefined) continue;
          if (evaluated.slots[slot].status === 'open') continue;
          const requestedChecks = parseSlotChecks(body[slot]);
          if (!areSlotChecksEqual(existing[slot], requestedChecks)) {
            sendApiJson(400, { error: formatSlotLockError(slot, evaluated) });
            return;
          }
        }

        if (!evaluated.activeSlot) {
          sendApiJson(400, { error: formatNoActiveWindowError(evaluated) });
          return;
        }

        const activeSlot = evaluated.activeSlot;
        const saved =
          body[activeSlot] !== undefined
            ? db.replaceUserSlotLog(
                currentUser,
                dateKey,
                activeSlot,
                parseSlotChecks(body[activeSlot]),
                requestNow,
              )
            : existing;
        const newlyUnlockedBadges = db.evaluateAndAwardUserBadges(currentUser.id, requestNow);
        sendApiJson(200, { ok: true, dateKey, dayLog: saved, newlyUnlockedBadges });
        return;
      }

      if (pathname === '/api/exercises' && method === 'POST') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Only the club admin can add exercises.' });
          return;
        }
        const body = await readJsonBody(req);
        const name = String(body.name ?? '').trim();
        if (!name || name.length > 32) {
          sendApiJson(400, { error: 'Exercise name must be 1 to 32 characters.' });
          return;
        }
        const unit: ExerciseUnit = body.unit === 'seconds' ? 'seconds' : 'reps';
        const defaultBaseline = Number(body.defaultBaseline ?? (unit === 'seconds' ? 30 : 10));
        const weeklyIncrement = Number(body.weeklyIncrement ?? (unit === 'seconds' ? 5 : 1));
        if (body.icon !== undefined && body.icon !== '' && !isExerciseIconKind(body.icon)) {
          sendJson(res, 400, { error: 'Invalid exercise icon.' });
          return;
        }
        const icon: ExerciseIconKind | undefined = isExerciseIconKind(body.icon)
          ? body.icon
          : undefined;

        db.createExercise({ name, unit, defaultBaseline, weeklyIncrement, icon }, requestNow);
        const freshUser = db.getSessionUser(tokenHash!, requestNow);
        sendApiJson(201, buildBoardPayload(db, freshUser, requestNow));
        return;
      }

      const exerciseMatch = pathname.match(/^\/api\/exercises\/([^/]+)$/);
      if (exerciseMatch && method === 'PATCH') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Only the club admin can update exercises.' });
          return;
        }
        const exId = decodeURIComponent(exerciseMatch[1]);
        const body = await readJsonBody(req);
        if (body.name !== undefined) {
          const cleanName = typeof body.name === 'string' ? body.name.trim() : '';
          if (!cleanName || cleanName.length > 32) {
            sendJson(res, 400, { error: 'Exercise name must be 1 to 32 characters.' });
            return;
          }
        }
        if (body.icon !== undefined && !isExerciseIconKind(body.icon)) {
          sendJson(res, 400, { error: 'Invalid exercise icon.' });
          return;
        }
        try {
          const parsedDefaultBaseline =
            body.defaultBaseline !== undefined ? parseFiniteNumber(body.defaultBaseline) : null;
          const parsedWeeklyIncrement =
            body.weeklyIncrement !== undefined ? parseFiniteNumber(body.weeklyIncrement) : null;
          const parsedSortOrder =
            body.sortOrder !== undefined ? parseFiniteNumber(body.sortOrder) : null;
          const updated = db.updateExercise(
            exId,
            {
              name: typeof body.name === 'string' ? body.name : undefined,
              unit:
                body.unit === 'reps' || body.unit === 'seconds'
                  ? (body.unit as ExerciseUnit)
                  : undefined,
              defaultBaseline: parsedDefaultBaseline ?? undefined,
              weeklyIncrement: parsedWeeklyIncrement ?? undefined,
              icon: isExerciseIconKind(body.icon) ? body.icon : undefined,
              sortOrder: parsedSortOrder ?? undefined,
              active: typeof body.active === 'boolean' ? body.active : undefined,
            },
            requestNow,
          );
          if (!updated) {
            sendApiJson(404, { error: 'Exercise not found.' });
            return;
          }
          const freshUser = db.getSessionUser(tokenHash!, requestNow);
          sendApiJson(200, buildBoardPayload(db, freshUser, requestNow));
        } catch (err) {
          if (err instanceof Error && err.message === 'LAST_ACTIVE_EXERCISE') {
            sendApiJson(400, { error: 'Keep at least one active exercise in the routine.' });
            return;
          }
          throw err;
        }
        return;
      }

      if (pathname === '/api/settings' && method === 'PATCH') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        if (!currentUser.isAdmin) {
          sendApiJson(403, { error: 'Only the club admin can change club rules.' });
          return;
        }
        const body = await readJsonBody(req);
        let requiredExercisesPerSession: number | undefined;
        if (body.requiredExercisesPerSession !== undefined) {
          const parsed = parseFiniteNumber(body.requiredExercisesPerSession);
          if (parsed === null) {
            sendApiJson(400, { error: 'Invalid minimum workouts per session.' });
            return;
          }
          requiredExercisesPerSession = parsed;
        }

        let weeklyProgressionMinDays: number | undefined;
        if (body.weeklyProgressionMinDays !== undefined) {
          const parsed = parseFiniteNumber(body.weeklyProgressionMinDays);
          if (parsed === null) {
            sendApiJson(400, { error: 'Invalid weekly level-up requirement.' });
            return;
          }
          weeklyProgressionMinDays = parsed;
        }

        let clubTimezone: string | undefined;
        if (body.clubTimezone !== undefined) {
          if (typeof body.clubTimezone !== 'string' || !isValidTimezone(body.clubTimezone)) {
            sendApiJson(400, { error: 'Invalid club timezone.' });
            return;
          }
          clubTimezone = body.clubTimezone.trim();
        }

        let sessionWindows: SessionWindows | undefined;
        if (body.sessionWindows !== undefined) {
          const currentSettings = db.getSettings(false);
          const parsedWindows = parseSessionWindowsPatch(
            body.sessionWindows,
            currentSettings.sessionWindows,
          );
          if (!parsedWindows.ok) {
            sendApiJson(400, { error: parsedWindows.error });
            return;
          }
          sessionWindows = parsedWindows.windows;
        }

        db.updateSettings(
          {
            clubName: typeof body.clubName === 'string' ? body.clubName : undefined,
            schedule:
              body.schedule === 'weekdays' || body.schedule === 'everyday'
                ? (body.schedule as StreakSchedule)
                : undefined,
            streakRule:
              body.streakRule === 'full' || body.streakRule === 'two' || body.streakRule === 'any'
                ? (body.streakRule as StreakRule)
                : undefined,
            requiredExercisesPerSession,
            weeklyProgressionMinDays,
            clubTimezone,
            sessionWindows,
            inviteCode: typeof body.inviteCode === 'string' ? body.inviteCode : undefined,
          },
          requestNow,
        );
        sendApiJson(200, buildBoardPayload(db, currentUser, requestNow));
        return;
      }

      const resetMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/reset-password$/);
      if (resetMatch && method === 'POST') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Admin access required.' });
          return;
        }
        const targetId = decodeURIComponent(resetMatch[1]);
        const body = await readJsonBody(req);
        const newPassword = String(body.newPassword ?? '');
        const passErr = validatePassword(newPassword);
        if (passErr) {
          sendApiJson(400, { error: passErr });
          return;
        }
        const updated = db.resetUserPassword(targetId, hashPassword(newPassword));
        if (!updated) {
          sendApiJson(404, { error: 'User not found.' });
          return;
        }
        sendApiJson(200, { ok: true });
        return;
      }

      const deleteUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (deleteUserMatch && method === 'DELETE') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Admin access required.' });
          return;
        }
        const targetId = decodeURIComponent(deleteUserMatch[1]);
        if (targetId === currentUser.id) {
          sendApiJson(400, { error: 'Admin cannot delete their own active account.' });
          return;
        }
        const removed = db.deleteUser(targetId);
        if (!removed) {
          sendApiJson(404, { error: 'User not found.' });
          return;
        }
        sendApiJson(200, buildBoardPayload(db, currentUser, requestNow));
        return;
      }

      // --- Collectible 3D Badges & Physical 3D-Print Admin endpoints (IDEA-008) ---
      if (pathname === '/api/badges/pin' && method === 'PATCH') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        const body = await readJsonBody(req);
        const rawBadgeId = body.badgeId;
        const badgeId =
          rawBadgeId === null || rawBadgeId === ''
            ? null
            : typeof rawBadgeId === 'string'
              ? rawBadgeId.trim()
              : null;
        try {
          const updated = db.setPinnedBadge(currentUser.id, badgeId);
          sendApiJson(200, buildBoardPayload(db, updated, requestNow));
        } catch (err) {
          if (err instanceof Error && err.message === 'BADGE_NOT_OWNED') {
            sendApiJson(400, { error: 'You can only pin a badge you have unlocked.' });
            return;
          }
          throw err;
        }
        return;
      }

      if (pathname === '/api/badges' && method === 'POST') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Only the club admin can create badges.' });
          return;
        }
        const body = await readJsonBody(req);
        const name = String(body.name ?? '').trim();
        const description = String(body.description ?? '').trim();
        if (!name || name.length > 36) {
          sendApiJson(400, { error: 'Badge name must be 1 to 36 characters.' });
          return;
        }
        const validatedRule = validateBadgeRule(body.rule ?? { type: 'manual' });
        if (!validatedRule.ok) {
          sendApiJson(400, { error: validatedRule.error });
          return;
        }
        try {
          const { badge, newlyAwardedCount } = db.createBadgeDefinition(
            {
              name,
              description,
              category: isBadgeCategory(body.category)
                ? (body.category as BadgeCategory)
                : undefined,
              tier: isBadgeTier(body.tier) ? (body.tier as BadgeTier) : undefined,
              shape: isBadgeShape(body.shape) ? (body.shape as BadgeShape) : undefined,
              material: isBadgeMaterial(body.material)
                ? (body.material as BadgeMaterial)
                : undefined,
              icon: isBadgeIconKind(body.icon) ? (body.icon as BadgeIconKind) : undefined,
              rule: validatedRule.rule,
              isPhysical: Boolean(body.isPhysical),
              backfillExisting: body.backfillExisting !== false,
            },
            requestNow,
          );
          const freshUser = db.getSessionUser(tokenHash!, requestNow);
          sendApiJson(201, {
            ...buildBoardPayload(db, freshUser, requestNow),
            createdBadge: badge,
            newlyAwardedCount,
          });
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('INVALID_BADGE_RULE:')) {
            sendApiJson(400, { error: err.message.slice('INVALID_BADGE_RULE:'.length) });
            return;
          }
          throw err;
        }
        return;
      }

      const badgeGrantMatch = pathname.match(/^\/api\/badges\/([^/]+)\/grant$/);
      if (badgeGrantMatch && method === 'POST') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Only the club admin can grant special badges.' });
          return;
        }
        const badgeId = decodeURIComponent(badgeGrantMatch[1]);
        const body = await readJsonBody(req);
        const userId = String(body.userId ?? '').trim();
        if (!userId) {
          sendApiJson(400, { error: 'Target member is required.' });
          return;
        }
        const dedication = typeof body.dedication === 'string' ? body.dedication : undefined;
        const physicalStatus = isPhysicalBadgeStatus(body.physicalStatus)
          ? (body.physicalStatus as PhysicalBadgeStatus)
          : undefined;
        try {
          const awarded = db.grantManualBadge(
            {
              badgeId,
              userId,
              grantedBy: currentUser.id,
              dedication,
              physicalStatus,
            },
            requestNow,
          );
          const freshUser = db.getSessionUser(tokenHash!, requestNow);
          sendApiJson(200, {
            ...buildBoardPayload(db, freshUser, requestNow),
            awarded,
          });
        } catch (err) {
          if (err instanceof Error && err.message === 'BADGE_NOT_FOUND') {
            sendApiJson(404, { error: 'Badge not found.' });
            return;
          }
          if (err instanceof Error && err.message === 'USER_NOT_FOUND') {
            sendApiJson(404, { error: 'Member not found.' });
            return;
          }
          throw err;
        }
        return;
      }

      const badgeUpdateMatch = pathname.match(/^\/api\/badges\/([^/]+)$/);
      if (badgeUpdateMatch && method === 'PATCH') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Only the club admin can edit badges.' });
          return;
        }
        const badgeId = decodeURIComponent(badgeUpdateMatch[1]);
        const body = await readJsonBody(req);
        let parsedRule: BadgeRule | undefined;
        if (body.rule !== undefined) {
          const validated = validateBadgeRule(body.rule);
          if (!validated.ok) {
            sendApiJson(400, { error: validated.error });
            return;
          }
          parsedRule = validated.rule;
        }
        const updated = db.updateBadgeDefinition(badgeId, {
          name: typeof body.name === 'string' ? body.name : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          category: isBadgeCategory(body.category) ? body.category : undefined,
          tier: isBadgeTier(body.tier) ? body.tier : undefined,
          shape: isBadgeShape(body.shape) ? body.shape : undefined,
          material: isBadgeMaterial(body.material) ? body.material : undefined,
          icon: isBadgeIconKind(body.icon) ? body.icon : undefined,
          rule: parsedRule,
          isPhysical: typeof body.isPhysical === 'boolean' ? body.isPhysical : undefined,
          active: typeof body.active === 'boolean' ? body.active : undefined,
        });
        if (!updated) {
          sendApiJson(404, { error: 'Badge not found.' });
          return;
        }
        const freshUser = db.getSessionUser(tokenHash!, requestNow);
        sendApiJson(200, buildBoardPayload(db, freshUser, requestNow));
        return;
      }

      const physicalStatusMatch = pathname.match(
        /^\/api\/admin\/user-badges\/([^/]+)\/([^/]+)\/physical$/,
      );
      if (physicalStatusMatch && method === 'PATCH') {
        if (!currentUser?.isAdmin) {
          sendApiJson(403, { error: 'Admin access required.' });
          return;
        }
        const targetUserId = decodeURIComponent(physicalStatusMatch[1]);
        const targetBadgeId = decodeURIComponent(physicalStatusMatch[2]);
        const body = await readJsonBody(req);
        if (!isPhysicalBadgeStatus(body.status)) {
          sendApiJson(400, {
            error: 'status must be one of "none", "queued", "printed", or "handed_over".',
          });
          return;
        }
        const dedication = typeof body.dedication === 'string' ? body.dedication : undefined;
        const updated = db.updateUserBadgePhysicalStatus(
          targetUserId,
          targetBadgeId,
          body.status,
          dedication,
          requestNow,
        );
        if (!updated) {
          sendApiJson(404, { error: 'User badge record not found.' });
          return;
        }
        const freshUser = db.getSessionUser(tokenHash!, requestNow);
        sendApiJson(200, buildBoardPayload(db, freshUser, requestNow));
        return;
      }

      if (pathname === '/api/admin/export' && method === 'GET') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        if (!currentUser.isAdmin) {
          sendApiJson(403, { error: 'Admin access required.' });
          return;
        }
        sendApiJson(200, {
          exportedAt: requestNow.toISOString(),
          settings: db.getSettings(false),
          exercises: db.listExercises(true),
          members: db.listPublicUsers(requestNow),
          logs: db.getAllLogs(),
          badges: db.listBadgeDefinitions(true),
          userBadges: db.listAllUserBadges(),
        });
        return;
      }

      // --- Web Push Reminder endpoints ---
      if (pathname === '/api/push/config' && method === 'GET') {
        sendApiJson(200, {
          supported: Boolean(pushService),
          vapidPublicKey: pushService ? pushService.getPublicKey() : null,
        });
        return;
      }

      if (pathname === '/api/push/status' && method === 'GET') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        const subs = db.listUserPushSubscriptions(currentUser.id).map((s) => ({
          endpoint: s.endpoint,
          deviceLabel: s.deviceLabel,
          createdAt: s.createdAt,
          lastUsedAt: s.lastUsedAt,
        }));
        sendApiJson(200, {
          supported: Boolean(pushService),
          vapidPublicKey: pushService ? pushService.getPublicKey() : null,
          preferences: db.getReminderPreferences(currentUser.id),
          subscriptions: subs,
        });
        return;
      }

      if (pathname === '/api/push/subscribe' && method === 'POST') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        const body = await readJsonBody(req);
        const endpoint = String(body.endpoint ?? '').trim();
        const keys = (body.keys ?? {}) as Record<string, unknown>;
        const p256dh = String(keys.p256dh ?? '').trim();
        const auth = String(keys.auth ?? '').trim();
        if (!endpoint.startsWith('https://') || !p256dh || !auth) {
          sendApiJson(400, { error: 'Invalid Web Push subscription payload.' });
          return;
        }

        db.upsertPushSubscription({
          userId: currentUser.id,
          endpoint,
          p256dh,
          auth,
          deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
          timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
        });

        const subs = db.listUserPushSubscriptions(currentUser.id).map((s) => ({
          endpoint: s.endpoint,
          deviceLabel: s.deviceLabel,
          createdAt: s.createdAt,
          lastUsedAt: s.lastUsedAt,
        }));
        sendApiJson(200, {
          ok: true,
          preferences: db.getReminderPreferences(currentUser.id),
          subscriptions: subs,
        });
        return;
      }

      if (pathname === '/api/push/unsubscribe' && method === 'POST') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        const body = await readJsonBody(req);
        const endpoint = String(body.endpoint ?? '').trim();
        if (endpoint) {
          db.deletePushSubscription(currentUser.id, endpoint);
        }
        const subs = db.listUserPushSubscriptions(currentUser.id).map((s) => ({
          endpoint: s.endpoint,
          deviceLabel: s.deviceLabel,
          createdAt: s.createdAt,
          lastUsedAt: s.lastUsedAt,
        }));
        sendApiJson(200, {
          ok: true,
          preferences: db.getReminderPreferences(currentUser.id),
          subscriptions: subs,
        });
        return;
      }

      if (pathname === '/api/push/preferences' && method === 'PUT') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        const body = await readJsonBody(req);
        const updated = db.upsertReminderPreferences(currentUser.id, {
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
          amEnabled: typeof body.amEnabled === 'boolean' ? body.amEnabled : undefined,
          amTime: typeof body.amTime === 'string' ? body.amTime : undefined,
          pmEnabled: typeof body.pmEnabled === 'boolean' ? body.pmEnabled : undefined,
          pmTime: typeof body.pmTime === 'string' ? body.pmTime : undefined,
          nightEnabled: typeof body.nightEnabled === 'boolean' ? body.nightEnabled : undefined,
          nightTime: typeof body.nightTime === 'string' ? body.nightTime : undefined,
          weekdaysOnly: typeof body.weekdaysOnly === 'boolean' ? body.weekdaysOnly : undefined,
        });
        sendApiJson(200, { ok: true, preferences: updated });
        return;
      }

      if (pathname === '/api/push/test' && method === 'POST') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        if (!pushService) {
          sendApiJson(503, { error: 'Push service is not configured on this server.' });
          return;
        }
        const result = await pushService.sendTestNotification(currentUser, requestNow);
        if (result.sent === 0) {
          sendApiJson(400, {
            error:
              result.removed > 0
                ? 'Your saved device subscription expired and was removed. Tap Enable Reminders again.'
                : 'No active push devices registered for your account yet.',
          });
          return;
        }
        sendApiJson(200, { ok: true, ...result });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API route not found.' });
        return;
      }

      if (staticDir && (method === 'GET' || method === 'HEAD')) {
        await serveStatic(staticDir, pathname, res, method === 'HEAD');
        return;
      }

      sendJson(res, 404, { error: 'Not found.' });
    } catch (err) {
      if (err instanceof Error && err.message === 'BODY_TOO_LARGE') {
        sendJson(res, 413, { error: 'Request payload is too large.' });
        return;
      }
      if (err instanceof SyntaxError || (err instanceof Error && err.message === 'INVALID_JSON')) {
        sendJson(res, 400, { error: 'Malformed JSON body.' });
        return;
      }
      console.error('[bar-club] request error:', err);
      sendJson(res, 500, { error: 'Internal server error.' });
    }
  });
}

async function serveStatic(
  staticDir: string,
  pathname: string,
  res: http.ServerResponse,
  headOnly: boolean,
): Promise<void> {
  const cleanRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let candidate = path.resolve(staticDir, cleanRel);

  if (!candidate.startsWith(staticDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(candidate);
    if (stat.isDirectory()) {
      candidate = path.join(candidate, 'index.html');
    }
  } catch {
    candidate = path.join(staticDir, 'index.html');
  }

  try {
    const data = await fs.readFile(candidate);
    const ext = path.extname(candidate).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const isImmutableAsset = pathname.startsWith('/assets/');
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Cache-Control': isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    };
    if (pathname === '/sw.js') {
      headers['Service-Worker-Allowed'] = '/';
    }
    res.writeHead(200, headers);
    res.end(headOnly ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend build not found. Run `npm run build` first.');
  }
}
