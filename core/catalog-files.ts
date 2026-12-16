import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import type { SavedSlate } from '../shared/saved-slate.js';

const MAX_BYTES = 20 * 1024 * 1024;

const realRootCache = new Map<string, string>();

async function realRoot(root: string) {
  const cached = realRootCache.get(root);
  if (cached != null) return cached;
  const resolved = await realpath(root);
  realRootCache.set(root, resolved);
  return resolved;
}

export async function contained(root: string, relativePath: string) {
  const rootReal = await realRoot(root);
  const abs = resolve(rootReal, relativePath);
  const rel = relative(rootReal, abs);
  if (rel.startsWith('..') || rel.startsWith(sep) || rel.includes(`..${sep}`)) return null;
  let info: Stats;
  try {
    info = await lstat(abs);
  } catch {
    return null;
  }
  if (info.isSymbolicLink()) {
    let target: string;
    try {
      target = await realpath(abs);
    } catch {
      return null;
    }
    const escaped = relative(rootReal, target);
    if (escaped.startsWith('..') || escaped.startsWith(sep)) return null;
  }
  if (!info.isFile()) return null;
  if (info.size > MAX_BYTES) return null;
  return abs;
}

export async function readContained(root: string, relativePath: string) {
  const abs = await contained(root, relativePath);
  if (!abs) return null;
  return readFile(abs, 'utf8');
}

export function fileId(relativePath: string, content: string) {
  return `file_${createHash('sha256').update(relativePath).update('\0').update(content).digest('hex').slice(0, 24)}`;
}

export function runIdOf(slate: SavedSlate, relativePath: string, content: string) {
  if (slate.runId && /^run_[0-9a-f]{32}$/.test(slate.runId)) return slate.runId;
  return fileId(relativePath, content);
}

export function betterEntry(
  candidate: { invalid?: boolean; savedAt: string | null },
  current: { invalid?: boolean; savedAt: string | null },
) {
  if (Boolean(candidate.invalid) !== Boolean(current.invalid)) return !candidate.invalid;
  return (candidate.savedAt ?? '') > (current.savedAt ?? '');
}

/** Saved slate files the catalog and the review importer both walk. */
export async function listSlateFiles(root: string, history: string, snapshots: string) {
  const files = [
    'runs/last-run.json',
    ...(await jsonFiles(root, history, true).then((rows) => rows.filter((row) => row.endsWith('/slate.json')))),
    ...(await jsonFiles(root, snapshots, true)),
  ];
  return files;
}

async function jsonFiles(root: string, dir: string, nested = false) {
  const found: string[] = [];
  let names: string[] = [];
  try {
    names = await readdir(dir);
  } catch {
    return found;
  }
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const abs = join(dir, name);
    let info: Stats;
    try {
      info = await lstat(abs);
    } catch {
      continue;
    }
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory() && nested) {
      found.push(...(await jsonFiles(root, abs, false)));
      continue;
    }
    if (info.isFile() && name.endsWith('.json')) found.push(relative(root, abs));
  }
  return found;
}
