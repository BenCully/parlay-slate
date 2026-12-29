// Offline diagnostics: one command that says what is broken before a long
// run (R26). Default mode makes no network calls and prints no secret values
// (env presence only). `--network` opts into ONE bounded ESPN read.
// Exit code is non-zero only on hard failures: an unwritable data-root
// directory, or a corrupt runs/last-run.json. Everything else is ok/warn/fail
// reporting. The size section is preview-only; doctor never deletes anything.
//
// run: npm run doctor [--json] [--network] [--root <dir>]
import type { Dirent } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENV_REGISTRY, envSnapshot } from '../core/env.js';
import { assertNetworkAllowed } from '../core/network.js';
import { loadSavedSlate } from '../shared/legacy.js';
import { easternDay } from '../shared/time.js';
import { isDirectRun } from './entry.js';

export type DoctorStatus = 'ok' | 'warn' | 'fail';
export type DoctorCheck = { name: string; status: DoctorStatus; detail: string; hard?: boolean };

export type LockState = 'absent' | 'live' | 'stale-dead' | 'stale-age' | 'malformed' | 'grace';
export type LockClass = { state: LockState; detail: string };

export type SizeEntry = {
  name: string;
  exists: boolean;
  files: number;
  bytes: number;
  oldest: string | null;
  newest: string | null;
};

export type DoctorReport = {
  ok: boolean;
  hardFailures: string[];
  checks: DoctorCheck[];
  node: { version: string; engines: string; nvmrc: string; status: DoctorStatus; detail: string };
  env: Record<string, 'present' | 'missing'>;
  settings: {
    file: string;
    present: boolean;
    malformedLines: number[];
    unknownKeys: string[];
    status: DoctorStatus;
    detail: string;
  };
  lock: LockClass & { present: boolean };
  saves: { lastRun: 'ok' | 'missing' | 'corrupt'; corrupt: { file: string; detail: string }[] };
  snapshots: { day: string; model: string; file: string }[];
  oddsDays: { day: string; source: string; files: number }[];
  sizes: SizeEntry[];
  oldestArchive: { file: string; at: string } | null;
  gradesPending: number | null;
  network: { status: number | null; ms: number; detail: string } | null;
};

const STALE_MS = 12 * 60 * 60 * 1000;
const MALFORMED_GRACE_MS = 2_000;
const NETWORK_TIMEOUT_MS = 5_000;
const ESPN_SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';

// Env names doctor reports on. Presence only; values and lengths never print.
// Local loopback mode needs none of these: the CLI reads free books + ESPN,
// and a Jev or Tail-Jev run needs only its own model's entries.
const ENV_GROUPS: { group: string; note: string; names: string[] }[] = [
  { group: 'jev', note: 'model=jev', names: ['TYPESAFE_API_KEY'] },
  { group: 'tail-jev', note: 'model=tail-jev', names: ['AUTOJEV_URL', 'AUTOJEV_API_KEY'] },
  {
    group: 'hosted web',
    note: 'only when PARLAY_PUBLIC_HOST is set; loopback needs none',
    names: [
      'PARLAY_PUBLIC_HOST',
      'PARLAY_ACCOUNT_EMAIL',
      'COGNITO_DOMAIN',
      'COGNITO_CLIENT_ID',
      'COGNITO_CLIENT_SECRET',
      'COGNITO_REDIRECT_URI',
    ],
  },
];

function present(env: Record<string, string | undefined>, name: string) {
  return Boolean(env[name]?.trim());
}

export function checkNodeVersion(version: string, engines: string, nvmrc: string): DoctorReport['node'] {
  const major = Number(/^v?(\d+)/.exec(version.trim())?.[1] ?? NaN);
  const floor = Number(/(\d+)/.exec(engines)?.[1] ?? NaN) || 26;
  const wanted = Number(/(\d+)/.exec(nvmrc)?.[1] ?? NaN);
  const base = `node ${version} (engines ${engines || `>=${floor}`}, .nvmrc ${nvmrc.trim() || '?'})`;
  if (!Number.isFinite(major) || major < floor) {
    return {
      version,
      engines,
      nvmrc: nvmrc.trim(),
      status: 'fail',
      detail: `${base}: below the engines floor; run nvm use`,
    };
  }
  if (Number.isFinite(wanted) && major !== wanted) {
    return { version, engines, nvmrc: nvmrc.trim(), status: 'warn', detail: `${base}: major differs from .nvmrc` };
  }
  return { version, engines, nvmrc: nvmrc.trim(), status: 'ok', detail: `${base}: ok` };
}

