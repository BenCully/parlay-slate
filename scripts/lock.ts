// One slate writer at a time. The lock is runs/slate.lock.
// A second start exits. A lock whose process is gone, or whose start time is more
// than 12 hours ago, is taken over. A file with no process id is left alone for
// two seconds so a writer can finish the file, then taken over. Release deletes
// the file only when the ownership token matches.
import { execFile } from 'node:child_process';
import { mkdir, open, readFile, rm, stat, type FileHandle } from 'node:fs/promises';
import { readFileSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const lockName = 'slate.lock';
const STALE_MS = 12 * 60 * 60 * 1000;
const MALFORMED_GRACE_MS = 2_000;
const execFileAsync = promisify(execFile);
const owned = new Map<string, string>();

function heldBy(pid: number | null) {
  if (pid == null)
    return 'Another npm start is already running. Stop that process, or remove runs/slate.lock if it is gone.';
  return `Another npm start is already running (pid ${pid}). Stop that process before starting another.`;
}

type LockBody = {
  pid: number | null;
  started: number | null;
  token: string | null;
  startLabel: string | null;
};

function parseLock(text: string): LockBody {
  const [pidLine, startedLine, tokenLine, ...rest] = text.split('\n');
  const pid = Number(pidLine);
  const started = Date.parse(startedLine ?? '');
  return {
    pid: Number.isInteger(pid) && pid > 0 ? pid : null,
    started: Number.isFinite(started) ? started : null,
    token: tokenLine?.trim() || null,
    startLabel: rest.join('\n').trim() || null,
  };
}

async function readLock(path: string): Promise<LockBody> {
  try {
    return parseLock(await readFile(path, 'utf8'));
  } catch {
    return { pid: null, started: null, token: null, startLabel: null };
  }
}

function pidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    return code === 'EPERM';
  }
}

async function startLabel(pid: number) {
  try {
    const { stdout } = await execFileAsync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      timeout: 2000,
    });
    const text = stdout.trim();
    return text || null;
  } catch {
    return null;
  }
}

async function reusedPid(holder: LockBody) {
  if (holder.pid == null || !holder.startLabel) return false;
  const live = await startLabel(holder.pid);
  if (!live) return false;
  return live !== holder.startLabel;
}

async function fileAge(path: string) {
  try {
    const info = await stat(path);
    return Date.now() - info.mtimeMs;
  } catch {
    return 0;
  }
}

async function take(path: string, reclaimed: boolean, token: string, label: string | null): Promise<void> {
  let handle: FileHandle;
  try {
    handle = await open(path, 'wx');
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code !== 'EEXIST') throw error;
    const holder = await readLock(path);
    const stale = holder.started != null && Date.now() - holder.started > STALE_MS;
    const dead = holder.pid != null && !pidAlive(holder.pid);
    const reused = holder.pid != null && pidAlive(holder.pid) && (await reusedPid(holder));
    const malformed = holder.pid == null && (await fileAge(path)) > MALFORMED_GRACE_MS;
    if (!reclaimed && (dead || stale || reused || malformed)) {
      await rm(path, { force: true });
      return take(path, true, token, label);
    }
    throw new Error(heldBy(holder.pid));
  }
  try {
    const started = new Date().toISOString();
    await handle.writeFile(`${process.pid}\n${started}\n${token}\n${label ?? ''}\n`);
  } catch (error) {
    await handle.close();
    await rm(path, { force: true });
    throw error;
  }
  await handle.close();
}

function releaseSync(dir: string, token: string) {
  const path = join(dir, lockName);
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return;
  }
  if (parseLock(text).token !== token) return;
  rmSync(path, { force: true });
}

/** Delete the lock this process acquired in `dir`. A different token is left in place. */
export function releaseOwnedLock(dir: string) {
  const key = resolve(dir);
  const token = owned.get(key);
  if (!token) return;
  releaseSync(key, token);
  owned.delete(key);
}

/** Hold the slate lock until the returned function runs. The second caller throws. */
export async function acquireRunLock(dir: string): Promise<() => Promise<void>> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, lockName);
  const token = randomBytes(16).toString('hex');
  const label = await startLabel(process.pid);
  await take(path, false, token, label);
  const key = resolve(dir);
  owned.set(key, token);
  return async () => {
    releaseSync(key, token);
    owned.delete(key);
  };
}
