import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ValidatedRunOptions } from '../core/context.js';
import { envIs, envRaw } from '../core/env.js';
import type { DataPaths } from '../core/paths.js';
import type { RunNote } from '../core/progress.js';
import { scrubError, scrubText } from '../scripts/scrub.js';
import { writeAtomic } from '../scripts/snapshot.js';
import type { ProgressDto, RunStatus } from '../shared/contracts.js';
import type { RunActor, SavedSlate } from '../shared/saved-slate.js';
import { DATA_BUDGET_BYTES, savedDataBytes } from './budget.js';
import { captureServerError } from './telemetry.js';

export const SUBMISSION_TTL_MS = 15 * 60 * 1000;
export const CLOCK_SKEW_MS = 2 * 60 * 1000;
const EVENT_CAP = 2_000;

const TERMINAL = new Set<RunStatus>(['succeeded', 'partial', 'failed', 'cancelled', 'interrupted']);

export type JobRecord = {
  id: string;
  status: RunStatus;
  request: ValidatedRunOptions;
  ranBy: RunActor | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  pid: number | null;
  ownerStart: string | null;
  warnings: string[];
  revision: number;
  sequence: number;
  message: string | null;
  usageKnown: false;
  inputTokens: null;
  outputTokens: null;
};

type IdempotencyRecord = {
  key: string;
  hash: string;
  runId: string;
  createdAt: string;
};

type Listener = (event: ProgressDto) => void;

function newRunId() {
  return `run_${randomBytes(16).toString('hex')}`;
}

function requestHash(request: ValidatedRunOptions) {
  return createHash('sha256').update(JSON.stringify(request)).digest('hex');
}

