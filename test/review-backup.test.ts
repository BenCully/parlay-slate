import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, open, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { backupDb } from '../review/backup.js';
import { closeReviewDb } from '../review/db.js';
import { openReview } from '../review/import.js';

test('backup --gzip --print-path prints one absolute path and keeps 14', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-backup-'));
  const previousDb = process.env.PARLAY_REVIEW_DB;
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  delete process.env.PARLAY_REVIEW_DB;
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  const start = Date.UTC(2026, 0, 1, 0, 0, 0);
  for (let index = 0; index < 16; index += 1) {
    await backupDb(db, paths, { gzip: true, now: new Date(start + index * 1000) });
  }
  const names = (await readdir(paths.reviewBackups)).filter((name) => name.startsWith('parlay-review-'));
  assert.equal(names.length, 14);
  assert.equal(names.includes('parlay-review-20260101T000015Z.sqlite.gz'), true);
  assert.equal(names.includes('parlay-review-20260101T000000Z.sqlite.gz'), false);
  closeReviewDb(paths.reviewDb);

  const result = await runReview(root, ['backup', '--gzip', '--print-path']);
  assert.equal(result.code, 0, result.stderr);
  const lines = result.stdout.split('\n').filter((line) => line.length > 0);
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', /^\/.+\/runs\/review\/backups\/parlay-review-\d{8}T\d{6}Z\.sqlite\.gz$/);
  if (previousDb === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previousDb;
  if (previousRoot === undefined) delete process.env.PARLAY_DATA_ROOT;
  else process.env.PARLAY_DATA_ROOT = previousRoot;
});

test('a failed integrity check exits non-zero', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-corrupt-'));
  const previousDb = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  closeReviewDb(paths.reviewDb);
  const handle = await open(paths.reviewDb, 'r+');
  const buffer = Buffer.alloc(64, 0x11);
  await handle.write(buffer, 0, buffer.length, 100);
  await handle.close();
  const result = await runReview(root, ['backup', '--gzip', '--print-path']);
  assert.notEqual(result.code, 0);
  assert.equal(result.stdout.trim(), '');
  if (previousDb === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previousDb;
});

function runReview(root: string, args: string[]) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn('npm', ['run', 'review', '--', ...args], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PARLAY_DATA_ROOT: root,
        PARLAY_REVIEW_DB: '',
        npm_config_loglevel: 'silent',
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
