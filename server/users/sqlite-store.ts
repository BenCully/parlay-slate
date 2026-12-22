import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { AvatarImage } from '../avatar.js';
import { readAvatar } from '../avatar.js';
import type { AppUser, AuditEvent, LoginFacts, NewUser, UserRole, UserStatus, UserStore } from './store.js';

type SqliteModule = typeof import('node:sqlite');
type SqliteDatabase = InstanceType<SqliteModule['DatabaseSync']>;

const require = createRequire(import.meta.url);

function loadDriver(): SqliteModule {
  try {
    return require('node:sqlite') as SqliteModule;
  } catch (error) {
    throw new Error('node:sqlite is unavailable in this Node.js runtime', { cause: error });
  }
}

interface UserRow {
  user_id: string;
  cognito_sub: string;
  email: string;
  email_normalized: string;
  display_name: string | null;
  role: string;
  status: string;
  source: string;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
  mfa_enabled: number;
  avatar_type: string | null;
}

const USER_COLUMNS =
  'user_id, cognito_sub, email, email_normalized, display_name, role, status, source, created_at, updated_at, last_login_at, mfa_enabled, avatar_type';

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function nowIso(): string {
  return new Date().toISOString();
}

function rowToUser(row: UserRow): AppUser {
  return {
    userId: row.user_id,
    cognitoSub: row.cognito_sub,
    email: row.email,
    emailNormalized: row.email_normalized,
    displayName: row.display_name,
    role: row.role as UserRole,
    status: row.status as UserStatus,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
    mfaEnabled: row.mfa_enabled !== 0,
    hasAvatar: typeof row.avatar_type === 'string' && row.avatar_type.length > 0,
  };
}

type Prepared = {
  get: (...args: unknown[]) => unknown;
  all: (...args: unknown[]) => unknown[];
  run: (...args: unknown[]) => { changes: number | bigint };
};

