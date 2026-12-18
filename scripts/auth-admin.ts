/**
 * Operator CLI for the app user database: list, show, activate, disable,
 * promote, and demote users (npm run auth -- <command>).
 *
 * Local/staging: PARLAY_USERS_DB=/path/users.sqlite npm run auth -- list
 * The default path is users.sqlite under PARLAY_DATA_ROOT (or the repo root).
 *
 * Production: the file lives in the container at /data/users.sqlite, which
 * is the host's /var/lib/parlay/users.sqlite. SSH/SSM into the EC2 host.
 * The production image ships without tsx (it is a devDependency), so the
 * reliable host path today is python3's sqlite3 module against the host file
 * (docker exec works if a future image ships tsx):
 *   import sqlite3; from datetime import datetime, timezone
 *   db = sqlite3.connect('/var/lib/parlay/users.sqlite')
 *   now = datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
 *   uid, = db.execute("SELECT user_id FROM users WHERE email_normalized='a@b.c'").fetchone()
 *   db.execute("UPDATE users SET status='active',updated_at=? WHERE user_id=?", (now, uid))
 *   db.execute("INSERT INTO audit_events (user_id,email_normalized,type,at) VALUES (?,?,?,?)", (uid, 'a@b.c', 'admin_activate', now))
 *   db.commit()
 * Swap in status='disabled', role='admin'/'user', and the matching admin_* type.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';
import { createSqliteUserStore } from '../server/users/sqlite-store.js';
import type { AppUser, UserStatus } from '../server/users/store.js';
import { scrubError } from './scrub.js';

const STATUSES: UserStatus[] = ['pending', 'active', 'disabled'];

const USAGE = `Usage: npm run auth -- <command> [args]

Commands:
  list [--status pending|active|disabled]
  show <email>
  activate <email>
  disable <email>
  promote <email>
  demote <email>

PARLAY_USERS_DB overrides the database file. Otherwise the file is
users.sqlite under PARLAY_DATA_ROOT (or the repo root).
`;

type Parsed =
  | { command: 'list'; status?: UserStatus }
  | { command: 'show'; email: string }
  | { command: 'activate' | 'disable' | 'promote' | 'demote'; email: string };

function parseArgs(args: string[]): Parsed {
  const [command, ...rest] = args;
  if (command === 'list') {
    let status: UserStatus | undefined;
    for (let i = 0; i < rest.length; i += 1) {
      const token = rest[i] ?? '';
      let value: string | undefined;
      if (token === '--status') {
        value = rest[i + 1];
        i += 1;
      } else if (token.startsWith('--status=')) {
        value = token.slice('--status='.length);
      } else {
        throw new Error(`Unknown list argument "${token}".\n${USAGE}`);
      }
      if (!value || !STATUSES.includes(value as UserStatus)) {
        throw new Error(`list --status needs one of: ${STATUSES.join(', ')}.\n${USAGE}`);
      }
      status = value as UserStatus;
    }
    return { command: 'list', status };
  }
  if (
    command === 'show' ||
    command === 'activate' ||
    command === 'disable' ||
    command === 'promote' ||
    command === 'demote'
  ) {
    const email = rest[0]?.trim().toLowerCase();
    if (rest.length !== 1 || !email || email.startsWith('--')) {
      throw new Error(`${command} needs exactly one <email> argument.\n${USAGE}`);
    }
    return { command, email };
  }
  throw new Error(`Unknown command "${command ?? ''}".\n${USAGE}`);
}

function dbPath(): string {
  const configured = envValue('PARLAY_USERS_DB')?.trim();
  if (configured) return configured;
  const repoRoot = fileURLToPath(new URL('../', import.meta.url));
  const root = envValue('PARLAY_DATA_ROOT')?.trim() || repoRoot;
  return join(root, 'users.sqlite');
}

function printGroup(status: UserStatus, users: AppUser[]) {
  console.log(`${status} (${users.length})`);
  if (!users.length) {
    console.log('  (none)');
    return;
  }
  for (const user of users) {
    const columns = [
      user.userId.slice(0, 8),
      user.email,
      user.displayName?.trim() ? user.displayName : '-',
      user.role,
      user.status,
      user.mfaEnabled ? 'mfa:on' : 'mfa:off',
      user.createdAt,
    ];
    console.log(`  ${columns.join('  ')}`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--') args.shift();
  if (args.length === 0) {
    process.stderr.write(USAGE);
    process.exitCode = 1;
    return;
  }
  if (args[0] === '--help' || args[0] === '-h') {
    process.stdout.write(USAGE);
    return;
  }

  const parsed = parseArgs(args);

  const file = dbPath();
  if (file !== ':memory:' && !existsSync(file)) {
    throw new Error(`No user database at ${file}. Set PARLAY_USERS_DB.`);
  }

  const store = createSqliteUserStore(file);
  try {
    if (parsed.command === 'list') {
      const groups = parsed.status ? [parsed.status] : STATUSES;
      for (const status of groups) {
        printGroup(status, await store.listByStatus(status));
      }
      return;
    }

    const user = await store.getByEmail(parsed.email);
    if (!user) throw new Error(`${parsed.email} not found`);

    if (parsed.command === 'show') {
      console.log(JSON.stringify(user, null, 2));
      return;
    }

    if (parsed.command === 'activate') {
      await store.setStatus(user.userId, 'active');
      await store.audit({ userId: user.userId, emailNormalized: parsed.email, type: 'admin_activate' });
      console.log(`${parsed.email}: status=active`);
    } else if (parsed.command === 'disable') {
      await store.setStatus(user.userId, 'disabled');
      await store.audit({ userId: user.userId, emailNormalized: parsed.email, type: 'admin_disable' });
      console.log(`${parsed.email}: status=disabled`);
    } else if (parsed.command === 'promote') {
      await store.setRole(user.userId, 'admin');
      await store.audit({ userId: user.userId, emailNormalized: parsed.email, type: 'admin_promote' });
      console.log(`${parsed.email}: role=admin`);
    } else {
      await store.setRole(user.userId, 'user');
      await store.audit({ userId: user.userId, emailNormalized: parsed.email, type: 'admin_demote' });
      console.log(`${parsed.email}: role=user`);
    }
  } finally {
    await store.close();
  }
}

main().catch((error: unknown) => {
  console.error(scrubError(error, 'Auth admin command failed.'));
  process.exitCode = 1;
});
