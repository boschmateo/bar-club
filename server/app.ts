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
import type { BarClubDb, DayLog, PublicUser, StreakRule, StreakSchedule } from './db.ts';
import { getLocalTodayKey } from './db.ts';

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
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BODY_BYTES = 64 * 1024;

export interface AppServerOptions {
  staticDir?: string;
  cookieSecure?: boolean;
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
    'Cache-Control': 'no-store',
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

function buildBoardPayload(db: BarClubDb, currentUser: PublicUser | null) {
  const settings = db.getSettings(Boolean(currentUser?.isAdmin));
  const members = db.listPublicUsers();
  const logs = db.getAllLogs();
  return {
    version: 2,
    clubName: settings.clubName,
    updatedAt: settings.updatedAt,
    settings: {
      schedule: settings.schedule,
      streakRule: settings.streakRule,
      targets: settings.targets,
      hasInviteCode: settings.hasInviteCode,
      ...(currentUser?.isAdmin ? { inviteCode: settings.inviteCode ?? '' } : {}),
    },
    members,
    logs,
    currentUser,
  };
}

export function createAppServer(db: BarClubDb, options: AppServerOptions = {}): http.Server {
  const authLimiter = new RateLimiter(25, 15 * 60 * 1000);
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : null;
  const forcedSecure = options.cookieSecure ?? process.env.COOKIE_SECURE === 'true';

  return http.createServer(async (req, res) => {
    // Baseline security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;

    // Resolve session cookie if present
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    const tokenHash = rawToken ? hashSessionToken(rawToken) : null;
    const currentUser = tokenHash ? db.getSessionUser(tokenHash) : null;
    const secureCookie = isSecureRequest(req, forcedSecure);

    try {
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          storage: 'sqlite',
          users: db.countUsers(),
        });
        return;
      }

      if (pathname === '/api/board' && method === 'GET') {
        sendJson(res, 200, buildBoardPayload(db, currentUser));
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

        const created = db.createUser({
          username,
          displayName,
          role,
          color,
          passwordHash: hashPassword(password),
        });

        const session = generateSessionToken();
        db.createSession(created.id, session.tokenHash);

        sendJson(res, 201, buildBoardPayload(db, created), {
          'Set-Cookie': buildSessionCookie(session.token, secureCookie),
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

        const user = db.getUserByUsername(username);
        if (!user || !verifyPassword(password, user.passwordHash)) {
          sendJson(res, 401, { error: 'Invalid username or password.' });
          return;
        }

        db.pruneExpiredSessions();
        const session = generateSessionToken();
        db.createSession(user.id, session.tokenHash);

        const publicUser: PublicUser = {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          color: user.color,
          isAdmin: user.isAdmin,
          joinedAt: user.joinedAt,
        };

        sendJson(res, 200, buildBoardPayload(db, publicUser), {
          'Set-Cookie': buildSessionCookie(session.token, secureCookie),
        });
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        if (tokenHash) {
          db.deleteSession(tokenHash);
        }
        sendJson(res, 200, buildBoardPayload(db, null), {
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

        let nextPasswordHash: string | undefined;
        if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
          const currentPassword = String(body.currentPassword ?? '');
          const internal = db.getUserById(currentUser.id);
          if (!internal || !verifyPassword(currentPassword, internal.passwordHash)) {
            sendJson(res, 400, { error: 'Current password is incorrect.' });
            return;
          }
          const passErr = validatePassword(body.newPassword);
          if (passErr) {
            sendJson(res, 400, { error: passErr });
            return;
          }
          nextPasswordHash = hashPassword(body.newPassword);
        }

        const updated = db.updateUserProfile(currentUser.id, {
          displayName,
          role,
          color,
          passwordHash: nextPasswordHash,
        });
        sendJson(res, 200, buildBoardPayload(db, updated));
        return;
      }

      const logMatch = pathname.match(/^\/api\/logs\/(\d{4}-\d{2}-\d{2})$/);
      if (logMatch && method === 'PUT') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Sign in to log your sessions.' });
          return;
        }
        const dateKey = logMatch[1];
        if (!DATE_KEY_RE.test(dateKey)) {
          sendJson(res, 400, { error: 'Invalid date key.' });
          return;
        }
        // Allow up to +1 day grace for client/server timezone differences.
        const maxDate = new Date();
        maxDate.setDate(maxDate.getDate() + 1);
        if (dateKey > getLocalTodayKey(maxDate)) {
          sendJson(res, 400, { error: 'Cannot log future dates.' });
          return;
        }

        const body = await readJsonBody(req);
        const amRaw = (body.am ?? {}) as Record<string, unknown>;
        const pmRaw = (body.pm ?? {}) as Record<string, unknown>;
        const dayLog: DayLog = {
          am: {
            pullUps: Boolean(amRaw.pullUps),
            hang: Boolean(amRaw.hang),
            pushUps: Boolean(amRaw.pushUps),
            ...(typeof amRaw.completedAt === 'string' ? { completedAt: amRaw.completedAt } : {}),
          },
          pm: {
            pullUps: Boolean(pmRaw.pullUps),
            hang: Boolean(pmRaw.hang),
            pushUps: Boolean(pmRaw.pushUps),
            ...(typeof pmRaw.completedAt === 'string' ? { completedAt: pmRaw.completedAt } : {}),
          },
        };

        const saved = db.upsertDayLog(currentUser.id, dateKey, dayLog);
        sendJson(res, 200, { ok: true, dateKey, dayLog: saved });
        return;
      }

      if (pathname === '/api/settings' && method === 'PATCH') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        if (!currentUser.isAdmin) {
          sendJson(res, 403, { error: 'Only the club admin can change club rules.' });
          return;
        }
        const body = await readJsonBody(req);
        const targetsRaw = (body.targets ?? {}) as Record<string, unknown>;
        db.updateSettings({
          clubName: typeof body.clubName === 'string' ? body.clubName : undefined,
          schedule:
            body.schedule === 'weekdays' || body.schedule === 'everyday'
              ? (body.schedule as StreakSchedule)
              : undefined,
          streakRule:
            body.streakRule === 'full' || body.streakRule === 'any'
              ? (body.streakRule as StreakRule)
              : undefined,
          inviteCode: typeof body.inviteCode === 'string' ? body.inviteCode : undefined,
          targets: {
            pullUps: typeof targetsRaw.pullUps === 'number' ? targetsRaw.pullUps : undefined,
            hangSeconds:
              typeof targetsRaw.hangSeconds === 'number' ? targetsRaw.hangSeconds : undefined,
            pushUps: typeof targetsRaw.pushUps === 'number' ? targetsRaw.pushUps : undefined,
          },
        });
        sendJson(res, 200, buildBoardPayload(db, currentUser));
        return;
      }

      const resetMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/reset-password$/);
      if (resetMatch && method === 'POST') {
        if (!currentUser?.isAdmin) {
          sendJson(res, 403, { error: 'Admin access required.' });
          return;
        }
        const targetId = decodeURIComponent(resetMatch[1]);
        const body = await readJsonBody(req);
        const newPassword = String(body.newPassword ?? '');
        const passErr = validatePassword(newPassword);
        if (passErr) {
          sendJson(res, 400, { error: passErr });
          return;
        }
        const updated = db.resetUserPassword(targetId, hashPassword(newPassword));
        if (!updated) {
          sendJson(res, 404, { error: 'User not found.' });
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      const deleteUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (deleteUserMatch && method === 'DELETE') {
        if (!currentUser?.isAdmin) {
          sendJson(res, 403, { error: 'Admin access required.' });
          return;
        }
        const targetId = decodeURIComponent(deleteUserMatch[1]);
        if (targetId === currentUser.id) {
          sendJson(res, 400, { error: 'Admin cannot delete their own active account.' });
          return;
        }
        const removed = db.deleteUser(targetId);
        if (!removed) {
          sendJson(res, 404, { error: 'User not found.' });
          return;
        }
        sendJson(res, 200, buildBoardPayload(db, currentUser));
        return;
      }

      if (pathname === '/api/admin/export' && method === 'GET') {
        if (!currentUser) {
          sendJson(res, 401, { error: 'Please sign in first.' });
          return;
        }
        sendJson(res, 200, {
          exportedAt: new Date().toISOString(),
          settings: db.getSettings(false),
          members: db.listPublicUsers(),
          logs: db.getAllLogs(),
        });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API route not found.' });
        return;
      }

      // Static frontend serving (production mode)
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

  // Guard against path traversal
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
    // SPA fallback to index.html for client-side routes
    candidate = path.join(staticDir, 'index.html');
  }

  try {
    const data = await fs.readFile(candidate);
    const ext = path.extname(candidate).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const isImmutableAsset = pathname.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    });
    res.end(headOnly ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend build not found. Run `npm run build` first.');
  }
}