export function createSqliteUserStore(file: string): UserStore {
  const driver = loadDriver();
  if (file !== ':memory:') {
    mkdirSync(dirname(file), { recursive: true });
  }
  const db: SqliteDatabase = new driver.DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA temp_store = MEMORY');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      cognito_sub TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      email_normalized TEXT NOT NULL UNIQUE,
      display_name TEXT,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT,
      mfa_enabled INTEGER NOT NULL DEFAULT 0
    )
  `);
  const userColumns = new Set(
    (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((column) => column.name),
  );
  if (!userColumns.has('avatar_type')) db.exec('ALTER TABLE users ADD COLUMN avatar_type TEXT');
  if (!userColumns.has('avatar_bytes')) db.exec('ALTER TABLE users ADD COLUMN avatar_bytes BLOB');
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      email_normalized TEXT,
      type TEXT NOT NULL,
      at TEXT NOT NULL,
      ip_hash TEXT,
      detail TEXT
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_status_created_at ON users(status, created_at)');
  // loginFacts scans audit_events by type and window; without this index every
  // /api/v1/user-analytics request runs two full table scans.
  db.exec('CREATE INDEX IF NOT EXISTS idx_audit_events_type_at ON audit_events(type, at)');

  let closed = false;

  function prepare(sql: string): Prepared {
    return db.prepare(sql) as unknown as Prepared;
  }

  function getBySubRow(sub: string): UserRow | null {
    const row = prepare(`SELECT ${USER_COLUMNS} FROM users WHERE cognito_sub = ?`).get(sub);
    return (row as UserRow | undefined) ?? null;
  }

  function getByIdRow(userId: string): UserRow | null {
    const row = prepare(`SELECT ${USER_COLUMNS} FROM users WHERE user_id = ?`).get(userId);
    return (row as UserRow | undefined) ?? null;
  }

  function getById(userId: string): AppUser | null {
    const row = getByIdRow(userId);
    return row ? rowToUser(row) : null;
  }

  function updateUser(userId: string, sql: string, params: readonly unknown[]): AppUser | null {
    const result = prepare(sql).run(...params);
    if (Number(result.changes) === 0) return null;
    return getById(userId);
  }

  const store: UserStore = {
    provision(input: NewUser): AppUser {
      const at = nowIso();
      const user: AppUser = {
        userId: randomUUID(),
        cognitoSub: input.cognitoSub,
        email: input.email.trim(),
        emailNormalized: normalizeEmail(input.email),
        displayName: input.displayName ?? null,
        role: input.role,
        status: input.status,
        source: input.source,
        createdAt: at,
        updatedAt: at,
        lastLoginAt: null,
        mfaEnabled: false,
        hasAvatar: false,
      };

      db.exec('BEGIN IMMEDIATE');
      try {
        prepare(
          `INSERT INTO users (${USER_COLUMNS})
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          user.userId,
          user.cognitoSub,
          user.email,
          user.emailNormalized,
          user.displayName,
          user.role,
          user.status,
          user.source,
          user.createdAt,
          user.updatedAt,
          user.lastLoginAt,
          user.mfaEnabled ? 1 : 0,
          null,
        );
        db.exec('COMMIT');
        return user;
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // The transaction is already closed.
        }
        const existing = getBySubRow(input.cognitoSub);
        if (existing) return rowToUser(existing);
        throw error;
      }
    },

    getBySub(sub: string): AppUser | null {
      const row = getBySubRow(sub);
      return row ? rowToUser(row) : null;
    },

    getById,

    getByEmail(emailNormalized: string): AppUser | null {
      const row = prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email_normalized = ?`).get(
        normalizeEmail(emailNormalized),
      ) as UserRow | undefined;
      return row ? rowToUser(row) : null;
    },

    updateDisplayName(userId: string, displayName: string | null): AppUser | null {
      return updateUser(userId, 'UPDATE users SET display_name = ?, updated_at = ? WHERE user_id = ?', [
        displayName,
        nowIso(),
        userId,
      ]);
    },

    setAvatar(userId: string, avatar: AvatarImage | null): AppUser | null {
      return updateUser(
        userId,
        'UPDATE users SET avatar_type = ?, avatar_bytes = ?, updated_at = ? WHERE user_id = ?',
        [avatar?.type ?? null, avatar ? Buffer.from(avatar.bytes) : null, nowIso(), userId],
      );
    },

    getAvatar(userId: string): AvatarImage | null {
      const row = prepare('SELECT avatar_type, avatar_bytes FROM users WHERE user_id = ?').get(userId) as
        | { avatar_type: string | null; avatar_bytes: Uint8Array | null }
        | undefined;
      if (!row?.avatar_type || !row.avatar_bytes) return null;
      return readAvatar(row.avatar_type, Buffer.from(row.avatar_bytes));
    },

    setStatus(userId: string, status: UserStatus): AppUser | null {
      return updateUser(userId, 'UPDATE users SET status = ?, updated_at = ? WHERE user_id = ?', [
        status,
        nowIso(),
        userId,
      ]);
    },

    setRole(userId: string, role: UserRole): AppUser | null {
      return updateUser(userId, 'UPDATE users SET role = ?, updated_at = ? WHERE user_id = ?', [
        role,
        nowIso(),
        userId,
      ]);
    },

    setMfaEnabled(userId: string, enabled: boolean): AppUser | null {
      return updateUser(userId, 'UPDATE users SET mfa_enabled = ?, updated_at = ? WHERE user_id = ?', [
        enabled ? 1 : 0,
        nowIso(),
        userId,
      ]);
    },

    setCognitoSub(userId: string, cognitoSub: string): AppUser | null {
      const current = getById(userId);
      if (!current) return null;
      if (current.cognitoSub === cognitoSub) return current;
      const taken = getBySubRow(cognitoSub);
      if (taken && taken.user_id !== userId) return null;
      try {
        return updateUser(userId, 'UPDATE users SET cognito_sub = ?, updated_at = ? WHERE user_id = ?', [
          cognitoSub,
          nowIso(),
          userId,
        ]);
      } catch {
        return null;
      }
    },

    touchLogin(userId: string, at?: string): void {
      const stamp = at ?? nowIso();
      prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE user_id = ?').run(stamp, stamp, userId);
    },

    loginFacts(since: string | null): LoginFacts {
      const failed = prepare(
        "SELECT COUNT(*) AS n FROM audit_events WHERE type = 'login_failure' AND (? IS NULL OR at >= ?)",
      ).get(since, since) as { n?: number | bigint } | undefined;
      const rows = prepare(
        `SELECT user_id AS userId, COUNT(*) AS n, MAX(at) AS lastAt
         FROM audit_events
         WHERE type = 'login_success' AND user_id IS NOT NULL AND (? IS NULL OR at >= ?)
         GROUP BY user_id`,
      ).all(since, since) as { userId: string; n: number | bigint; lastAt: string | null }[];
      return {
        failedSignIns: Number(failed?.n ?? 0),
        signIns: rows.map((row) => ({ userId: row.userId, count: Number(row.n), lastAt: row.lastAt })),
      };
    },

    listByStatus(status: UserStatus, limit?: number): AppUser[] {
      const base = `SELECT ${USER_COLUMNS} FROM users WHERE status = ? ORDER BY created_at ASC`;
      if (limit === undefined) {
        const rows = prepare(base).all(status) as UserRow[];
        return rows.map(rowToUser);
      }
      const bounded = Math.max(0, Math.floor(limit));
      const rows = prepare(`${base} LIMIT ?`).all(status, bounded) as UserRow[];
      return rows.map(rowToUser);
    },

    audit(event: AuditEvent): void {
      prepare(
        'INSERT INTO audit_events (user_id, email_normalized, type, at, ip_hash, detail) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(
        event.userId ?? null,
        event.emailNormalized ?? null,
        event.type,
        nowIso(),
        event.ipHash ?? null,
        event.detail == null ? null : JSON.stringify(event.detail),
      );
    },

    close(): void {
      if (closed) return;
      closed = true;
      db.close();
    },
  };

  return store;
}
