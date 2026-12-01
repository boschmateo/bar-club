import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SESSION_TTL_DAYS } from './auth.ts';

export type StreakSchedule = 'weekdays' | 'everyday';
export type StreakRule = 'full' | 'any';

export interface SessionLog {
  pullUps: boolean;
  hang: boolean;
  pushUps: boolean;
  completedAt?: string;
}

export interface DayLog {
  am: SessionLog;
  pm: SessionLog;
}

export interface ClubSettingsRecord {
  clubName: string;
  schedule: StreakSchedule;
  streakRule: StreakRule;
  targets: {
    pullUps: number;
    hangSeconds: number;
    pushUps: number;
  };
  hasInviteCode: boolean;
  inviteCode?: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  username: string;
  name: string;
  role: string;
  color: string;
  isAdmin: boolean;
  joinedAt: string;
}

export interface InternalUser extends PublicUser {
  passwordHash: string;
}

interface SettingsRow {
  club_name: string;
  schedule: string;
  streak_rule: string;
  pull_ups_target: number;
  hang_seconds_target: number;
  push_ups_target: number;
  invite_code: string;
  updated_at: string;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: string;
  color: string;
  password_hash: string;
  is_admin: number;
  joined_at: string;
}

interface LogRow {
  user_id: string;
  date_key: string;
  am_pull_ups: number;
  am_hang: number;
  am_push_ups: number;
  am_completed_at: string | null;
  pm_pull_ups: number;
  pm_hang: number;
  pm_push_ups: number;
  pm_completed_at: string | null;
}

