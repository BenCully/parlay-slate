import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';

async function listen() {
  const root = await mkdtemp(join(tmpdir(), 'parlay-intel-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const previous = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = 'synthetic-typesafe-key-do-not-leak';
  const app = await createApp({ dataRoot: root, engine: 'fake' });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    async close() {
      await app.close();
      if (previous == null) delete process.env.TYPESAFE_API_KEY;
      else process.env.TYPESAFE_API_KEY = previous;
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function session(base: string) {
  const response = await fetch(`${base}/api/v1/bootstrap`, {
    headers: { host: new URL(base).host },
  });
  const body = (await response.json()) as { csrfToken: string; playwright: string };
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  return { token: body.csrfToken, cookie, playwright: body.playwright };
}

function post(base: string, opened: { token: string; cookie: string }, path: string, body: unknown, origin = base) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      host: new URL(base).host,
      origin,
      'content-type': 'application/json',
      'x-csrf-token': opened.token,
      cookie: opened.cookie,
    },
    body: JSON.stringify(body),
  });
}

const LINK =
  'Check this Hard Rock bet https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/8524803380690944416,1445395385322439065&utm_source=sms';

test('analyze keeps a leg the request marked excluded', async () => {
  const server = await listen();
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith(server.base)) return original(input, init);
    throw new Error('external fetch');
  };
  try {
    const opened = await session(server.base);
    const resolved = await post(server.base, opened, '/api/v1/parlay-intelligence/resolve', {
      text: LINK,
    });
    assert.equal(resolved.status, 200);
    const slip = (await resolved.json()) as { slipId: string; legs: { legId: string }[] };
    assert.equal(slip.legs.length, 2);
    const [kept, dropped] = slip.legs;
    const analyzed = await post(server.base, opened, '/api/v1/parlay-intelligence/analyze', {
      slipId: slip.slipId,
      model: 'jev',
      legs: [
        { legId: kept!.legId, included: true },
        { legId: dropped!.legId, included: false },
      ],
    });
    assert.equal(analyzed.status, 200);
    const analysis = (await analyzed.json()) as { legs: { legId: string }[] };
    assert.equal(analysis.legs.length, 1);
    assert.equal(analysis.legs[0]?.legId, kept!.legId);
    const saved = await original(`${server.base}/api/v1/parlay-intelligence/${slip.slipId}`, {
      headers: { host: new URL(server.base).host },
    });
    const record = (await saved.json()) as { slip: { legs: { legId: string }[] } };
    assert.equal(record.slip.legs.length, 2);
    assert.equal(
      record.slip.legs.some((leg) => leg.legId === dropped!.legId),
      true,
    );
  } finally {
    globalThis.fetch = original;
    await server.close();
  }
});

test('resolve previews a slip without a model call, then analyze stores it', async () => {
  const server = await listen();
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith(server.base)) return original(input, init);
    calls.push(url);
    throw new Error('external fetch');
  };
  try {
    const opened = await session(server.base);
    assert.equal(opened.playwright === 'present' || opened.playwright === 'missing', true);
    const denied = await post(
      server.base,
      opened,
      '/api/v1/parlay-intelligence/resolve',
      { text: LINK },
      'https://evil.example',
    );
    assert.equal(denied.status, 403);
    for (const text of ['http://127.0.0.1/slip-link', 'https://evil.example/not-a-book']) {
      const rejected = await post(server.base, opened, '/api/v1/parlay-intelligence/resolve', {
        text,
      });
      assert.equal(rejected.status, 400);
    }
    const resolved = await post(server.base, opened, '/api/v1/parlay-intelligence/resolve', {
      text: LINK,
    });
    assert.equal(resolved.status, 200);
    const slip = (await resolved.json()) as {
      slipId: string;
      legs: { selectionLabel: string }[];
      sourceUrl: string;
    };
    assert.equal(calls.length, 0);
    assert.equal(slip.legs.length, 2);
    assert.equal(
      slip.legs.some((leg) => leg.selectionLabel.includes('New Jersey Devils')),
      true,
    );
    assert.equal(slip.sourceUrl.includes('utm_source'), false);
    const analyzed = await post(server.base, opened, '/api/v1/parlay-intelligence/analyze', {
      slipId: slip.slipId,
      model: 'jev',
    });
    assert.equal(analyzed.status, 200);
    const analysis = (await analyzed.json()) as { legs: { grade: string; headline: string }[] };
    assert.equal(
      analysis.legs.some((leg) => leg.grade === 'lean' || leg.grade === 'pass'),
      true,
    );
    assert.equal(calls.length, 0);
    const saved = await original(`${server.base}/api/v1/parlay-intelligence/${slip.slipId}`, {
      headers: { host: new URL(server.base).host },
    });
    const record = (await saved.json()) as { analysis: { model: string } };
    assert.equal(record.analysis.model, 'jev');
    const list = await original(`${server.base}/api/v1/parlay-intelligence`, {
      headers: { host: new URL(server.base).host },
    });
    const rows = (await list.json()) as { slips: { slipId: string }[] };
    assert.equal(rows.slips[0]?.slipId, slip.slipId);
    const removed = await fetch(`${server.base}/api/v1/parlay-intelligence/${slip.slipId}`, {
      method: 'DELETE',
      headers: {
        host: new URL(server.base).host,
        origin: server.base,
        'content-type': 'application/json',
        'x-csrf-token': opened.token,
        cookie: opened.cookie,
      },
      body: '{}',
    });
    assert.equal(removed.status, 204);
    const after = await original(`${server.base}/api/v1/parlay-intelligence`, {
      headers: { host: new URL(server.base).host },
    });
    const left = (await after.json()) as { slips: { slipId: string }[] };
    assert.equal(
      left.slips.some((item) => item.slipId === slip.slipId),
      false,
    );
  } finally {
    globalThis.fetch = original;
    await server.close();
  }
});
