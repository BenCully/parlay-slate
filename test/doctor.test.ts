import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { normalizeBetMgm } from '../odds/betmgm.js';
import { normalizeCaesars } from '../odds/caesars.js';
import { normalizeDraftKings } from '../odds/draftkings.js';
import { fanduelSlate } from '../odds/fanduel/index.js';
import { fetchJson, setCaptureDir } from '../odds/http.js';
import { keyDiff, sanitizeCapture } from '../scripts/capture.js';
import {
  classifyLock,
  countPendingGrades,
  parseDoctorArgs,
  parseEnvSettingsText,
  runDoctor,
} from '../scripts/doctor.js';

const execFileAsync = promisify(execFile);
const root = new URL('..', import.meta.url).pathname;
const same = (name: string) => name;

async function tempRoot(t: { after: (fn: () => Promise<void>) => void }) {
  const dir = await mkdtemp(join(tmpdir(), 'parlay-doctor-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function fixtureJson(name: string) {
  return JSON.parse(await readFile(join(root, 'test/fixtures/books', name), 'utf8')) as Record<string, unknown>;
}

type Ev = ReturnType<typeof normalizeDraftKings>[number];

function marketOf(event: Ev, key: string) {
  return event.bookmakers[0]?.markets.find((market) => market.key === key);
}

function assertShape(event: Ev, label: string) {
  assert.ok(event.home_team && event.away_team && event.home_team !== event.away_team, `${label}: two teams`);
  const h2h = marketOf(event, 'h2h');
  assert.ok((h2h?.outcomes.length ?? 0) >= 2, `${label}: h2h paired`);
  for (const key of ['h2h', 'spreads', 'totals']) {
    const market = marketOf(event, key);
    assert.ok(market, `${label}: ${key} market present`);
    assert.notEqual(market.outcomes.length, 1, `${label}: ${key} is never a single outcome`);
    for (const outcome of market.outcomes) {
      assert.ok(Number.isFinite(outcome.price) && Math.abs(outcome.price) >= 100, `${label}: ${key} finite price`);
      if (outcome.point != null) assert.ok(Number.isFinite(outcome.point), `${label}: ${key} finite point`);
    }
  }
  assert.equal(marketOf(event, 'spreads')?.outcomes.length, 2, `${label}: spreads paired`);
  assert.equal(marketOf(event, 'totals')?.outcomes.length, 2, `${label}: totals paired`);
}

test('doctor runs offline in a temp data root and reports missing keys without values (R26)', async (t) => {
  const dir = await tempRoot(t);
  const report = await runDoctor({ root: dir, env: {} });
  assert.equal(report.ok, true);
  assert.deepEqual(report.hardFailures, []);
  assert.equal(report.env.TYPESAFE_API_KEY, 'missing');
  assert.equal(report.env.AUTOJEV_URL, 'missing');
  assert.equal(report.env.PARLAY_PUBLIC_HOST, 'missing');
  assert.equal(report.lock.state, 'absent');
  assert.equal(report.saves.lastRun, 'missing');
  assert.equal(report.gradesPending, null);
  assert.equal(report.network, null);
  const envCheck = report.checks.find((check) => check.name.startsWith('env keys'));
  assert.equal(envCheck?.status, 'warn');
  assert.match(envCheck?.detail ?? '', /TYPESAFE_API_KEY/);
  assert.match(envCheck?.detail ?? '', /loopback needs none/);

  const secret = 'doctor-secret-value-12345';
  const withKey = await runDoctor({ root: dir, env: { TYPESAFE_API_KEY: secret } });
  assert.equal(withKey.env.TYPESAFE_API_KEY, 'present');
  assert.equal(JSON.stringify(withKey).includes(secret), false, 'a present key value never appears in the report');
});

test('doctor names a corrupt last-run as a hard failure and corrupt snapshots by name (R26)', async (t) => {
  const dir = await tempRoot(t);
  await mkdir(join(dir, 'runs'), { recursive: true });
  await mkdir(join(dir, 'snapshots'), { recursive: true });
  await writeFile(join(dir, 'runs/last-run.json'), '{not json');
  await writeFile(join(dir, 'snapshots/2026-11-15-jev.json'), JSON.stringify({ hello: 1 }));
  const report = await runDoctor({ root: dir, env: {} });
  assert.equal(report.ok, false);
  assert.equal(report.saves.lastRun, 'corrupt');
  assert.ok(report.saves.corrupt.some((entry) => entry.file === 'runs/last-run.json'));
  assert.ok(report.saves.corrupt.some((entry) => entry.file === 'snapshots/2026-11-15-jev.json'));
  assert.deepEqual(report.snapshots, []);
});

test('doctor treats an unwritable data root as a hard failure (R26)', async (t) => {
  const dir = await tempRoot(t);
  const fileRoot = join(dir, 'not-a-directory');
  await writeFile(fileRoot, 'x');
  const report = await runDoctor({ root: fileRoot, env: {} });
  assert.equal(report.ok, false);
  assert.ok(report.checks.some((check) => check.hard && check.status === 'fail'));
});

test('doctor lock classifier mirrors scripts/lock.ts takeover rules (R26)', async (t) => {
  const now = Date.parse('2026-11-20T12:00:00Z');
  assert.equal(classifyLock(null, { ageMs: 0, now }).state, 'absent');
  assert.equal(classifyLock('', { ageMs: 60_000, now }).state, 'malformed');
  assert.equal(classifyLock('garbage\n', { ageMs: 500, now }).state, 'grace');
  assert.equal(
    classifyLock(`${process.pid}\n2026-11-20T11:00:00Z\n`, { ageMs: 0, now, pidAlive: () => true }).state,
    'live',
  );
  assert.equal(
    classifyLock(`424242\n2026-11-20T11:00:00Z\n`, { ageMs: 0, now, pidAlive: () => false }).state,
    'stale-dead',
  );
  assert.equal(
    classifyLock(`424242\n2026-11-19T11:00:00Z\n`, { ageMs: 0, now, pidAlive: () => true }).state,
    'stale-age',
  );

  const dir = await tempRoot(t);
  await mkdir(join(dir, 'runs'), { recursive: true });
  const lockPath = join(dir, 'runs/slate.lock');
  await writeFile(lockPath, 'garbage-no-pid\n');
  const old = new Date(Date.now() - 60_000);
  await utimes(lockPath, old, old);
  const report = await runDoctor({ root: dir, env: {} });
  assert.equal(report.lock.state, 'malformed');
  assert.equal(report.ok, true, 'a takeover-eligible lock is reported, not a hard failure');
});

test('doctor parses .env.settings by line and registry keys (R26)', async (t) => {
  const parsed = parseEnvSettingsText('# comment\nODDS_CACHE_HOURS=168\nBADLINE\n');
  assert.equal(parsed.entries.get('ODDS_CACHE_HOURS'), '168');
  assert.deepEqual(parsed.malformedLines, [3]);

  const dir = await tempRoot(t);
  await writeFile(join(dir, '.env.settings'), 'ODDS_CACHE_HOURS=abc\nBADLINE\nNOPE_KEY=1\n');
  const report = await runDoctor({ root: dir, env: {} });
  assert.equal(report.settings.status, 'fail');
  assert.deepEqual(report.settings.malformedLines, [2]);
  assert.deepEqual(report.settings.unknownKeys, ['NOPE_KEY']);
});

test('doctor size report counts files and bytes, names the oldest archive, counts pending grades (R26)', async (t) => {
  const dir = await tempRoot(t);
  await mkdir(join(dir, 'runs'), { recursive: true });
  await mkdir(join(dir, 'snapshots/archive'), { recursive: true });
  await mkdir(join(dir, 'grades'), { recursive: true });
  await writeFile(
    join(dir, 'runs/last-run.json'),
    JSON.stringify({ savedAt: '2026-11-20T12:00:00Z', title: 'x', groups: [] }),
  );
  await writeFile(join(dir, 'snapshots/archive/2026-11-01-jev-2026-11-01T00:00:00Z.json'), '12345');
  const old = new Date('2026-11-01T00:00:00Z');
  await utimes(join(dir, 'snapshots/archive/2026-11-01-jev-2026-11-01T00:00:00Z.json'), old, old);
  await writeFile(
    join(dir, 'grades/2026-11-15-jev.json'),
    JSON.stringify({ picks: [{ result: 'pending' }, { result: 'win' }] }),
  );

  const report = await runDoctor({ root: dir, env: {} });
  const runs = report.sizes.find((entry) => entry.name === 'runs');
  assert.ok(runs && runs.files >= 1 && runs.bytes > 0, 'runs counted with bytes');
  assert.equal(report.oldestArchive?.file, '2026-11-01-jev-2026-11-01T00:00:00Z.json');
  assert.equal(report.gradesPending, 1);
  assert.equal(countPendingGrades({ a: ['pending', { b: 'lost' }] }), 1);
});

test('doctor lists snapshot day/model pairs and odds-cache days (R26)', async (t) => {
  const dir = await tempRoot(t);
  await mkdir(join(dir, 'snapshots'), { recursive: true });
  await mkdir(join(dir, 'odds-cache'), { recursive: true });
  await writeFile(
    join(dir, 'snapshots/2026-11-15-jev.json'),
    JSON.stringify({ savedAt: '2026-11-15T17:00:00Z', title: 'x', groups: [], model: 'jev' }),
  );
  await writeFile(
    join(dir, 'odds-cache/fanduel-abc.json'),
    JSON.stringify({
      savedAt: '2026-11-15T17:00:00Z',
      source: 'fanduel',
      request: '/v4/sports/soccer_epl/odds?x=1',
      body: [],
    }),
  );
  const report = await runDoctor({ root: dir, env: {} });
  assert.deepEqual(report.snapshots, [{ day: '2026-11-15', model: 'jev', file: '2026-11-15-jev.json' }]);
  assert.deepEqual(report.oddsDays, [{ day: '2026-11-15', source: 'fanduel', files: 1 }]);
});

test('doctor network check is one bounded opt-in ESPN read (R26)', async (t) => {
  const dir = await tempRoot(t);
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    return { status: 200, ok: true, body: null };
  }) as unknown as typeof fetch;
  const off = await runDoctor({ root: dir, env: {}, fetchFn });
  assert.equal(off.network, null);
  assert.equal(calls, 0);
  const on = await runDoctor({ root: dir, env: {}, network: true, fetchFn });
  assert.equal(calls, 1);
  assert.equal(on.network?.status, 200);
});

