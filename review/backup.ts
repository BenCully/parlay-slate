import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import type { DataPaths } from '../core/paths.js';
import type { ReviewDb } from './db.js';
import { backupRecords } from './repo/lessons.js';
import { fileStamp } from './time.js';

const KEEP = 14;
const BACKUP_NAME = /^parlay-review-(\d{8}T\d{6}Z)\.sqlite(?:\.gz)?$/;
const LESSON_NAME = /^lessons-(\d{8}T\d{6}Z)\.jsonl$/;

export type BackupResult = { path: string; bytes: number; integrity: 'ok' };

export async function backupDb(
  db: ReviewDb,
  paths: DataPaths,
  options: { gzip?: boolean; out?: string; now?: Date; keep?: number; quick?: boolean } = {},
): Promise<BackupResult> {
  const quick = options.quick !== false;
  const checks = db.all<Record<string, string>>(quick ? 'PRAGMA quick_check' : 'PRAGMA integrity_check');
  const messages = checks.map((row) => Object.values(row)[0] ?? '');
  if (messages.length !== 1 || messages[0] !== 'ok') {
    throw new Error(`Review database integrity check failed: ${messages.join('; ') || 'no result'}`);
  }
  await mkdir(paths.reviewBackups, { recursive: true });
  const stamp = fileStamp(options.now ?? new Date());
  const vacuumPath = join(paths.reviewBackups, `.parlay-review-${stamp}.partial.sqlite`);
  await rm(vacuumPath, { force: true });
  db.exec(`VACUUM INTO '${vacuumPath.replaceAll("'", "''")}'`);
  const sqliteName = `parlay-review-${stamp}.sqlite`;
  const finalName = options.gzip ? `${sqliteName}.gz` : sqliteName;
  const finalPath = options.out ?? join(paths.reviewBackups, finalName);
  if (options.gzip) {
    const gzipPath = `${vacuumPath}.gz`;
    await pipeline(createReadStream(vacuumPath), createGzip(), createWriteStream(gzipPath));
    await unlink(vacuumPath);
    await rename(gzipPath, finalPath);
  } else {
    await rename(vacuumPath, finalPath);
  }
  const payload = backupRecords(db);
  const lines = [
    ...payload.lessons.map((row) => JSON.stringify({ kind: 'lesson', ...row })),
    ...payload.overrides.map((row) => JSON.stringify({ kind: 'override', ...row })),
    ...payload.notes.map((row) => JSON.stringify({ kind: 'note', ...row })),
  ];
  const lessonFile = join(paths.reviewBackups, `lessons-${stamp}.jsonl`);
  const lessonPartial = join(paths.reviewBackups, `.lessons-${stamp}.partial.jsonl`);
  await writeFile(lessonPartial, lines.length ? `${lines.join('\n')}\n` : '');
  await rename(lessonPartial, lessonFile);
  await pruneBackups(paths.reviewBackups, options.keep ?? KEEP);
  const info = await stat(finalPath);
  return { path: finalPath, bytes: info.size, integrity: 'ok' };
}

export async function pruneBackups(dir: string, keep = KEEP) {
  let names: string[] = [];
  try {
    names = await readdir(dir);
  } catch {
    return;
  }
  const backups = names
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .reverse();
  const kept = new Set(backups.slice(0, keep).map((name) => BACKUP_NAME.exec(name)?.[1]));
  for (const name of backups.slice(keep)) await unlink(join(dir, name)).catch(() => undefined);
  for (const name of names) {
    const stamp = LESSON_NAME.exec(name)?.[1];
    if (stamp && !kept.has(stamp)) await unlink(join(dir, name)).catch(() => undefined);
  }
}