export function getLocalTodayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class BarClubDb {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS club_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        club_name TEXT NOT NULL DEFAULT 'Bar Club',
        schedule TEXT NOT NULL DEFAULT 'weekdays',
        streak_rule TEXT NOT NULL DEFAULT 'full',
        pull_ups_target INTEGER NOT NULL DEFAULT 5,
        hang_seconds_target INTEGER NOT NULL DEFAULT 60,
        push_ups_target INTEGER NOT NULL DEFAULT 10,
        invite_code TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'Office',
        color TEXT NOT NULL DEFAULT '#1D5CE0',
        password_hash TEXT NOT NULL,
        is_admin INTEGER NOT NULL DEFAULT 0,
        joined_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS daily_logs (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date_key TEXT NOT NULL,
        am_pull_ups INTEGER NOT NULL DEFAULT 0,
        am_hang INTEGER NOT NULL DEFAULT 0,
        am_push_ups INTEGER NOT NULL DEFAULT 0,
        am_completed_at TEXT,
        pm_pull_ups INTEGER NOT NULL DEFAULT 0,
        pm_hang INTEGER NOT NULL DEFAULT 0,
        pm_push_ups INTEGER NOT NULL DEFAULT 0,
        pm_completed_at TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, date_key)
      );

      CREATE INDEX IF NOT EXISTS idx_daily_logs_date ON daily_logs(date_key);
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    `);

    const existing = this.db.prepare('SELECT id FROM club_settings WHERE id = 1').get();
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO club_settings
            (id, club_name, schedule, streak_rule, pull_ups_target, hang_seconds_target, push_ups_target, invite_code, updated_at)
           VALUES (1, 'Bar Club', 'weekdays', 'full', 5, 60, 10, '', ?)`,
        )
        .run(new Date().toISOString());
    }
  }

  getSettings(includeInviteCode = false): ClubSettingsRecord {
    const row = this.db
      .prepare('SELECT * FROM club_settings WHERE id = 1')
      .get() as unknown as SettingsRow;

    const record: ClubSettingsRecord = {
      clubName: row.club_name,
      schedule: row.schedule === 'everyday' ? 'everyday' : 'weekdays',
      streakRule: row.streak_rule === 'any' ? 'any' : 'full',
      targets: {
        pullUps: row.pull_ups_target,
        hangSeconds: row.hang_seconds_target,
        pushUps: row.push_ups_target,
      },
      hasInviteCode: row.invite_code.trim().length > 0,
      updatedAt: row.updated_at,
    };

    if (includeInviteCode) {
      record.inviteCode = row.invite_code;
    }
    return record;
  }

  getInviteCode(): string {
    const row = this.db
      .prepare('SELECT invite_code FROM club_settings WHERE id = 1')
      .get() as unknown as { invite_code: string };
    return row.invite_code.trim();
  }

  updateSettings(patch: {
    clubName?: string;
    schedule?: StreakSchedule;
    streakRule?: StreakRule;
    targets?: { pullUps?: number; hangSeconds?: number; pushUps?: number };
    inviteCode?: string;
  }): ClubSettingsRecord {
    const current = this.getSettings(true);
    const clubName = (patch.clubName ?? current.clubName).trim().slice(0, 40) || 'Bar Club';
    const schedule: StreakSchedule =
      patch.schedule === 'everyday' || patch.schedule === 'weekdays'
        ? patch.schedule
        : current.schedule;
    const streakRule: StreakRule =
      patch.streakRule === 'any' || patch.streakRule === 'full'
        ? patch.streakRule
        : current.streakRule;
    const pullUps = clampInt(patch.targets?.pullUps ?? current.targets.pullUps, 1, 100);
    const hangSeconds = clampInt(patch.targets?.hangSeconds ?? current.targets.hangSeconds, 5, 600);
    const pushUps = clampInt(patch.targets?.pushUps ?? current.targets.pushUps, 1, 200);
    const inviteCode =
      patch.inviteCode !== undefined
        ? patch.inviteCode.trim().slice(0, 40)
        : (current.inviteCode ?? '');
    const updatedAt = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE club_settings
         SET club_name = ?, schedule = ?, streak_rule = ?,
             pull_ups_target = ?, hang_seconds_target = ?, push_ups_target = ?,
             invite_code = ?, updated_at = ?
         WHERE id = 1`,
      )
      .run(clubName, schedule, streakRule, pullUps, hangSeconds, pushUps, inviteCode, updatedAt);

    return this.getSettings(true);
  }

  countUsers(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM users').get() as unknown as {
      count: number;
    };
    return Number(row.count);
  }

  listPublicUsers(): PublicUser[] {
    const rows = this.db
      .prepare(
        `SELECT id, username, display_name, role, color, is_admin, joined_at
         FROM users
         ORDER BY created_at ASC`,
      )
      .all() as unknown as Omit<UserRow, 'password_hash'>[];

    return rows.map((row) => ({
      id: row.id,
      username: row.username,
      name: row.display_name,
      role: row.role,
      color: row.color,
      isAdmin: row.is_admin === 1,
      joinedAt: row.joined_at,
    }));
  }

  getUserByUsername(username: string): InternalUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(username) as unknown as UserRow | undefined;
    return row ? mapInternalUser(row) : null;
  }

  getUserById(id: string): InternalUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as UserRow | undefined;
    return row ? mapInternalUser(row) : null;
  }

  createUser(input: {
    id?: string;
    username: string;
    displayName: string;
    role: string;
    color: string;
    passwordHash: string;
    joinedAt?: string;
    forceAdmin?: boolean;
  }): PublicUser {
    const nowIso = new Date().toISOString();
    const joinedAt = input.joinedAt ?? getLocalTodayKey();
    const id = input.id ?? `u_${crypto.randomBytes(6).toString('hex')}`;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existingCount = this.countUsers();
      const isAdmin = input.forceAdmin || existingCount === 0 ? 1 : 0;

      this.db
        .prepare(
          `INSERT INTO users
            (id, username, display_name, role, color, password_hash, is_admin, joined_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.username,
          input.displayName.trim().slice(0, 32),
          input.role.trim().slice(0, 28) || 'Office',
          input.color,
          input.passwordHash,
          isAdmin,
          joinedAt,
          nowIso,
        );
      this.db.exec('COMMIT');

      return {
        id,
        username: input.username,
        name: input.displayName.trim().slice(0, 32),
        role: input.role.trim().slice(0, 28) || 'Office',
        color: input.color,
        isAdmin: isAdmin === 1,
        joinedAt,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateUserProfile(
    userId: string,
    patch: { displayName?: string; role?: string; color?: string; passwordHash?: string },
  ): PublicUser | null {
    const existing = this.getUserById(userId);
    if (!existing) return null;

    const displayName = (patch.displayName ?? existing.name).trim().slice(0, 32) || existing.name;
    const role = (patch.role ?? existing.role).trim().slice(0, 28) || 'Office';
    const color = patch.color ?? existing.color;
    const passwordHash = patch.passwordHash ?? existing.passwordHash;

    this.db
      .prepare(
        `UPDATE users
         SET display_name = ?, role = ?, color = ?, password_hash = ?
         WHERE id = ?`,
      )
      .run(displayName, role, color, passwordHash, userId);

    return {
      id: existing.id,
      username: existing.username,
      name: displayName,
      role,
      color,
      isAdmin: existing.isAdmin,
      joinedAt: existing.joinedAt,
    };
  }

  resetUserPassword(userId: string, passwordHash: string): boolean {
    const res = this.db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(passwordHash, userId);
    if (res.changes > 0) {
      this.deleteUserSessions(userId);
      return true;
    }
    return false;
  }

  deleteUser(userId: string): boolean {
    const res = this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return res.changes > 0;
  }

  createSession(userId: string, tokenHash: string): void {
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
    this.db
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(tokenHash, userId, now.toISOString(), expires.toISOString());
  }

  getSessionUser(tokenHash: string): PublicUser | null {
    const nowIso = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.role, u.color, u.is_admin, u.joined_at, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as unknown as (Omit<UserRow, 'password_hash'> & { expires_at: string }) | undefined;

    if (!row) return null;
    if (row.expires_at <= nowIso) {
      this.deleteSession(tokenHash);
      return null;
    }

    // Slide expiry if within 20 days of expiring so active office members stay signed in.
    const expiresMs = Date.parse(row.expires_at);
    const refreshThreshold = Date.now() + 20 * 24 * 60 * 60 * 1000;
    if (expiresMs < refreshThreshold) {
      const nextExpires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
      this.db
        .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
        .run(nextExpires, tokenHash);
    }

    return {
      id: row.id,
      username: row.username,
      name: row.display_name,
      role: row.role,
      color: row.color,
      isAdmin: row.is_admin === 1,
      joinedAt: row.joined_at,
    };
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteUserSessions(userId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  pruneExpiredSessions(): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  }

  getAllLogs(): Record<string, Record<string, DayLog>> {
    const rows = this.db
      .prepare(
        `SELECT user_id, date_key,
                am_pull_ups, am_hang, am_push_ups, am_completed_at,
                pm_pull_ups, pm_hang, pm_push_ups, pm_completed_at
         FROM daily_logs`,
      )
      .all() as unknown as LogRow[];

    const logs: Record<string, Record<string, DayLog>> = {};
    for (const row of rows) {
      if (!logs[row.user_id]) logs[row.user_id] = {};
      logs[row.user_id][row.date_key] = {
        am: {
          pullUps: row.am_pull_ups === 1,
          hang: row.am_hang === 1,
          pushUps: row.am_push_ups === 1,
          ...(row.am_completed_at ? { completedAt: row.am_completed_at } : {}),
        },
        pm: {
          pullUps: row.pm_pull_ups === 1,
          hang: row.pm_hang === 1,
          pushUps: row.pm_push_ups === 1,
          ...(row.pm_completed_at ? { completedAt: row.pm_completed_at } : {}),
        },
      };
    }
    return logs;
  }

  upsertDayLog(userId: string, dateKey: string, dayLog: DayLog): DayLog {
    const nowIso = new Date().toISOString();
    const amDone = dayLog.am.pullUps && dayLog.am.hang && dayLog.am.pushUps;
    const pmDone = dayLog.pm.pullUps && dayLog.pm.hang && dayLog.pm.pushUps;

    const amCompletedAt = amDone ? (dayLog.am.completedAt ?? nowIso) : null;
    const pmCompletedAt = pmDone ? (dayLog.pm.completedAt ?? nowIso) : null;

    this.db
      .prepare(
        `INSERT INTO daily_logs
          (user_id, date_key, am_pull_ups, am_hang, am_push_ups, am_completed_at,
           pm_pull_ups, pm_hang, pm_push_ups, pm_completed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, date_key) DO UPDATE SET
           am_pull_ups = excluded.am_pull_ups,
           am_hang = excluded.am_hang,
           am_push_ups = excluded.am_push_ups,
           am_completed_at = excluded.am_completed_at,
           pm_pull_ups = excluded.pm_pull_ups,
           pm_hang = excluded.pm_hang,
           pm_push_ups = excluded.pm_push_ups,
           pm_completed_at = excluded.pm_completed_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        userId,
        dateKey,
        dayLog.am.pullUps ? 1 : 0,
        dayLog.am.hang ? 1 : 0,
        dayLog.am.pushUps ? 1 : 0,
        amCompletedAt,
        dayLog.pm.pullUps ? 1 : 0,
        dayLog.pm.hang ? 1 : 0,
        dayLog.pm.pushUps ? 1 : 0,
        pmCompletedAt,
        nowIso,
      );

    return {
      am: {
        pullUps: dayLog.am.pullUps,
        hang: dayLog.am.hang,
        pushUps: dayLog.am.pushUps,
        ...(amCompletedAt ? { completedAt: amCompletedAt } : {}),
      },
      pm: {
        pullUps: dayLog.pm.pullUps,
        hang: dayLog.pm.hang,
        pushUps: dayLog.pm.pushUps,
        ...(pmCompletedAt ? { completedAt: pmCompletedAt } : {}),
      },
    };
  }

  close(): void {
    this.db.close();
  }
}

function mapInternalUser(row: UserRow): InternalUser {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    role: row.role,
    color: row.color,
    passwordHash: row.password_hash,
    isAdmin: row.is_admin === 1,
    joinedAt: row.joined_at,
  };
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}