test('doctor CLI exits 0 clean and 1 on a corrupt last-run, with --json (R26)', async (t) => {
  const dir = await tempRoot(t);
  const runCli = async (rootDir: string) => {
    try {
      const { stdout } = await execFileAsync(
        process.execPath,
        ['--import', 'tsx', 'scripts/doctor.ts', '--json', '--root', rootDir],
        {
          cwd: root,
          timeout: 60_000,
        },
      );
      return { code: 0, stdout };
    } catch (error) {
      const failure = error as { code?: number; stdout?: string };
      return { code: failure.code ?? 1, stdout: failure.stdout ?? '' };
    }
  };
  const clean = await runCli(dir);
  assert.equal(clean.code, 0);
  assert.equal((JSON.parse(clean.stdout) as { ok: boolean }).ok, true);

  await mkdir(join(dir, 'runs'), { recursive: true });
  await writeFile(join(dir, 'runs/last-run.json'), '{broken');
  const corrupt = await runCli(dir);
  assert.equal(corrupt.code, 1);
  assert.equal((JSON.parse(corrupt.stdout) as { ok: boolean }).ok, false);
  assert.deepEqual(parseDoctorArgs(['--json', '--network', '--root', '/tmp/x']), {
    json: true,
    network: true,
    root: '/tmp/x',
  });
});