function parseSubmissionKey(key: string, now = Date.now()) {
  if (key.length > 80)
    return {
      ok: false as const,
      code: 'INVALID_OPTIONS',
      message: 'The idempotency key is too long.',
    };
  const match = /^t(\d{10,16})\.([A-Za-z0-9_-]{12,48})$/.exec(key);
  if (!match)
    return {
      ok: false as const,
      code: 'INVALID_OPTIONS',
      message: 'The idempotency key is not valid.',
    };
  const stamp = Number(match[1]);
  if (!Number.isFinite(stamp))
    return {
      ok: false as const,
      code: 'INVALID_OPTIONS',
      message: 'The idempotency key is not valid.',
    };
  if (stamp > now + CLOCK_SKEW_MS)
    return {
      ok: false as const,
      code: 'INVALID_OPTIONS',
      message: 'The idempotency key is ahead of the server clock.',
    };
  const expired = now - stamp > SUBMISSION_TTL_MS + CLOCK_SKEW_MS;
  return { ok: true as const, expired };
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

export class JobSupervisor {
  private child: ChildProcess | null = null;
  private active: JobRecord | null = null;
  private admitting = false;
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly events = new Map<string, ProgressDto[]>();
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly paths: DataPaths,
    private readonly engine: 'real' | 'fake',
  ) {}

  async reconcile() {
    await this.purgeIdempotency();
    await mkdir(this.paths.jobs, { recursive: true });
    let names: string[] = [];
    try {
      names = await readdir(this.paths.jobs);
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const job = await this.readJob(name.replace(/\.json$/, ''));
      if (!job || TERMINAL.has(job.status)) continue;
      const alive = job.pid != null && pidAlive(job.pid);
      if (alive) {
        try {
          process.kill(job.pid as number, 'SIGTERM');
        } catch {
          // The process can exit between the check and the signal.
        }
      }
      job.status = 'interrupted';
      job.finishedAt = new Date().toISOString();
      job.message =
        'The server restarted before this run finished. Completed boards were kept. Start a new run to continue.';
      await this.writeJob(job);
      // The screen trusts the history slate; leave it saying running and the
      // panel never clears. `finish` also appends the terminal event.
      await this.markHistorySlate(job, 'interrupted');
      await this.appendTerminalEvent(job, 'interrupted');
    }
  }

  activeJob() {
    return this.active && !TERMINAL.has(this.active.status) ? this.active : null;
  }

  async getJob(id: string) {
    if (this.active?.id === id) return this.active;
    return this.readJob(id);
  }

  subscribe(runId: string, listener: Listener) {
    const set = this.listeners.get(runId) ?? new Set();
    set.add(listener);
    this.listeners.set(runId, set);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(runId);
    };
  }

  async eventsAfter(runId: string, after: number) {
    const stored = await this.readEvents(runId);
    const known = this.events.get(runId) ?? stored;
    const first = known[0]?.sequence ?? 1;
    if (after > 0 && known.length && after < first - 1) return { reset: true as const, events: [] as ProgressDto[] };
    return { reset: false as const, events: known.filter((event) => event.sequence > after) };
  }

  async admit(
    key: string,
    request: ValidatedRunOptions,
    ranBy: RunActor | null = null,
  ): Promise<
    | { ok: true; job: JobRecord; created: boolean }
    | { ok: false; code: string; message: string; runId: string | null; status: number }
  > {
    const parsed = parseSubmissionKey(key);
    if (!parsed.ok) return { ok: false, code: parsed.code, message: parsed.message, runId: null, status: 400 };
    const hash = requestHash(request);
    const existing = await this.readIdempotency(key);
    if (existing) {
      if (existing.hash !== hash) {
        return {
          ok: false,
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'That submission key was already used for a different request.',
          runId: existing.runId,
          status: 409,
        };
      }
      const job = await this.getJob(existing.runId);
      if (!job)
        return {
          ok: false,
          code: 'RUN_NOT_FOUND',
          message: 'The earlier run for this submission is missing.',
          runId: existing.runId,
          status: 404,
        };
      return { ok: true, job, created: false };
    }
    if (parsed.expired) {
      return {
        ok: false,
        code: 'IDEMPOTENCY_EXPIRED',
        message: 'That submission expired. Start the analysis again to get a new key.',
        runId: null,
        status: 409,
      };
    }
    if (this.admitting || this.activeJob()) {
      return {
        ok: false,
        code: 'RUN_BUSY',
        message: 'A slate is already running.',
        runId: this.activeJob()?.id ?? null,
        status: 409,
      };
    }
    await this.purgeIdempotency();
    const used = await savedDataBytes(this.paths);
    if (used >= DATA_BUDGET_BYTES) {
      return {
        ok: false,
        code: 'STORAGE_FULL',
        message: 'Saved odds, evidence, and slips are over the disk budget. Clear a cache before starting another run.',
        runId: null,
        status: 507,
      };
    }
    this.admitting = true;
    const job: JobRecord = {
      id: newRunId(),
      status: 'starting',
      request,
      ranBy,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      pid: null,
      ownerStart: null,
      warnings: [],
      revision: 0,
      sequence: 0,
      message: null,
      usageKnown: false,
      inputTokens: null,
      outputTokens: null,
    };
    let child: ChildProcess | null = null;
    try {
      child = this.spawnWorker();
      this.child = child;
      this.active = job;
      const pending = this.waitFor(child, 'ready', 'busy', 15_000);
      child.send({
        type: 'init',
        runId: job.id,
        dataRoot: this.paths.root,
        request,
        engine: this.engine,
        ...(ranBy ? { ranBy } : {}),
      });
      const ready = await pending;
      if (ready === 'busy' || ready === 'timeout' || ready === 'exit') {
        if (ready !== 'exit') child.kill('SIGTERM');
        this.child = null;
        this.active = null;
        const code = ready === 'busy' ? 'RUN_BUSY' : 'RUN_NOT_READY';
        const message =
          ready === 'busy'
            ? 'Another slate is already running.'
            : 'The run did not become ready. Nothing was sent to a book or a model.';
        return { ok: false, code, message, runId: null, status: ready === 'busy' ? 409 : 503 };
      }
      job.pid = child.pid ?? null;
      job.ownerStart = new Date().toISOString();
      job.status = 'running';
      job.startedAt = new Date().toISOString();
      await this.writeJob(job);
      await this.writeIdempotency({ key, hash, runId: job.id, createdAt: job.createdAt });
      child.send({ type: 'go' });
      return { ok: true, job, created: true };
    } catch (error) {
      child?.kill('SIGTERM');
      this.child = null;
      this.active = null;
      throw error;
    } finally {
      this.admitting = false;
    }
  }

  async cancel(id: string) {
    const job = await this.getJob(id);
    if (!job) return null;
    if (TERMINAL.has(job.status)) {
      // The job already ended; the history slate may still say running.
      await this.markHistorySlate(job, job.status);
      return job;
    }
    if (!this.finish(job, 'cancelling')) {
      job.status = 'cancelling';
      await this.writeJob(job);
    }
    this.child?.send({ type: 'cancel' });
    return job;
  }

  async shutdown() {
    const job = this.activeJob();
    if (job) {
      job.status = 'cancelling';
      this.child?.send({ type: 'cancel' });
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (this.child && !this.child.killed) this.child.kill('SIGTERM');
    }
  }

  private spawnWorker() {
    const ts = import.meta.url.endsWith('.ts');
    const file = fileURLToPath(new URL(ts ? './worker.ts' : './worker.js', import.meta.url));
    const args = ts ? ['--import', 'tsx', file] : [file];
    const child = spawn(process.execPath, args, {
      cwd: process.cwd(),
      env: workerEnv(this.paths.root, this.engine),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const scrub = (chunk: Buffer) => {
      const text = scrubText(chunk.toString('utf8')).trim();
      if (text) console.error(text.split('\n').slice(0, 4).join('\n'));
    };
    child.stdout?.on('data', scrub);
    child.stderr?.on('data', scrub);
    child.on('message', (message: { type?: string; note?: RunNote; status?: RunStatus; message?: string }) => {
      const job = this.active;
      if (!job || job.pid !== child.pid) return;
      if (message.type === 'progress' && message.note) void this.pushProgress(job, message.note);
      if (message.type === 'finished') {
        const status = message.status && TERMINAL.has(message.status) ? message.status : 'failed';
        this.finish(job, status, message.message ?? null);
      }
    });
    child.on('exit', () => {
      const job = this.active;
      if (!job || job.pid !== child.pid) return;
      if (!TERMINAL.has(job.status)) this.finish(job, 'interrupted', 'The worker stopped before the run finished.');
      if (this.child === child) this.child = null;
      this.active = null;
    });
    return child;
  }

  private waitFor(child: ChildProcess, ok: string, busy: string, ms: number) {
    return new Promise<'ready' | 'busy' | 'timeout' | 'exit'>((resolve) => {
      const timer = setTimeout(() => {
        cleanup();
        child.kill('SIGTERM');
        resolve('timeout');
      }, ms);
      const onMessage = (message: { type?: string }) => {
        if (message.type === ok || message.type === busy) {
          cleanup();
          resolve(message.type === ok ? 'ready' : 'busy');
        }
      };
      const onExit = () => {
        cleanup();
        resolve('exit');
      };
      const cleanup = () => {
        clearTimeout(timer);
        child.off('message', onMessage);
        child.off('exit', onExit);
      };
      child.on('message', onMessage);
      child.on('exit', onExit);
    });
  }

  private async pushProgress(job: JobRecord, note: RunNote) {
    if (TERMINAL.has(job.status)) return;
    job.sequence += 1;
    if (note.stage === 'checkpoint') job.revision += 1;
    const event: ProgressDto = {
      runId: job.id,
      sequence: job.sequence,
      stage: note.stage ?? 'running',
      message: scrubText(note.message).slice(0, 400),
      sport: note.sport ?? null,
      league: note.league ?? null,
      level: note.level === 'error' ? 'error' : 'info',
      completed: note.completed ?? null,
      total: note.total ?? null,
      at: new Date().toISOString(),
      revision: job.revision,
      terminal: false,
    };
    await this.appendEvent(job.id, event);
    this.emit(event);
  }

  private finish(job: JobRecord, status: RunStatus, message?: string | null) {
    if (TERMINAL.has(job.status)) return false;
    job.status = status;
    if (TERMINAL.has(status)) job.finishedAt = new Date().toISOString();
    if (message) job.message = message.slice(0, 400);
    void this.writeJob(job);
    if (TERMINAL.has(status)) {
      if (status === 'failed' || status === 'interrupted') {
        try {
          captureServerError(new Error(scrubText(message ?? job.message ?? 'The run failed.').slice(0, 400)), {
            requestId: job.id,
            route: 'worker',
            method: status,
          });
        } catch {
          // A reporting failure must not change how the run finishes.
        }
      }
      job.sequence += 1;
      const event: ProgressDto = {
        runId: job.id,
        sequence: job.sequence,
        stage: status,
        message: scrubText(job.message ?? `Run ${status}.`).slice(0, 400),
        sport: null,
        league: null,
        completed: null,
        total: null,
        at: new Date().toISOString(),
        revision: job.revision,
        terminal: true,
      };
      void this.appendEvent(job.id, event);
      this.emit(event);
      void this.afterTerminal(job, status);
    }
    return true;
  }

  /** Append the terminal progress event without a status change, for a run that
   *  was already marked terminal on another path, such as reconcile. */
  private async appendTerminalEvent(job: JobRecord, status: RunStatus) {
    job.sequence += 1;
    const event: ProgressDto = {
      runId: job.id,
      sequence: job.sequence,
      stage: status,
      message: scrubText(job.message ?? `Run ${status}.`).slice(0, 400),
      sport: null,
      league: null,
      completed: null,
      total: null,
      at: new Date().toISOString(),
      revision: job.revision,
      terminal: true,
    };
    await this.appendEvent(job.id, event);
    this.emit(event);
  }

  /** The worker does not open the review database. Ingest here, after the slate is on disk. */
  private async afterTerminal(job: JobRecord, status: RunStatus) {
    try {
      await this.markHistorySlate(job, status);
      if (status !== 'succeeded' && status !== 'partial' && status !== 'cancelled') return;
      if (envIs('PARLAY_REVIEW_DB', '0')) return;
      const { ingestAfterSnapshot } = await import('../review/ingest.js');
      await ingestAfterSnapshot(this.paths);
    } catch (error) {
      console.error(`Review ingest failed: ${scrubError(error, 'Review ingest failed.')}`);
    }
  }

  /** Rewrite the history slate and last-run when a run ended outside the worker,
   *  so the progress panel clears instead of reading a stale running status. */
  private async markHistorySlate(job: JobRecord, status: RunStatus) {
    const slateFile = join(this.paths.history, job.id, 'slate.json');
    const fix = async (file: string) => {
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8')) as SavedSlate;
        if (parsed.status !== 'running') return;
        await writeAtomic(file, JSON.stringify({ ...parsed, status }));
      } catch {
        // No slate there, or not readable: nothing to fix.
      }
    };
    await fix(slateFile);
    await fix(this.paths.lastRun);
    const manifestFile = join(this.paths.history, job.id, 'manifest.json');
    try {
      const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as Record<string, unknown>;
      if (manifest && typeof manifest === 'object' && manifest.status === 'running') {
        await writeAtomic(manifestFile, JSON.stringify({ ...manifest, status }));
      }
    } catch {
      // The manifest is optional.
    }
  }

  private emit(event: ProgressDto) {
    for (const listener of this.listeners.get(event.runId) ?? []) listener(event);
  }

  private async appendEvent(runId: string, event: ProgressDto) {
    const run = this.writing.then(async () => {
      const list = this.events.get(runId) ?? (await this.readEvents(runId));
      list.push(event);
      const trimmed = list.length > EVENT_CAP ? list.slice(list.length - EVENT_CAP) : list;
      this.events.set(runId, trimmed);
      await mkdir(this.paths.events, { recursive: true });
      await writeAtomic(join(this.paths.events, `${runId}.json`), `${JSON.stringify(trimmed)}\n`);
    });
    this.writing = run.catch(() => undefined);
    await run;
  }

  private async readEvents(runId: string): Promise<ProgressDto[]> {
    try {
      const parsed = JSON.parse(await readFile(join(this.paths.events, `${runId}.json`), 'utf8')) as ProgressDto[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private async readJob(id: string): Promise<JobRecord | null> {
    if (!/^run_[0-9a-f]{32}$/.test(id)) return null;
    try {
      const job = JSON.parse(await readFile(join(this.paths.jobs, `${id}.json`), 'utf8')) as JobRecord;
      job.ranBy = job.ranBy ?? null;
      return job;
    } catch {
      return null;
    }
  }

  private async writeJob(job: JobRecord) {
    await mkdir(this.paths.jobs, { recursive: true });
    await writeAtomic(join(this.paths.jobs, `${job.id}.json`), `${JSON.stringify(job, null, 2)}\n`);
  }

  private keyName(key: string) {
    return createHash('sha256').update(key).digest('hex');
  }

  private async readIdempotency(key: string): Promise<IdempotencyRecord | null> {
    try {
      return JSON.parse(
        await readFile(join(this.paths.idempotency, `${this.keyName(key)}.json`), 'utf8'),
      ) as IdempotencyRecord;
    } catch {
      return null;
    }
  }

  private async writeIdempotency(record: IdempotencyRecord) {
    await mkdir(this.paths.idempotency, { recursive: true });
    await writeAtomic(join(this.paths.idempotency, `${this.keyName(record.key)}.json`), `${JSON.stringify(record)}\n`);
  }

  private async purgeIdempotency(now = Date.now()) {
    let names: string[] = [];
    try {
      names = await readdir(this.paths.idempotency);
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.endsWith('.json') || name.startsWith('.')) continue;
      const path = join(this.paths.idempotency, name);
      try {
        const record = JSON.parse(await readFile(path, 'utf8')) as { createdAt?: string };
        const stamp = Date.parse(record.createdAt ?? '');
        if (!Number.isFinite(stamp) || now - stamp > SUBMISSION_TTL_MS) await rm(path, { force: true });
      } catch {
        await rm(path, { force: true });
      }
    }
  }
}

const WORKER_ENV = [
  'PATH',
  'HOME',
  'LANG',
  'TZ',
  'TMPDIR',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'TYPESAFE_API_KEY',
  'AUTOJEV_URL',
  'AUTOJEV_API_KEY',
  'ODDS_SOURCE',
  'PARLAY_OFFLINE',
  'PARLAY_OFFLINE_ESPN',
  'PARLAY_OFFLINE_WEATHER',
  'PARLAY_WEATHER_FIXTURE',
  'PARLAY_MARKET_OPEN',
  'ODDS_CACHE',
  'ODDS_CACHE_HOURS',
  'ODDS_CACHE_DIR',
  'ESPN_CACHE_DIR',
  'QUOTA_LOG',
  'QUOTA_LOG_PATH',
  // The e2e server stretches the fake engine so Cancel can land inside the run.
  'PARLAY_FAKE_MS',
] as const;

function workerEnv(dataRoot: string, engine: 'real' | 'fake') {
  const env: NodeJS.ProcessEnv = {};
  for (const name of WORKER_ENV) {
    const value = envRaw(name);
    if (value !== undefined) env[name] = value;
  }
  env.PARLAY_DATA_ROOT = dataRoot;
  env.PARLAY_ENGINE = engine;
  // The forked worker must not open the review database. The supervisor ingests after it exits.
  env.PARLAY_REVIEW_DB = '0';
  return env;
}