/**
 * Pure lock classifier mirroring `scripts/lock.ts` (takeover rules): a dead
 * pid, a start over 12h old, or a pid-less file older than the 2s grace is
 * takeover-eligible; a live pid inside 12h is held. lock.ts exports no
 * classifier (importing it would acquire/release), and its reused-pid `ps`
 * check needs a subprocess, so doctor reports the pid rules only.
 */
export function classifyLock(
  text: string | null,
  options: { ageMs: number; pidAlive?: (pid: number) => boolean; now?: number },
): LockClass {
  if (text === null) return { state: 'absent', detail: 'no runs/slate.lock' };
  const now = options.now ?? Date.now();
  const [pidLine, startedLine] = text.split('\n');
  const pidNumber = Number(pidLine);
  const pid = Number.isInteger(pidNumber) && pidNumber > 0 ? pidNumber : null;
  const started = Date.parse(startedLine ?? '');
  const alive = options.pidAlive ?? pidAliveDefault;
  if (pid === null) {
    if (options.ageMs > MALFORMED_GRACE_MS) {
      return {
        state: 'malformed',
        detail: 'lock has no pid and is past the 2s write grace; the next start takes it over',
      };
    }
    return { state: 'grace', detail: 'lock has no pid yet; a writer may still be finishing it (2s grace)' };
  }
  if (Number.isFinite(started) && now - started > STALE_MS) {
    return { state: 'stale-age', detail: `lock pid ${pid} started over 12h ago; the next start takes it over` };
  }
  if (!alive(pid)) {
    return { state: 'stale-dead', detail: `lock pid ${pid} is not running; the next start takes it over` };
  }
  return { state: 'live', detail: `lock held by pid ${pid}` };
}

function pidAliveDefault(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    return code === 'EPERM';
  }
}

export function parseEnvSettingsText(text: string): { entries: Map<string, string>; malformedLines: number[] } {
  const entries = new Map<string, string>();
  const malformedLines: number[] = [];
  const lines = text.split('\n');
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match?.[1]) {
      malformedLines.push(index + 1);
      continue;
    }
    entries.set(match[1], match[2] ?? '');
  }
  return { entries, malformedLines };
}

function settingsStatus(
  text: string | null,
  parsed: { entries: Map<string, string>; malformedLines: number[] },
): DoctorReport['settings'] {
  const known: Set<string> = new Set(ENV_REGISTRY.map((entry) => entry.name));
  const unknownKeys = [...parsed.entries.keys()].filter((key) => !known.has(key)).sort();
  const problems: string[] = [];
  if (parsed.malformedLines.length)
    problems.push(`malformed line${parsed.malformedLines.length === 1 ? '' : 's'} ${parsed.malformedLines.join(', ')}`);
  if (unknownKeys.length) problems.push(`unknown key${unknownKeys.length === 1 ? '' : 's'} ${unknownKeys.join(', ')}`);
  for (const name of ['ODDS_CACHE_HOURS', 'ODDS_HISTORY_DAYS', 'STALE_HOURS']) {
    const raw = parsed.entries.get(name);
    if (raw?.trim() && !(Number.isFinite(Number(raw)) && Number(raw) >= 0)) {
      problems.push(`${name} is not a non-negative number`);
    }
  }
  const status: DoctorStatus =
    parsed.malformedLines.length || problems.some((problem) => problem.includes('is not a non-negative number'))
      ? 'fail'
      : problems.length
        ? 'warn'
        : 'ok';
  return {
    file: '.env.settings',
    present: text !== null,
    malformedLines: parsed.malformedLines,
    unknownKeys,
    status,
    detail:
      text === null
        ? 'no .env.settings; defaults apply'
        : problems.length
          ? problems.join('; ')
          : 'parses; keys are registered settings',
  };
}

