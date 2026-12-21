import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_AVATAR_BYTES, readAvatar } from '../../server/avatar.js';
import { createSqliteUserStore } from '../../server/users/sqlite-store.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

test('readAvatar accepts a matching JPEG, PNG, or WebP and rejects everything else', () => {
  assert.equal(readAvatar('image/png', PNG)?.type, 'image/png');
  assert.equal(readAvatar('image/png; charset=binary', PNG)?.type, 'image/png');
  assert.equal(readAvatar('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00]))?.type, 'image/jpeg');
  const webp = Buffer.alloc(12);
  webp.write('RIFF', 0, 'ascii');
  webp.write('WEBP', 8, 'ascii');
  assert.equal(readAvatar('image/webp', webp)?.type, 'image/webp');
  assert.equal(readAvatar('image/jpeg', PNG), null);
  assert.equal(readAvatar('image/svg+xml', Buffer.from('<svg></svg>')), null);
  assert.equal(readAvatar('image/png', Buffer.alloc(MAX_AVATAR_BYTES + 1, 1)), null);
  assert.equal(readAvatar('image/png', Buffer.alloc(0)), null);
});

test('sqlite store keeps a profile picture across a schema that predates the column', () => {
  const root = mkdtempSync(join(tmpdir(), 'parlay-avatar-'));
  const file = join(root, 'users.sqlite');
  try {
    const require = createRequire(import.meta.url);
    const { DatabaseSync } = require('node:sqlite') as {
      DatabaseSync: new (path: string) => { exec(sql: string): void; close(): void };
    };
    const db = new DatabaseSync(file);
    db.exec(`
      CREATE TABLE users (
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
    db.exec(`
      INSERT INTO users (
        user_id, cognito_sub, email, email_normalized, display_name, role, status, source,
        created_at, updated_at, last_login_at, mfa_enabled
      ) VALUES (
        'user-1', 'sub-1', 'ada@example.com', 'ada@example.com', 'Ada', 'user', 'active',
        'self_signup', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL, 0
      )
    `);
    db.close();

    const store = createSqliteUserStore(file);
    try {
      assert.equal(store.getByEmail('ada@example.com')?.hasAvatar, false);
      const saved = store.setAvatar('user-1', { type: 'image/png', bytes: PNG });
      assert.equal(saved?.hasAvatar, true);
      assert.equal(store.getAvatar('user-1')?.type, 'image/png');
      assert.deepEqual(store.getAvatar('user-1')?.bytes, PNG);
      assert.equal(store.setAvatar('user-1', null)?.hasAvatar, false);
      assert.equal(store.getAvatar('user-1'), null);
    } finally {
      store.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