test('capture sanitizer drops secrets, urls, headers, and trims events (R26)', () => {
  const dirty = {
    token: 'dirty-token-1',
    accessId: 'dirty-access-1',
    session: { id: 'dirty-session' },
    cookie: 'dirty-cookie=1',
    authorization: 'Bearer dirty-bearer',
    headers: { 'x-secret': 'dirty-header' },
    account: { id: 'dirty-account-1', name: 'Someone' },
    link: 'https://example.com/path?apiKey=dirtykey123',
    note: 'prefix apiKey=dirtykey123 suffix',
    nested: { publicAccessId: 'dirty-access-2', keep: 'yes' },
    events: [
      { id: '1', url: 'https://example.com/img?token=dirty9', price: -110 },
      { id: '2', price: 120 },
      { id: '3', price: -105 },
      { id: '4-dirty-extra', price: 999 },
    ],
  };
  const clean = sanitizeCapture(dirty) as Record<string, unknown>;
  const text = JSON.stringify(clean);
  for (const secret of [
    'dirty-token-1',
    'dirty-access-1',
    'dirty-access-2',
    'dirty-session',
    'dirty-cookie',
    'dirty-bearer',
    'dirty-header',
    'dirty-account-1',
    'dirtykey123',
    'dirty9',
    '4-dirty-extra',
    'example.com',
  ]) {
    assert.equal(text.includes(secret), false, `secret survives: ${secret}`);
  }
  assert.equal((clean.events as unknown[]).length, 3);
  assert.equal((clean.nested as Record<string, unknown>).keep, 'yes');
  assert.equal('token' in clean, false);
  assert.equal('link' in clean, false);

  const diff = keyDiff({ a: 1, gone: 2 }, { a: 1, fresh: 3 });
  assert.deepEqual(diff, { added: ['fresh'], removed: ['gone'] });
});

