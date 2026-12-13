import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { DataPaths } from '../core/paths.js';

type SqliteModule = typeof import('node:sqlite');
type SqliteDatabase = InstanceType<SqliteModule['DatabaseSync']>;

export type SqlValue = string | number | bigint | null;
export type SqlParams = readonly SqlValue[] | Record<string, SqlValue>;

export type ReviewDb = {
  file: string;
  exec(sql: string): void;
  get<T>(sql: string, params?: SqlParams): T | undefined;
  all<T>(sql: string, params?: SqlParams): T[];
  run(sql: string, params?: SqlParams): number;
};

const require = createRequire(import.meta.url);
const handles = new Map<string, ReviewDb>();
const nativeOf = new WeakMap<ReviewDb, SqliteDatabase>();
let memorySerial = 0;
let warningsHooked = false;

function hookSqliteWarnings() {
  if (warningsHooked) return;
  warningsHooked = true;
  // A listener replaces Node's default printer. Re-print every warning except SQLite's.
  process.on('warning', (warning) => {
    if (warning.name === 'ExperimentalWarning' && /SQLite/.test(warning.message)) return;
    console.warn(warning.stack ?? warning.toString());
  });
}

function loadDriver(): SqliteModule | null {
  try {
    hookSqliteWarnings();
    return require('node:sqlite') as SqliteModule;
  } catch {
    return null;
  }
}

/** `PARLAY_REVIEW_DB=0` turns review storage off. `:memory:` is a fresh database per open. */
export function reviewDatabaseFile(paths: DataPaths): string | null {
  const configured = process.env.PARLAY_REVIEW_DB?.trim();
  if (configured === '0') return null;
  if (configured) return configured;
  return paths.reviewDb;
}

export function openReviewDb(paths: DataPaths): ReviewDb | null {
  const configured = reviewDatabaseFile(paths);
  if (!configured) return null;
  const driver = loadDriver();
  if (!driver) return null;
  const memory = configured === ':memory:';
  if (!memory) {
    const existing = handles.get(configured);
    if (existing) return existing;
    mkdirSync(dirname(configured), { recursive: true });
  } else {
    memorySerial += 1;
  }
  const raw = new driver.DatabaseSync(configured);
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA synchronous = NORMAL');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec('PRAGMA busy_timeout = 5000');
  raw.exec('PRAGMA temp_store = MEMORY');
  const db: ReviewDb = {
    file: memory ? `:memory:${memorySerial}` : configured,
    exec(sql) {
      raw.exec(sql);
    },
    get(sql, params) {
      return read(raw, sql, params).get() as never;
    },
    all(sql, params) {
      return read(raw, sql, params).all() as never[];
    },
    run(sql, params) {
      return Number(read(raw, sql, params).run().changes);
    },
  };
  nativeOf.set(db, raw);
  if (!memory) handles.set(configured, db);
  return db;
}

function read(raw: SqliteDatabase, sql: string, params?: SqlParams) {
  const prepared = raw.prepare(sql) as {
    get: (...args: unknown[]) => unknown;
    all: (...args: unknown[]) => unknown[];
    run: (...args: unknown[]) => { changes: number | bigint };
  };
  if (params == null) return prepared;
  if (Array.isArray(params)) {
    const values = [...params];
    return {
      get: () => prepared.get(...values),
      all: () => prepared.all(...values),
      run: () => prepared.run(...values),
    };
  }
  return {
    get: () => prepared.get(params),
    all: () => prepared.all(params),
    run: () => prepared.run(params),
  };
}

export function withTx<T>(db: ReviewDb, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // The transaction is already closed.
    }
    throw error;
  }
}

export function closeReviewDb(file?: string) {
  if (!file) {
    for (const [key, db] of handles) {
      nativeOf.get(db)?.close();
      nativeOf.delete(db);
      handles.delete(key);
    }
    return;
  }
  const db = handles.get(file);
  if (!db) return;
  nativeOf.get(db)?.close();
  nativeOf.delete(db);
  handles.delete(file);
}

/** Close one handle, including a `:memory:` database that is not memoized. */
export function closeReviewHandle(db: ReviewDb) {
  nativeOf.get(db)?.close();
  nativeOf.delete(db);
  if (handles.get(db.file) === db) handles.delete(db.file);
}
