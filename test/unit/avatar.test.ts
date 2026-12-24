import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { MAX_AVATAR_BYTES, readAvatar } from '../../server/avatar.js';
import { createSqliteUserStore } from '../../server/users/sqlite-store.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function png(chunks: Buffer[]): Buffer {
  return Buffer.concat([PNG_SIGNATURE, ...chunks]);
}

function ihdr(): Buffer {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(1, 0);
  data.writeUInt32BE(1, 4);
  data[8] = 8;
  return pngChunk('IHDR', data);
}

const PNG = png([ihdr(), pngChunk('IEND', Buffer.alloc(0))]);

function jpegWithExif(): Buffer {
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), Buffer.from('GPSFAKE')]);
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), segment, Buffer.from([0xff, 0xd9])]);
}

function webpChunk(fourcc: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, 'ascii');
  header.writeUInt32LE(data.length, 4);
  const pad = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([header, data, pad]);
}

function webp(chunks: Buffer[]): Buffer {
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

test('readAvatar accepts a matching JPEG, PNG, or WebP and rejects everything else', () => {
  assert.equal(readAvatar('image/png', PNG)?.type, 'image/png');
  assert.equal(readAvatar('image/png; charset=binary', PNG)?.type, 'image/png');
  assert.deepEqual(readAvatar('image/png', PNG)?.bytes, PNG);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  assert.deepEqual(readAvatar('image/jpeg', jpeg)?.bytes, jpeg);
  const plainWebp = Buffer.alloc(12);
  plainWebp.write('RIFF', 0, 'ascii');
  plainWebp.writeUInt32LE(4, 4);
  plainWebp.write('WEBP', 8, 'ascii');
  assert.deepEqual(readAvatar('image/webp', plainWebp)?.bytes, plainWebp);
  assert.equal(readAvatar('image/jpeg', PNG), null);
  assert.equal(readAvatar('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00])), null);
  assert.equal(readAvatar('image/svg+xml', Buffer.from('<svg></svg>')), null);
  assert.equal(readAvatar('image/png', Buffer.alloc(MAX_AVATAR_BYTES + 1, 1)), null);
  assert.equal(readAvatar('image/png', Buffer.alloc(0)), null);
});

test('readAvatar strips EXIF and text metadata before the bytes are stored', () => {
  const jpeg = readAvatar('image/jpeg', jpegWithExif());
  assert.ok(jpeg);
  assert.equal(jpeg.bytes.includes(Buffer.from('GPSFAKE')), false);
  assert.equal(jpeg.bytes.includes(Buffer.from('Exif')), false);
  assert.deepEqual(jpeg.bytes.subarray(0, 2), Buffer.from([0xff, 0xd8]));

  const text = Buffer.from('Comment\0gps=1.2,3.4');
  const photo = png([ihdr(), pngChunk('tEXt', text), pngChunk('IEND', Buffer.alloc(0))]);
  const stripped = readAvatar('image/png', photo);
  assert.ok(stripped);
  assert.equal(stripped.bytes.includes(Buffer.from('gps=1.2,3.4')), false);
  assert.deepEqual(stripped.bytes, PNG);

  const flags = Buffer.alloc(10);
  flags[0] = 0x08;
  const encoded = webp([
    webpChunk('VP8X', flags),
    webpChunk('EXIF', Buffer.from('GPSFAKE')),
    webpChunk('VP8 ', Buffer.from('frame')),
  ]);
  const web = readAvatar('image/webp', encoded);
  assert.ok(web);
  assert.equal(web.bytes.includes(Buffer.from('GPSFAKE')), false);
  assert.equal(web.bytes.includes(Buffer.from('EXIF')), false);
  assert.equal((web.bytes[20] ?? 0) & 0x08, 0);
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
