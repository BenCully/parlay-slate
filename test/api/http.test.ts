import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';
import { resolveRiskPolicy } from '../../shared/risk.js';

const SECRET = 'synthetic-typesafe-key-do-not-leak';

const ALL_SCOPE = [
  'Football/NFL',
  'Football/NCAA',
  'Soccer/Premier League',
  'Soccer/Champions League',
  'Soccer/La Liga',
  'Soccer/Serie A',
  'Soccer/Bundesliga',
  'Soccer/Ligue 1',
  'Soccer/MLS',
  'Hockey/NHL',
  'Hockey/NCAA Men',
  'Hockey/NCAA Women',
  'Basketball/NBA',
  'Basketball/NCAA Men',
  'Basketball/NCAA Women',
  'Baseball/MLB',
  'Formula 1/F1',
];

async function listen() {
  const root = await mkdtemp(join(tmpdir(), 'parlay-web-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const previous = process.env.TYPESAFE_API_KEY;
  const previousOdds = process.env.ODDS_CACHE_DIR;
  const previousEspn = process.env.ESPN_CACHE_DIR;
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  process.env.TYPESAFE_API_KEY = SECRET;
  delete process.env.ODDS_CACHE_DIR;
  delete process.env.ESPN_CACHE_DIR;
  const app = await createApp({ dataRoot: root, engine: 'fake', heartbeatMs: 1000 });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  return {
    app,
    base,
    root,
    async close() {
      await app.close();
      if (previous == null) delete process.env.TYPESAFE_API_KEY;
      else process.env.TYPESAFE_API_KEY = previous;
      if (previousOdds == null) delete process.env.ODDS_CACHE_DIR;
      else process.env.ODDS_CACHE_DIR = previousOdds;
      if (previousEspn == null) delete process.env.ESPN_CACHE_DIR;
      else process.env.ESPN_CACHE_DIR = previousEspn;
      if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
      else process.env.PARLAY_DATA_ROOT = previousRoot;
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function session(base: string) {
  const response = await fetch(`${base}/api/v1/bootstrap`, {
    headers: { host: new URL(base).host },
  });
  const body = (await response.json()) as {
    csrfToken: string;
    latestRunId: string | null;
    accountEmail: string | null;
    diagnostics?: {
      dataRootName: string;
      oddsCacheNewestAt: string | null;
      espnCacheNewestAt: string | null;
    };
  };
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  return { token: body.csrfToken, cookie, body };
}

test('bootstrap diagnostics name the data root and newest cache writes', async () => {
  const server = await listen();
  try {
    const first = await session(server.base);
    assert.ok(first.body.diagnostics);
    assert.equal(first.body.diagnostics.dataRootName, basename(server.root));
    assert.equal(first.body.diagnostics.dataRootName.includes('/'), false);
    assert.equal(first.body.diagnostics.dataRootName.includes('\\'), false);
    assert.equal(first.body.diagnostics.oddsCacheNewestAt, null);
    assert.equal(first.body.diagnostics.espnCacheNewestAt, null);

    const oddsDir = process.env.ODDS_CACHE_DIR ?? join(server.root, 'odds-cache');
    await mkdir(oddsDir, { recursive: true });
    const seededAt = new Date('2026-01-02T03:04:05.000Z');
    const seededFile = join(oddsDir, 'seeded-cache.json');
    await writeFile(seededFile, '{}');
    await utimes(seededFile, seededAt, seededAt);

    const second = await session(server.base);
    assert.equal(second.body.diagnostics?.dataRootName, basename(server.root));
    const oddsNewestAt = second.body.diagnostics?.oddsCacheNewestAt;
    assert.ok(oddsNewestAt);
    assert.equal(Number.isNaN(Date.parse(oddsNewestAt)), false);
    assert.equal(Date.parse(oddsNewestAt) >= seededAt.getTime() - 1000, true);
    assert.equal(second.body.diagnostics?.espnCacheNewestAt, null);
  } finally {
    await server.close();
  }
});

test('reads do not call the network and legacy text is not parsed into a price', async () => {
  const server = await listen();
  const previousTunnel = process.env.PARLAY_TUNNEL;
  delete process.env.PARLAY_TUNNEL;
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith(server.base)) return original(input);
    calls.push(url);
    throw new Error('external fetch');
  };
  try {
    await writeFile(
      join(server.root, 'runs', 'last-run.json'),
      JSON.stringify({
        savedAt: '2026-11-15T18:00:00.000Z',
        model: 'jev',
        oddsSource: 'books',
        title: 'NFL',
        groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored']]],
      }),
    );
    const opened = await session(server.base);
    assert.equal(calls.length, 0);
    assert.equal(opened.body.latestRunId?.startsWith('file_'), true);
    assert.equal(opened.body.accountEmail, null);
    const slate = await original(`${server.base}/api/v1/runs/${opened.body.latestRunId}/slate`, {
      headers: { host: new URL(server.base).host },
    });
    const text = await slate.text();
    assert.equal(text.includes(SECRET), false);
    assert.equal(text.includes('americanPrice'), false);
    assert.match(text, /Take Chiefs -150/);
    assert.match(text, /not recorded|Stored decision text|configured source is all books/i);
    const hostile = await original(`${server.base}/api/v1/runs/..%2F..%2F.env`, {
      headers: { host: new URL(server.base).host },
    });
    assert.equal(hostile.status, 404);
    const badHost = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: new URL(server.base).port,
          path: '/api/v1/health',
          headers: { host: 'evil.example' },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHost, 400);
    const tunnel = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: new URL(server.base).port,
          path: '/api/v1/health',
          headers: { host: 'slate.ngrok-free.app' },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(tunnel, 400);
    process.env.PARLAY_TUNNEL = '1';
    const openedTunnel = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: new URL(server.base).port,
          path: '/api/v1/health',
          headers: { host: 'slate.ngrok-free.app' },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(openedTunnel, 200);
    const lookalike = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: new URL(server.base).port,
          path: '/api/v1/health',
          headers: { host: 'slate.ngrok-free.app.evil.example' },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(lookalike, 400);
    const tunnelBoot = await original(`${server.base}/api/v1/bootstrap`, {
      headers: { host: 'slate.ngrok-free.app' },
    });
    const boot = (await tunnelBoot.json()) as { csrfToken: string };
    const tunnelCookie = (tunnelBoot.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const posted = await original(`${server.base}/api/v1/parlay-intelligence/resolve`, {
      method: 'POST',
      headers: {
        host: 'slate.ngrok-free.app',
        origin: 'https://slate.ngrok-free.app',
        'content-type': 'application/json',
        'x-csrf-token': boot.csrfToken,
        cookie: tunnelCookie,
      },
      body: JSON.stringify({ text: 'https://example.com/not-a-book' }),
    });
    const postedBody = (await posted.json()) as { code: string };
    assert.equal(posted.status, 400);
    assert.equal(postedBody.code, 'BAD_LINK');
  } finally {
    if (previousTunnel == null) delete process.env.PARLAY_TUNNEL;
    else process.env.PARLAY_TUNNEL = previousTunnel;
    globalThis.fetch = original;
    await server.close();
  }
});

test('a missing page is 404 html and the favicon is served', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-static-'));
  const web = join(root, 'web');
  await mkdir(join(web, 'assets'), { recursive: true });
  await mkdir(join(root, 'runs'), { recursive: true });
  await writeFile(join(web, 'index.html'), '<!doctype html><title>Parlay Slate</title><div id="root"></div>');
  await writeFile(join(web, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  await writeFile(join(web, 'apple-touch-icon.png'), Buffer.from('not-a-real-png'));
  const previous = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = SECRET;
  const app = await createApp({ dataRoot: root, webRoot: web, engine: 'fake', heartbeatMs: 1000 });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  const headers = { host: `127.0.0.1:${port}` };
  try {
    const icon = await fetch(`${base}/favicon.svg`, { headers });
    assert.equal(icon.status, 200);
    assert.match(icon.headers.get('content-type') ?? '', /image\/svg\+xml/);
    const touch = await fetch(`${base}/apple-touch-icon.png`, { headers });
    assert.equal(touch.status, 200);
    assert.match(touch.headers.get('content-type') ?? '', /image\/png/);
    const home = await fetch(`${base}/runs`, { headers });
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.match(home.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.match(await home.text(), /Parlay Slate/);
    const slash = await fetch(`${base}/runs/`, { headers });
    assert.equal(slash.status, 200);
    const missing = await fetch(`${base}/does-not-exist`, { headers });
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await missing.text(), /Parlay Slate/);
    const deepRun = await fetch(`${base}/runs/a/b`, { headers });
    assert.equal(deepRun.status, 404);
    const deepSlip = await fetch(`${base}/parlay-intelligence/a/b`, { headers });
    assert.equal(deepSlip.status, 404);
    const fresh = await fetch(`${base}/runs/new`, { headers });
    assert.equal(fresh.status, 200);
    const oneRun = await fetch(`${base}/runs/run_abcdef0123456789abcdef0123456789`, { headers });
    assert.equal(oneRun.status, 200);
    const oneSlip = await fetch(`${base}/parlay-intelligence/slip_0123456789abcdef`, { headers });
    assert.equal(oneSlip.status, 200);
    const review = await fetch(`${base}/review`, { headers });
    assert.equal(review.status, 200);
    assert.match(review.headers.get('content-type') ?? '', /text\/html/);
    const reviewRun = await fetch(`${base}/review/runs/run_abcdef0123456789abcdef0123456789`, {
      headers,
    });
    assert.equal(reviewRun.status, 200);
    assert.match(await reviewRun.text(), /Parlay Slate/);
    const analytics = await fetch(`${base}/analytics`, { headers });
    assert.equal(analytics.status, 200);
    const userAnalytics = await fetch(`${base}/user-analytics`, { headers });
    assert.equal(userAnalytics.status, 200);
    assert.match(await userAnalytics.text(), /Parlay Slate/);
    const hockey = await fetch(`${base}/analytics/hockey`, { headers });
    assert.equal(hockey.status, 200);
    const apiReview = await fetch(`${base}/api/v1/review/runs`, { headers });
    assert.equal(apiReview.status, 200);
    assert.match(apiReview.headers.get('content-type') ?? '', /json/);
    const apiAnalytics = await fetch(`${base}/api/v1/analytics/overview`, { headers });
    assert.equal(apiAnalytics.status, 200);
    const apiUsage = await fetch(`${base}/api/v1/user-analytics`, { headers });
    assert.equal(apiUsage.status, 200);
    const usageBody = (await apiUsage.json()) as { totals: { runs: number }; range: string };
    assert.equal(usageBody.range, 'all');
    assert.equal(typeof usageBody.totals.runs, 'number');
    const badUsage = await fetch(`${base}/api/v1/user-analytics?range=2`, { headers });
    assert.equal(badUsage.status, 400);
    assert.doesNotMatch(apiAnalytics.headers.get('content-type') ?? '', /text\/html/);
    const script = await fetch(`${base}/missing.js`, { headers });
    assert.equal(script.status, 404);
    assert.match(script.headers.get('content-type') ?? '', /text\/plain/);
  } finally {
    await app.close();
    if (previous == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test('a submission key starts one fake run and a repeat does not start another', async () => {
  const server = await listen();
  try {
    const opened = await session(server.base);
    const key = `t${Date.now()}.abcDEF123456`;
    const body = {
      mode: 'current',
      model: 'jev',
      source: 'books',
      scope: { type: 'all' },
      includeProps: false,
      fresh: false,
    };
    const post = () =>
      fetch(`${server.base}/api/v1/runs`, {
        method: 'POST',
        headers: {
          host: new URL(server.base).host,
          origin: server.base,
          'content-type': 'application/json',
          'x-csrf-token': opened.token,
          cookie: opened.cookie,
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      });
    const denied = await fetch(`${server.base}/api/v1/runs`, {
      method: 'POST',
      headers: {
        host: new URL(server.base).host,
        origin: 'https://evil.example',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    assert.equal(denied.status, 403);
    const first = await post();
    assert.equal(first.status, 202);
    const started = (await first.json()) as { runId: string };
    const early = await fetch(`${server.base}/api/v1/runs/${started.runId}/slate`, {
      headers: { host: new URL(server.base).host },
    });
    const earlyBody = (await early.json()) as { code: string };
    assert.equal(early.status, 404);
    assert.equal(earlyBody.code, 'SLATE_NOT_READY');
    const second = await post();
    const again = (await second.json()) as { runId: string };
    assert.equal(again.runId, started.runId);
    const text = JSON.stringify(again);
    assert.equal(text.includes(SECRET), false);
  } finally {
    await server.close();
  }
});

async function waitSaved(root: string, runId: string) {
  const manifestPath = join(root, 'runs', 'history', runId, 'manifest.json');
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const text = await readFile(manifestPath, 'utf8');
      const manifest = JSON.parse(text) as Record<string, unknown>;
      if (manifest.status === 'succeeded') return manifest;
    } catch {
      // The worker has not written the manifest yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Run ${runId} did not finish.`);
}

test('weather is optional, off saves nothing, and a bad type is rejected', async () => {
  const server = await listen();
  try {
    const opened = await session(server.base);
    const send = (key: string, body: unknown) =>
      fetch(`${server.base}/api/v1/runs`, {
        method: 'POST',
        headers: {
          host: new URL(server.base).host,
          origin: server.base,
          'content-type': 'application/json',
          'x-csrf-token': opened.token,
          cookie: opened.cookie,
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      });
    const base = {
      mode: 'current' as const,
      model: 'jev' as const,
      source: 'books' as const,
      scope: { type: 'all' as const },
      includeProps: false,
      fresh: false,
    };
    const rejected = await send(`t${Date.now()}.weatherBadKey1`, { ...base, weather: 'yes' });
    assert.equal(rejected.status, 400);
    const rejectedBody = (await rejected.json()) as { message?: string };
    assert.equal((rejectedBody.message ?? '').includes('idempotency'), false);
    const plain = await send(`t${Date.now()}.weatherOffKey1`, base);
    assert.equal(plain.status, 202);
    const plainRun = (await plain.json()) as { runId: string };
    await waitSaved(server.root, plainRun.runId);
    const off = JSON.parse(
      await readFile(join(server.root, 'runs', 'history', plainRun.runId, 'slate.json'), 'utf8'),
    ) as { weather?: unknown };
    assert.equal(off.weather, undefined);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const on = await send(`t${Date.now()}.weatherOnKey01`, { ...base, weather: true });
    assert.equal(on.status, 202);
    const onRun = (await on.json()) as { runId: string };
    await waitSaved(server.root, onRun.runId);
    const saved = JSON.parse(
      await readFile(join(server.root, 'runs', 'history', onRun.runId, 'slate.json'), 'utf8'),
    ) as { weather?: { counts: { used: number; unavailable: number } } };
    assert.equal(saved.weather?.counts.used, 1);
    assert.equal(saved.weather?.counts.unavailable, 1);
    const slate = await fetch(`${server.base}/api/v1/runs/${onRun.runId}/slate`, {
      headers: { host: new URL(server.base).host },
    });
    assert.equal(slate.status, 200);
    const dto = (await slate.json()) as { weather?: { games: Array<{ eventId: string; status: string }> } };
    assert.equal(dto.weather?.games.find((game) => game.eventId === 'harbor-event')?.status, 'used');
    const listed = await fetch(`${server.base}/api/v1/runs`, { headers: { host: new URL(server.base).host } });
    const page = (await listed.json()) as { runs: Array<{ id: string; weather?: { label: string } }> };
    assert.equal(page.runs.find((run) => run.id === onRun.runId)?.weather?.label, 'Weather used · partial');
  } finally {
    await server.close();
  }
});

test('prop context is off unless the run asks, and false matches omitted', async () => {
  const server = await listen();
  try {
    const opened = await session(server.base);
    const send = (key: string, body: unknown) =>
      fetch(`${server.base}/api/v1/runs`, {
        method: 'POST',
        headers: {
          host: new URL(server.base).host,
          origin: server.base,
          'content-type': 'application/json',
          'x-csrf-token': opened.token,
          cookie: opened.cookie,
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      });
    const base = {
      mode: 'current' as const,
      model: 'jev' as const,
      source: 'books' as const,
      scope: { type: 'all' as const },
      includeProps: false,
      fresh: false,
    };
    const rejected = await send(`t${Date.now()}.propContextBad1`, { ...base, propContext: 'on' });
    assert.equal(rejected.status, 400);
    const readBlock = async (response: Response) => {
      const run = (await response.json()) as { runId: string };
      await waitSaved(server.root, run.runId);
      return JSON.parse(await readFile(join(server.root, 'runs', 'history', run.runId, 'slate.json'), 'utf8')) as {
        propContext?: { enabled?: boolean; version?: string; sentenceAppended?: boolean };
      };
    };
    const omitted = await send(`t${Date.now()}.propContextOff1`, base);
    assert.equal(omitted.status, 202);
    const off = await readBlock(omitted);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const explicit = await send(`t${Date.now()}.propContextFalse`, { ...base, propContext: false });
    assert.equal(explicit.status, 202);
    const falsy = await readBlock(explicit);
    assert.equal(off.propContext, undefined);
    assert.equal(falsy.propContext, undefined);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const on = await send(`t${Date.now()}.propContextOn01`, { ...base, propContext: true });
    assert.equal(on.status, 202);
    const saved = await readBlock(on);
    assert.deepEqual(saved.propContext, { enabled: true, version: 'prop-context-v1', sentenceAppended: false });
  } finally {
    await server.close();
  }
});

test('a run request carries its chosen risk, the server default, and rejects above the ceiling', async () => {
  const server = await listen();
  const previousDefault = process.env.PARLAY_RISK_DEFAULT;
  const previousMax = process.env.PARLAY_RISK_MAX;
  try {
    const opened = await session(server.base);
    const sendRun = (key: string, body: unknown) =>
      fetch(`${server.base}/api/v1/runs`, {
        method: 'POST',
        headers: {
          host: new URL(server.base).host,
          origin: server.base,
          'content-type': 'application/json',
          'x-csrf-token': opened.token,
          cookie: opened.cookie,
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      });
    const base = {
      mode: 'current',
      model: 'jev',
      source: 'books',
      scope: { type: 'all' },
      includeProps: false,
      fresh: false,
    };
    const explicit = await sendRun(`t${Date.now()}.riskExplicit01`, { ...base, risk: 90 });
    assert.equal(explicit.status, 202);
    const explicitRun = (await explicit.json()) as { runId: string };
    const manifest = await waitSaved(server.root, explicitRun.runId);
    const policy = resolveRiskPolicy(90);
    assert.equal((manifest.options as { risk: number }).risk, 90);
    const risk = manifest.risk as { level: number; gates: Record<string, unknown> };
    assert.equal(risk.level, 90);
    assert.equal(risk.gates.minImplied, policy.minImplied);
    assert.equal(risk.gates.rerankTopK, policy.rerankTopK);
    assert.equal(risk.gates.verifyMin, policy.verifyMin);
    const saved = JSON.parse(
      await readFile(join(server.root, 'runs', 'history', explicitRun.runId, 'slate.json'), 'utf8'),
    ) as { risk: { level: number } };
    assert.equal(saved.risk.level, 90);

    await new Promise((resolve) => setTimeout(resolve, 150));
    process.env.PARLAY_RISK_DEFAULT = '70';
    const defaulted = await sendRun(`t${Date.now()}.riskDefault02`, base);
    assert.equal(defaulted.status, 202);
    const defaultRun = (await defaulted.json()) as { runId: string };
    const defaultManifest = await waitSaved(server.root, defaultRun.runId);
    assert.equal((defaultManifest.options as { risk: number }).risk, 70);
    assert.equal((defaultManifest.risk as { level: number }).level, 70);

    await new Promise((resolve) => setTimeout(resolve, 150));
    process.env.PARLAY_RISK_MAX = '60';
    const rejected = await sendRun(`t${Date.now()}.riskCeiling03`, { ...base, risk: 70 });
    assert.equal(rejected.status, 400);
    const error = (await rejected.json()) as { code: string; message: string };
    assert.equal(error.code, 'INVALID_OPTIONS');
    assert.match(error.message, /above the limit of 60/);
  } finally {
    if (previousDefault == null) delete process.env.PARLAY_RISK_DEFAULT;
    else process.env.PARLAY_RISK_DEFAULT = previousDefault;
    if (previousMax == null) delete process.env.PARLAY_RISK_MAX;
    else process.env.PARLAY_RISK_MAX = previousMax;
    await server.close();
  }
});

test('runs list filters by source and a terminal job defers to the catalog summary', async () => {
  const server = await listen();
  type RunBody = {
    id: string;
    alias: string | null;
    status: string;
    model: string | null;
    source: string | null;
    scopeLabel: string;
    scope?: string[];
    savedAt: string | null;
    usageKnown: boolean;
    inputTokens: number | null;
    outputTokens: number | null;
    counts?: { legacy: boolean } | null;
  };
  const terminalId = 'run_0123456789abcdef0123456789abcdef';
  const liveId = 'run_fedcba9876543210fedcba9876543210';
  const scopedId = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const decision = (usage: { inputTokens: number; outputTokens: number }) => ({
    id: 'd1',
    eventId: 'evt-d1',
    market: 'moneyline',
    matchup: 'Chiefs vs Bills',
    team: 'Chiefs',
    opponent: 'Bills',
    player: null,
    side: 'Chiefs',
    point: null,
    kickoff: '2026-11-15T18:00:00.000Z',
    book: 'FanDuel',
    americanPrice: -150,
    implied: 0.6,
    action: 'take',
    actionLabel: 'take',
    slip: 'Take Chiefs',
    comment: 'Stored comment.',
    relevance: 0.9,
    verdict: 'supported',
    confidence: 0.9,
    eligibility: 'eligible',
    evidenceHash: null,
    warning: null,
    usage,
  });
  const structuredFile = (
    savedAt: string,
    usage: { inputTokens: number; outputTokens: number },
    extra: Record<string, unknown> = {},
  ) => ({
    schemaVersion: 1,
    savedAt,
    status: 'succeeded',
    model: 'jev',
    oddsSource: 'books',
    title: 'Games',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: { title: 'Games', groups: [], decisions: [decision(usage)] },
            props: { title: 'Props', groups: [], decisions: [] },
          },
        ],
      },
    ],
    ...extra,
  });
  const writeSnapshot = async (name: string, value: unknown) => {
    await mkdir(join(server.root, 'snapshots'), { recursive: true });
    await writeFile(join(server.root, 'snapshots', name), JSON.stringify(value));
  };
  const writeJob = async (id: string, status: string, scope: unknown = { type: 'all' }) => {
    await mkdir(join(server.root, 'runs', 'web', 'jobs'), { recursive: true });
    await writeFile(
      join(server.root, 'runs', 'web', 'jobs', `${id}.json`),
      JSON.stringify({
        id,
        status,
        request: {
          mode: 'current',
          model: 'tail-jev',
          source: 'fanduel',
          scope,
          includeProps: false,
          fresh: false,
        },
        createdAt: '2026-11-15T17:00:00.000Z',
        startedAt: '2026-11-15T17:00:00.000Z',
        finishedAt: status === 'running' ? null : '2026-11-15T20:00:00.000Z',
        pid: null,
        ownerStart: null,
        warnings: [],
        revision: 0,
        sequence: 1,
        message: null,
        usageKnown: false,
        inputTokens: null,
        outputTokens: null,
      }),
    );
  };
  try {
    await writeSnapshot(
      'jev-books.json',
      structuredFile('2026-11-15T19:00:00.000Z', { inputTokens: 100, outputTokens: 40 }),
    );
    await writeSnapshot('tail-fanduel.json', {
      savedAt: '2026-11-15T18:00:00.000Z',
      status: 'succeeded',
      model: 'tail-jev',
      oddsSource: 'fanduel',
      title: 'NFL',
      groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored']]],
    });
    await writeSnapshot(
      'terminal.json',
      structuredFile('2026-11-15T20:00:00.000Z', { inputTokens: 7, outputTokens: 3 }, { runId: terminalId }),
    );
    await writeSnapshot(
      'live.json',
      structuredFile(
        '2026-11-15T21:00:00.000Z',
        { inputTokens: 99, outputTokens: 99 },
        {
          runId: liveId,
          status: 'running',
          model: 'tail-jev',
          oddsSource: 'fanduel',
        },
      ),
    );
    await writeJob(terminalId, 'succeeded');
    await writeJob(liveId, 'running');
    await writeJob(scopedId, 'running', {
      type: 'leagues',
      leagues: [
        { sport: 'Soccer', league: 'MLS' },
        { sport: 'Baseball', league: 'MLB' },
      ],
    });

    const headers = { host: new URL(server.base).host };
    const getRuns = async (query: string) => {
      const response = await fetch(`${server.base}/api/v1/runs${query}`, { headers });
      assert.equal(response.status, 200);
      return (await response.json()) as { runs: RunBody[]; nextCursor: string | null };
    };

    const all = await getRuns('?limit=50');
    assert.equal(all.runs.length, 4);
    const jevBooks = all.runs.find((run) => run.savedAt === '2026-11-15T19:00:00.000Z');
    const legacy = all.runs.find((run) => run.savedAt === '2026-11-15T18:00:00.000Z');
    assert.ok(jevBooks);
    assert.ok(legacy);

    const filtered = await getRuns('?model=jev&status=succeeded&source=books');
    assert.deepEqual(filtered.runs.map((run) => run.id).sort(), [jevBooks.id, terminalId].sort());
    const listed = filtered.runs.find((run) => run.id === jevBooks.id);
    assert.ok(listed);
    assert.equal(listed.usageKnown, true);
    assert.equal(listed.inputTokens, 100);
    assert.equal(listed.outputTokens, 40);
    assert.equal(listed.counts?.legacy, false);

    const bySource = await getRuns('?source=fanduel');
    assert.deepEqual(bySource.runs.map((run) => run.id).sort(), [legacy.id, liveId].sort());
    assert.equal(bySource.runs.find((run) => run.id === legacy.id)?.usageKnown, false);

    const mismatch = await getRuns('?model=jev&status=succeeded&source=fanduel');
    assert.deepEqual(mismatch.runs, []);

    // Terminal job + saved slate: the catalog aggregate (usage, counts,
    // slate model) wins over the job record, which said tail-jev/fanduel.
    const terminalResponse = await fetch(`${server.base}/api/v1/runs/${terminalId}`, { headers });
    assert.equal(terminalResponse.status, 200);
    const terminal = (await terminalResponse.json()) as RunBody;
    assert.equal(terminal.model, 'jev');
    assert.equal(terminal.alias, 'terminal');
    assert.equal(terminal.scopeLabel, 'Football');
    // sportsOf adds the synthetic NCAA league the slate DTO also shows.
    assert.deepEqual(terminal.scope, ['Football/NFL', 'Football/NCAA']);
    assert.equal(terminal.usageKnown, true);
    assert.equal(terminal.inputTokens, 7);
    assert.equal(terminal.outputTokens, 3);
    assert.equal(terminal.counts?.legacy, false);

    // Live job: jobSummary still wins, so the slate's usage stays hidden.
    const liveResponse = await fetch(`${server.base}/api/v1/runs/${liveId}`, { headers });
    assert.equal(liveResponse.status, 200);
    const live = (await liveResponse.json()) as RunBody;
    assert.equal(live.status, 'running');
    assert.equal(live.alias, null);
    assert.equal(live.scopeLabel, 'All sports');
    assert.deepEqual(live.scope, ALL_SCOPE);
    assert.equal(live.usageKnown, false);
    assert.equal(live.inputTokens, null);
    assert.equal('counts' in live, false);

    // A live job with an explicit league scope carries just those keys.
    const scopedResponse = await fetch(`${server.base}/api/v1/runs/${scopedId}`, { headers });
    assert.equal(scopedResponse.status, 200);
    const scoped = (await scopedResponse.json()) as RunBody;
    assert.equal(scoped.status, 'running');
    assert.deepEqual(scoped.scope, ['Soccer/MLS', 'Baseball/MLB']);
  } finally {
    await server.close();
  }
});

test('a malformed risk env fails at server startup with a clear message (L-12)', async () => {
  const previousDefault = process.env.PARLAY_RISK_DEFAULT;
  const previousMax = process.env.PARLAY_RISK_MAX;
  const root = await mkdtemp(join(tmpdir(), 'parlay-risk-startup-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  try {
    process.env.PARLAY_RISK_MAX = 'nope';
    await assert.rejects(
      () => createApp({ dataRoot: root, engine: 'fake' }),
      /PARLAY_RISK_MAX must be a whole number from 0 to 100/,
    );
    delete process.env.PARLAY_RISK_MAX;
    process.env.PARLAY_RISK_DEFAULT = 'abc';
    await assert.rejects(
      () => createApp({ dataRoot: root, engine: 'fake' }),
      /PARLAY_RISK_DEFAULT must be a whole number from 0 to 100/,
    );
  } finally {
    if (previousDefault == null) delete process.env.PARLAY_RISK_DEFAULT;
    else process.env.PARLAY_RISK_DEFAULT = previousDefault;
    if (previousMax == null) delete process.env.PARLAY_RISK_MAX;
    else process.env.PARLAY_RISK_MAX = previousMax;
    await rm(root, { recursive: true, force: true });
  }
});

test('a live fake run summary carries its scope keys and stored events carry level', async () => {
  const server = await listen();
  const previousFakeMs = process.env.PARLAY_FAKE_MS;
  // Stretch the fake engine so the summaries are read while the jobs are live.
  process.env.PARLAY_FAKE_MS = '1500';
  type SummaryBody = { status: string; scope?: string[] };
  try {
    const opened = await session(server.base);
    const headers = { host: new URL(server.base).host };
    const mutation = {
      host: new URL(server.base).host,
      origin: server.base,
      'content-type': 'application/json',
      'x-csrf-token': opened.token,
      cookie: opened.cookie,
    };
    const postRun = async (suffix: string, scope: unknown) => {
      const response = await fetch(`${server.base}/api/v1/runs`, {
        method: 'POST',
        headers: { ...mutation, 'idempotency-key': `t${Date.now()}.${suffix}` },
        body: JSON.stringify({
          mode: 'current',
          model: 'jev',
          source: 'books',
          scope,
          includeProps: false,
          fresh: false,
        }),
      });
      assert.equal(response.status, 202);
      return ((await response.json()) as { runId: string }).runId;
    };
    const getSummary = async (runId: string) => {
      const response = await fetch(`${server.base}/api/v1/runs/${runId}`, { headers });
      assert.equal(response.status, 200);
      return (await response.json()) as SummaryBody;
    };
    const waitTerminal = async (runId: string) => {
      const terminal = new Set(['succeeded', 'partial', 'failed', 'cancelled', 'interrupted']);
      for (let tick = 0; tick < 200; tick++) {
        const summary = await getSummary(runId);
        if (terminal.has(summary.status)) return summary;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error('the fake run did not finish');
    };

    const allId = await postRun('scopeAll12345', { type: 'all' });
    assert.deepEqual((await getSummary(allId)).scope, ALL_SCOPE);
    assert.equal((await waitTerminal(allId)).status, 'succeeded');
    // Let the worker release the run lock before the next admission.
    await new Promise((resolve) => setTimeout(resolve, 300));

    const stored = JSON.parse(await readFile(join(server.root, 'runs', 'web', 'events', `${allId}.json`), 'utf8')) as {
      stage: string;
      level?: string;
      terminal: boolean;
    }[];
    const started = stored.find((event) => event.stage === 'running');
    assert.equal(started?.level, 'info');
    const terminalEvent = stored.find((event) => event.terminal);
    assert.equal(terminalEvent?.stage, 'succeeded');
    assert.equal(terminalEvent && 'level' in terminalEvent, false);

    const scopedId = await postRun('scopeLeagues1', {
      type: 'leagues',
      leagues: [
        { sport: 'Soccer', league: 'MLS' },
        { sport: 'Baseball', league: 'MLB' },
      ],
    });
    assert.deepEqual((await getSummary(scopedId)).scope, ['Soccer/MLS', 'Baseball/MLB']);
    assert.equal((await waitTerminal(scopedId)).status, 'succeeded');
  } finally {
    if (previousFakeMs == null) delete process.env.PARLAY_FAKE_MS;
    else process.env.PARLAY_FAKE_MS = previousFakeMs;
    await server.close();
  }
});