/** Count `pending` outcome strings anywhere in a grades value (defensive: SG's grades shape may vary). */
export function countPendingGrades(value: unknown): number {
  if (typeof value === 'string') return value === 'pending' ? 1 : 0;
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + countPendingGrades(item), 0);
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).reduce<number>(
      (sum, item) => sum + countPendingGrades(item),
      0,
    );
  }
  return 0;
}

async function walkSize(dir: string): Promise<SizeEntry> {
  let files = 0;
  let bytes = 0;
  let oldestMs = Infinity;
  let newestMs = -Infinity;
  async function visit(path: string) {
    let entries: Dirent[];
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) {
        await visit(child);
      } else if (entry.isFile()) {
        try {
          const info = await stat(child);
          files += 1;
          bytes += info.size;
          if (info.mtimeMs < oldestMs) oldestMs = info.mtimeMs;
          if (info.mtimeMs > newestMs) newestMs = info.mtimeMs;
        } catch {
          // An unreadable file still counts as present in its parent listing.
        }
      }
    }
  }
  try {
    await stat(dir);
  } catch {
    return { name: dir, exists: false, files: 0, bytes: 0, oldest: null, newest: null };
  }
  await visit(dir);
  return {
    name: dir,
    exists: true,
    files,
    bytes,
    oldest: Number.isFinite(oldestMs) ? new Date(oldestMs).toISOString() : null,
    newest: Number.isFinite(newestMs) ? new Date(newestMs).toISOString() : null,
  };
}

async function oldestIn(dir: string): Promise<{ file: string; at: string } | null> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return null;
  }
  let best: { file: string; at: string; ms: number } | null = null;
  for (const name of names) {
    try {
      const info = await stat(join(dir, name));
      if (!info.isFile()) continue;
      if (!best || info.mtimeMs < best.ms)
        best = { file: name, at: new Date(info.mtimeMs).toISOString(), ms: info.mtimeMs };
    } catch {
      // Skip unreadable entries.
    }
  }
  return best ? { file: best.file, at: best.at } : null;
}

async function probeWritable(dir: string): Promise<{ ok: boolean; detail: string }> {
  const probe = join(dir, '.doctor-probe.tmp');
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(probe, 'ok\n');
    await rm(probe, { force: true });
    return { ok: true, detail: 'exists and writable' };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'error';
    return { ok: false, detail: `not writable (${code})` };
  }
}

async function loadSave(path: string): Promise<{ state: 'ok' | 'missing' | 'corrupt'; detail: string }> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'missing', detail: 'no save yet' };
    return { state: 'corrupt', detail: 'unreadable' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { state: 'corrupt', detail: 'not valid JSON' };
  }
  const loaded = loadSavedSlate(parsed);
  return loaded.ok ? { state: 'ok', detail: 'valid' } : { state: 'corrupt', detail: loaded.message };
}

function snapshotPair(file: string, parsed: unknown): { day: string; model: string } {
  const match = /^(\d{4}-\d{2}-\d{2})-(jev|tail-jev|autojev)\.json$/.exec(file);
  const record = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  const modelRaw = typeof record.model === 'string' ? record.model : match?.[2];
  const model = modelRaw === 'autojev' ? 'tail-jev' : (modelRaw ?? 'unknown');
  let day = match?.[1] ?? '';
  if (!day && typeof record.oddsDay === 'string') day = record.oddsDay;
  if (!day && typeof record.savedAt === 'string') day = easternDay(record.savedAt);
  return { day: day || 'unknown-day', model };
}

export type DoctorOptions = {
  root?: string;
  env?: Record<string, string | undefined>;
  network?: boolean;
  fetchFn?: typeof fetch;
  now?: number;
};