test('capture hook writes the raw body before parse when enabled (R26)', async (t) => {
  const dir = await tempRoot(t);
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ ok: 1 });
  setCaptureDir(dir);
  try {
    const body = await fetchJson('https://sportsbook.example.invalid/api/layout?sport=soccer_epl', {}, 'FanDuel');
    assert.deepEqual(body, { ok: 1 });
  } finally {
    setCaptureDir(null);
    globalThis.fetch = original;
  }
  const { readdir: list } = await import('node:fs/promises');
  const names = await list(dir);
  assert.equal(names.length, 1);
  assert.match(names[0] ?? '', /^fanduel-sport-slate-/);
  assert.equal(await readFile(join(dir, names[0] ?? ''), 'utf8'), '{"ok":1}\n');
});

test('book fixtures normalize with paired spreads and totals (R26)', async () => {
  const dk = await fixtureJson('draftkings-americanfootball_nfl-slate.json');
  const dkEvents = normalizeDraftKings(dk as never, { from: '', to: '', resolve: same });
  assert.ok(dkEvents.length >= 1);
  assertShape(dkEvents[0]!, 'draftkings');

  const mgm = await fixtureJson('betmgm-americanfootball_nfl-slate.json');
  const mgmEvents = normalizeBetMgm(mgm.fixtures as never, {
    from: '',
    to: '',
    resolve: same,
    soccer: false,
    mode: 'slate',
  });
  assert.ok(mgmEvents.length >= 1);
  assertShape(mgmEvents[0]!, 'betmgm');

  const czr = await fixtureJson('caesars-americanfootball_nfl-slate.json');
  const czrEvents = normalizeCaesars(czr.events as never, { from: '', to: '', resolve: same, mode: 'slate' });
  assert.ok(czrEvents.length >= 1);
  assertShape(czrEvents[0]!, 'caesars');
});

test('FanDuel soccer fixture keeps the draw through fanduelSlate (R05/R26)', async (t) => {
  const dir = await tempRoot(t);
  await mkdir(join(dir, 'espn-cache'), { recursive: true });
  const keys = ['ODDS_CACHE_DIR', 'ESPN_CACHE_DIR', 'ODDS_SOURCE', 'AUTOJEV_URL', 'AUTOJEV_API_KEY'] as const;
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  const original = globalThis.fetch;
  const fixture = await fixtureJson('fanduel-soccer_epl-slate.json');
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ESPN_CACHE_DIR = join(dir, 'espn-cache');
  process.env.ODDS_SOURCE = 'fanduel';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('content-managed-page')) return Response.json(fixture.layout);
    if (url.includes('getMarketPrices')) return Response.json(fixture.prices);
    if (url.includes('facet')) return Response.json({ attachments: {} });
    if (url.includes('site.api.espn.com')) return Response.json(fixture.teams);
    throw new Error(`unexpected ${url}`);
  };
  try {
    const slate = await fanduelSlate('soccer_epl', '', '');
    assert.ok(slate.length >= 1, 'at least one FanDuel event');
    const event = slate[0]!;
    assert.ok(event.home_team && event.away_team && event.home_team !== event.away_team, 'two team names');
    const h2h = event.bookmakers[0]?.markets.find((market) => market.key === 'h2h');
    assert.ok(h2h, 'h2h market present');
    assert.deepEqual(
      h2h.outcomes.map((outcome) => outcome.name).sort(),
      ['Brighton & Hove Albion', 'Draw', 'Manchester United'],
      'the soccer draw survives normalization (R05)',
    );
    for (const outcome of h2h.outcomes) {
      assert.ok(Number.isFinite(outcome.price) && Math.abs(outcome.price) >= 100, 'finite American price');
    }
    for (const key of ['spreads', 'totals']) {
      const market = event.bookmakers[0]?.markets.find((item) => item.key === key);
      assert.ok(market?.outcomes.length !== 1, `${key} is never a single outcome`);
    }
  } finally {
    globalThis.fetch = original;
    for (const key of keys) {
      const value = previous.get(key);
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
