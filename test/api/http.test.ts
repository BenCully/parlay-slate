import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';

const SECRET = 'synthetic-typesafe-key-do-not-leak';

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
  const response = await fetch(`${base}/api/v1/bootstrap`, { headers: { host: new URL(base).host } });
  const body = await response.json() as { csrfToken: string; latestRunId: string | null; accountEmail: string | null };
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  return { token: body.csrfToken, cookie, body };
}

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
    await writeFile(join(server.root, 'runs', 'last-run.json'), JSON.stringify({
      savedAt: '2026-11-15T18:00:00.000Z',
      model: 'jev',
      oddsSource: 'books',
      title: 'NFL',
      groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored']]],
    }));
    const opened = await session(server.base);
    assert.equal(calls.length, 0);
    assert.equal(opened.body.latestRunId?.startsWith('file_'), true);
    assert.equal(opened.body.accountEmail, null);
    const slate = await original(`${server.base}/api/v1/runs/${opened.body.latestRunId}/slate`, { headers: { host: new URL(server.base).host } });
    const text = await slate.text();
    assert.equal(text.includes(SECRET), false);
    assert.equal(text.includes('americanPrice'), false);
    assert.match(text, /Take Chiefs -150/);
    assert.match(text, /not recorded|Stored decision text|configured source is all books/i);
    const hostile = await original(`${server.base}/api/v1/runs/..%2F..%2F.env`, { headers: { host: new URL(server.base).host } });
    assert.equal(hostile.status, 404);
    const badHost = await new Promise<number>((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: new URL(server.base).port,
        path: '/api/v1/health',
        headers: { host: 'evil.example' },
      }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHost, 400);
    const tunnel = await new Promise<number>((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: new URL(server.base).port,
        path: '/api/v1/health',
        headers: { host: 'slate.ngrok-free.app' },
      }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(tunnel, 400);
    process.env.PARLAY_TUNNEL = '1';
    const openedTunnel = await new Promise<number>((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: new URL(server.base).port,
        path: '/api/v1/health',
        headers: { host: 'slate.ngrok-free.app' },
      }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(openedTunnel, 200);
    const lookalike = await new Promise<number>((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: new URL(server.base).port,
        path: '/api/v1/health',
        headers: { host: 'slate.ngrok-free.app.evil.example' },
      }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(lookalike, 400);
    const tunnelBoot = await original(`${server.base}/api/v1/bootstrap`, { headers: { host: 'slate.ngrok-free.app' } });
    const boot = await tunnelBoot.json() as { csrfToken: string };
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
    const postedBody = await posted.json() as { code: string };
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
    const reviewRun = await fetch(`${base}/review/runs/run_abcdef0123456789abcdef0123456789`, { headers });
    assert.equal(reviewRun.status, 200);
    assert.match(await reviewRun.text(), /Parlay Slate/);
    const analytics = await fetch(`${base}/analytics`, { headers });
    assert.equal(analytics.status, 200);
    const hockey = await fetch(`${base}/analytics/hockey`, { headers });
    assert.equal(hockey.status, 200);
    const apiReview = await fetch(`${base}/api/v1/review/runs`, { headers });
    assert.equal(apiReview.status, 200);
    assert.match(apiReview.headers.get('content-type') ?? '', /json/);
    const apiAnalytics = await fetch(`${base}/api/v1/analytics/overview`, { headers });
    assert.equal(apiAnalytics.status, 200);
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
    const body = { mode: 'current', model: 'jev', source: 'books', scope: { type: 'all' }, includeProps: false, fresh: false };
    const post = () => fetch(`${server.base}/api/v1/runs`, {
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
      headers: { host: new URL(server.base).host, origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(denied.status, 403);
    const first = await post();
    assert.equal(first.status, 202);
    const started = await first.json() as { runId: string };
    const early = await fetch(`${server.base}/api/v1/runs/${started.runId}/slate`, { headers: { host: new URL(server.base).host } });
    const earlyBody = await early.json() as { code: string };
    assert.equal(early.status, 404);
    assert.equal(earlyBody.code, 'SLATE_NOT_READY');
    const second = await post();
    const again = await second.json() as { runId: string };
    assert.equal(again.runId, started.runId);
    const text = JSON.stringify(again);
    assert.equal(text.includes(SECRET), false);
  } finally {
    await server.close();
  }
});