export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  const env = options.env ?? envSnapshot();
  const configuredRoot = options.root ?? env.PARLAY_DATA_ROOT?.trim();
  const root = resolve(configuredRoot?.trim() ? configuredRoot : process.cwd());
  const now = options.now ?? Date.now();
  const checks: DoctorCheck[] = [];

  const runsDir = join(root, 'runs');
  const snapshotsDir = join(root, 'snapshots');
  const oddsCacheDir = env.ODDS_CACHE_DIR?.trim() ? resolve(env.ODDS_CACHE_DIR.trim()) : join(root, 'odds-cache');
  const espnCacheDir = env.ESPN_CACHE_DIR?.trim() ? resolve(env.ESPN_CACHE_DIR.trim()) : join(root, 'espn-cache');
  const paths = { runs: runsDir, snapshots: snapshotsDir, 'odds-cache': oddsCacheDir, 'espn-cache': espnCacheDir };

  // Node vs engines/.nvmrc (repo files, read relative to this script).
  let engines = '>=26';
  let nvmrc = '26';
  try {
    const pkg = JSON.parse(await readFile(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as {
      engines?: { node?: string };
    };
    engines = pkg.engines?.node ?? engines;
  } catch {
    /* keep the documented floor */
  }
  try {
    nvmrc = await readFile(fileURLToPath(new URL('../.nvmrc', import.meta.url)), 'utf8');
  } catch {
    /* keep the documented floor */
  }
  const node = checkNodeVersion(process.version, engines, nvmrc);
  checks.push({ name: 'node', status: node.status, detail: node.detail });

  // Env presence only.
  const envReport: Record<string, 'present' | 'missing'> = {};
  for (const group of ENV_GROUPS) {
    for (const name of group.names) envReport[name] = present(env, name) ? 'present' : 'missing';
  }
  const missingLines = ENV_GROUPS.map((group) => {
    const missing = group.names.filter((name) => envReport[name] === 'missing');
    const held = group.names.filter((name) => envReport[name] === 'present');
    const parts = [
      ...(held.length ? [`present ${held.join(', ')}`] : []),
      ...(missing.length ? [`missing ${missing.join(', ')}`] : []),
    ];
    return `${group.group} (${group.note}): ${parts.join('; ')}`;
  });
  checks.push({
    name: 'env keys present/missing (values never shown)',
    status: envReport.TYPESAFE_API_KEY === 'present' ? 'ok' : 'warn',
    detail: missingLines.join(' · '),
  });

  // .env.settings at the data root. Presence-only keys above come from the
  // loaded env; this reports parse problems by line/key. With an explicit
  // root only that root is read, so a temp-root diagnostic stays hermetic.
  let settingsText: string | null = null;
  const settingsCandidates = options.root
    ? [join(root, '.env.settings')]
    : [join(root, '.env.settings'), join(process.cwd(), '.env.settings')];
  for (const candidate of settingsCandidates) {
    try {
      settingsText = await readFile(candidate, 'utf8');
      break;
    } catch {
      /* try the next location */
    }
  }
  const settings = settingsStatus(settingsText, parseEnvSettingsText(settingsText ?? ''));
  checks.push({ name: '.env.settings', status: settings.status, detail: settings.detail });

  // Data-root dirs: create if needed, write-probe, clean up. Unwritable = hard.
  for (const [name, dir] of Object.entries(paths)) {
    const probe = await probeWritable(dir);
    checks.push({
      name: `data dir ${name} (${dir})`,
      status: probe.ok ? 'ok' : 'fail',
      detail: probe.detail,
      ...(probe.ok ? {} : { hard: true }),
    });
  }

  // Lock classification (read-only; never acquires or removes it).
  let lockText: string | null = null;
  let lockAgeMs = 0;
  try {
    const info = await stat(join(runsDir, 'slate.lock'));
    lockAgeMs = Date.now() - info.mtimeMs;
    lockText = await readFile(join(runsDir, 'slate.lock'), 'utf8');
  } catch {
    lockText = null;
  }
  const lockClass = classifyLock(lockText, { ageMs: lockAgeMs, now });
  const lock: DoctorReport['lock'] = { ...lockClass, present: lockText !== null };
  checks.push({
    name: 'runs/slate.lock',
    status: lock.state === 'live' ? 'warn' : lock.state === 'absent' ? 'ok' : 'warn',
    detail: `${lockClass.detail} (classifier mirrors scripts/lock.ts takeover rules)`,
  });

  // Saved slates via the shared legacy loader. Corrupt files are named, never fatal here.
  const lastRun = await loadSave(join(runsDir, 'last-run.json'));
  const corrupt: { file: string; detail: string }[] = [];
  if (lastRun.state === 'corrupt') corrupt.push({ file: 'runs/last-run.json', detail: lastRun.detail });
  const snapshots: DoctorReport['snapshots'] = [];
  let snapshotNames: string[] = [];
  try {
    snapshotNames = (await readdir(snapshotsDir)).filter((name) => name.endsWith('.json')).sort();
  } catch {
    /* missing dir already reported above */
  }
  for (const name of snapshotNames) {
    const loaded = await loadSave(join(snapshotsDir, name));
    if (loaded.state === 'corrupt') {
      corrupt.push({ file: `snapshots/${name}`, detail: loaded.detail });
      continue;
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(await readFile(join(snapshotsDir, name), 'utf8')) as unknown;
    } catch {
      /* pair falls back to the filename */
    }
    const pair = snapshotPair(name, parsed);
    snapshots.push({ ...pair, file: name });
  }
  checks.push({
    name: 'saved slates (runs/last-run.json, snapshots/*.json)',
    status:
      lastRun.state === 'corrupt'
        ? 'fail'
        : corrupt.length
          ? 'warn'
          : snapshots.length || lastRun.state === 'ok'
            ? 'ok'
            : 'warn',
    detail:
      lastRun.state === 'corrupt'
        ? `runs/last-run.json is corrupt: ${lastRun.detail}`
        : corrupt.length
          ? `corrupt: ${corrupt.map((entry) => entry.file).join(', ')}`
          : lastRun.state === 'missing' && !snapshots.length
            ? 'no saves yet'
            : `last-run ${lastRun.state}; ${snapshots.length} snapshot${snapshots.length === 1 ? '' : 's'} valid`,
    ...(lastRun.state === 'corrupt' ? { hard: true } : {}),
  });

  // Odds-cache days (own scan of the doctor paths; does not import cache internals).
  const oddsDaysMap = new Map<string, { day: string; source: string; files: number }>();
  let oddsNames: string[] = [];
  try {
    oddsNames = (await readdir(oddsCacheDir)).filter((name) => name.endsWith('.json'));
  } catch {
    /* reported above */
  }
  for (const name of oddsNames) {
    try {
      const record = JSON.parse(await readFile(join(oddsCacheDir, name), 'utf8')) as {
        savedAt?: unknown;
        source?: unknown;
      };
      const day = typeof record.savedAt === 'string' ? easternDay(record.savedAt) : '';
      if (!day) continue;
      const source = typeof record.source === 'string' && record.source ? record.source : 'the-odds-api';
      const key = `${day}\n${source}`;
      const current = oddsDaysMap.get(key) ?? { day, source, files: 0 };
      current.files += 1;
      oddsDaysMap.set(key, current);
    } catch {
      corrupt.push({ file: `odds-cache/${name}`, detail: 'not valid JSON' });
    }
  }
  const oddsDays = [...oddsDaysMap.values()].sort(
    (a, b) => b.day.localeCompare(a.day) || a.source.localeCompare(b.source),
  );

  // Sizes + retention preview (nothing is deleted).
  const sizes: SizeEntry[] = [];
  for (const [name, dir] of Object.entries(paths)) {
    const entry = await walkSize(dir);
    sizes.push({ ...entry, name });
  }
  const oldestArchive = await oldestIn(join(snapshotsDir, 'archive'));
  let gradesPending: number | null = null;
  const gradesDir = join(root, 'grades');
  try {
    const gradeNames = (await readdir(gradesDir)).filter((name) => name.endsWith('.json'));
    gradesPending = 0;
    for (const name of gradeNames) {
      try {
        gradesPending += countPendingGrades(JSON.parse(await readFile(join(gradesDir, name), 'utf8')) as unknown);
      } catch {
        /* an unreadable grade file adds no pending count */
      }
    }
  } catch {
    gradesPending = null;
  }
  checks.push({
    name: 'sizes (preview only, nothing deleted)',
    status: 'ok',
    detail: sizes
      .map((entry) => `${entry.name}: ${entry.files} files, ${entry.bytes} bytes`)
      .concat(
        oldestArchive ? [`oldest archive ${oldestArchive.file} (${oldestArchive.at})`] : ['no snapshots/archive yet'],
        gradesPending === null ? ['grades/ absent'] : [`grades pending: ${gradesPending}`],
      )
      .join('; '),
  });

  // Optional single bounded network read. Default off; status + ms only.
  let network: DoctorReport['network'] = null;
  if (options.network) {
    const startedAt = Date.now();
    try {
      assertNetworkAllowed('espn');
      const fetchFn = options.fetchFn ?? globalThis.fetch;
      const res = await fetchFn(ESPN_SCOREBOARD, {
        signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
        redirect: 'error',
      });
      await res.body?.cancel().catch(() => undefined);
      const ms = Date.now() - startedAt;
      network = { status: res.status, ms, detail: `ESPN scoreboard answered ${res.status} in ${ms}ms` };
      checks.push({ name: 'network (ESPN, opt-in)', status: res.ok ? 'ok' : 'warn', detail: network.detail });
    } catch {
      const ms = Date.now() - startedAt;
      network = {
        status: null,
        ms,
        detail: `ESPN scoreboard did not answer within ${NETWORK_TIMEOUT_MS}ms or was blocked`,
      };
      checks.push({ name: 'network (ESPN, opt-in)', status: 'warn', detail: network.detail });
    }
  }

  const hardFailures = checks.filter((check) => check.hard).map((check) => check.name);
  return {
    ok: hardFailures.length === 0,
    hardFailures,
    checks,
    node,
    env: envReport,
    settings,
    lock,
    saves: { lastRun: lastRun.state, corrupt },
    snapshots,
    oddsDays,
    sizes,
    oldestArchive,
    gradesPending,
    network,
  };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = ['Parlay Slate doctor (offline by default)', ''];
  for (const check of report.checks) {
    lines.push(`[${check.status}] ${check.name}: ${check.detail}${check.hard ? ' (hard failure)' : ''}`);
  }
  lines.push('');
  lines.push('Replay pairs:');
  if (report.snapshots.length) {
    for (const snap of report.snapshots) lines.push(`  snapshot ${snap.day} ${snap.model} (${snap.file})`);
  } else {
    lines.push('  snapshots: none');
  }
  if (report.oddsDays.length) {
    for (const entry of report.oddsDays)
      lines.push(`  odds saved ${entry.day} source=${entry.source} (${entry.files} files)`);
  } else {
    lines.push('  odds days: none');
  }
  lines.push('');
  lines.push('Sizes are a preview only; doctor deletes nothing. Pruning is manual (see the user manual).');
  lines.push(report.ok ? 'Doctor: no hard failures.' : `Doctor: hard failures in ${report.hardFailures.join(', ')}.`);
  return lines.join('\n');
}

export function parseDoctorArgs(argv: string[]): { json: boolean; network: boolean; root?: string } {
  const out: { json: boolean; network: boolean; root?: string } = { json: false, network: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--json') out.json = true;
    else if (arg === '--network') out.network = true;
    else if (arg === '--root' && argv[i + 1]) {
      out.root = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--root=')) out.root = arg.slice('--root='.length);
  }
  return out;
}

if (isDirectRun(import.meta.url)) {
  const args = parseDoctorArgs(process.argv.slice(2));
  const report = await runDoctor({ network: args.network, root: args.root });
  console.log(args.json ? JSON.stringify(report, null, 2) : formatDoctorReport(report));
  process.exitCode = report.ok ? 0 : 1;
}
