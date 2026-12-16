// R19: exact decision cache. An identical rerun makes zero duplicate
// provider requests on every path (jev rerank, jev verify, tail-jev decide);
// any changed text, option, provider, or prompt version misses; corrupt,
// expired, failed, and cancelled work never becomes an entry; a refresh
// bypasses and overwrites. All offline with injected fakes. The cache dir is
// pinned per test with setDecisionCacheDir, which opts back in under
// PARLAY_OFFLINE (see decisions/cache.ts).
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { configureRun, resetRun } from '../core/progress.js';
import {
  type DecisionCacheParts,
  decisionCacheKey,
  decisionRefresh,
  ENTRIES_TTL_MS,
  resetDecisionCacheRefresh,
  setDecisionCacheDir,
  setDecisionRefresh,
} from '../decisions/cache.js';
import {
  DECISION_PROMPT_VERSION,
  readStartArgs,
  rerank,
  resetDecisionBreaker,
  selectDecisionModel,
  verify,
} from '../decisions/judge.js';
import { resetTelemetry, telemetryAggregate, telemetryRecords } from '../decisions/telemetry.js';
import { classifyStart, isSlateArg } from '../scripts/route.js';

type FakeClient = { systemOne: (request: unknown, options?: unknown) => PromiseLike<unknown> };

async function withDecisionCache(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'parlay-r19-'));
  const previousFetch = globalThis.fetch;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  setDecisionCacheDir(dir);
  resetDecisionCacheRefresh();
  resetTelemetry();
  resetDecisionBreaker();
  selectDecisionModel('jev');
  try {
    await fn(dir);
  } finally {
    setDecisionCacheDir(null);
    resetDecisionCacheRefresh();
    resetTelemetry();
    resetDecisionBreaker();
    resetRun();
    selectDecisionModel('jev');
    globalThis.fetch = previousFetch;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
}

function tailEnv() {
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
}

function jevRerankClient(calls: { n: number }, scores: number[]): FakeClient {
  return {
    systemOne: async (request) => {
      calls.n += 1;
      const questions = (request as { questions?: Record<string, unknown> }).questions ?? {};
      return {
        model: 'jev-test-model',
        usage: { input_tokens: 11, output_tokens: 3 },
        answers: Object.fromEntries(
          Object.keys(questions).map((name, index) => [name, { type: 'noul', noul: scores[index] ?? 0.5 }]),
        ),
      };
    },
  };
}

function jevVerifyClient(calls: { n: number }, supported: number, confidence = 0.91): FakeClient {
  return {
    systemOne: async (request) => {
      calls.n += 1;
      const questions = (request as { questions?: Record<string, unknown> }).questions ?? {};
      const probabilities = { supported, contradicted: (1 - supported) / 2, unsupported: (1 - supported) / 2 };
      return {
        model: 'jev-test-model',
        usage: { input_tokens: 12, output_tokens: 4 },
        answers: Object.fromEntries(
          Object.keys(questions).map((name) => [
            name,
            { type: 'choice', choice: 'supported', confidence, probabilities },
          ]),
        ),
      };
    },
  };
}

test('cache key covers provider, prompt version, kind, texts in order, and gate options', () => {
  const base: DecisionCacheParts = {
    provider: 'jev',
    promptVersion: DECISION_PROMPT_VERSION,
    kind: 'jev-verify',
    question: 'How does the evidence relate?',
    criteria: { supported: 'stated', contradicted: 'conflicts' },
    options: ['supported', 'contradicted', 'unsupported'],
    state: {
      claims: [
        { id: 'a', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' },
        { id: 'b', claim: 'Beta wins.', evidence: 'Beta are 7-3.' },
      ],
    },
    minConfidence: 0.8,
  };
  const first = decisionCacheKey(base);
  assert.match(first.hash, /^[0-9a-f]{64}$/);
  assert.equal(first.fileName, `${first.hash}.json`);
  assert.equal(decisionCacheKey(base).hash, first.hash);
  // Object key order inside state and criteria is normalized away.
  assert.equal(
    decisionCacheKey({
      ...base,
      criteria: { contradicted: 'conflicts', supported: 'stated' },
      state: {
        claims: [
          { evidence: 'Alpha are 9-2.', id: 'a', claim: 'Alpha wins.' },
          { claim: 'Beta wins.', evidence: 'Beta are 7-3.', id: 'b' },
        ],
      },
    }).hash,
    first.hash,
  );
  const changed: DecisionCacheParts[] = [
    { ...base, promptVersion: '2' },
    { ...base, provider: 'tail-jev' },
    { ...base, kind: 'jev-rerank' },
    { ...base, question: 'Different question?' },
    { ...base, criteria: { supported: 'stated differently', contradicted: 'conflicts' } },
    { ...base, minConfidence: 0.7 },
    { ...base, topK: 8 },
    { ...base, id: 'a' },
    {
      ...base,
      state: {
        claims: [
          { id: 'a', claim: 'Alpha wins.', evidence: 'Alpha are 9-2x.' },
          { id: 'b', claim: 'Beta wins.', evidence: 'Beta are 7-3.' },
        ],
      },
    },
    {
      ...base,
      state: {
        claims: [
          { id: 'a', claim: 'Alpha wins by 20.', evidence: 'Alpha are 9-2.' },
          { id: 'b', claim: 'Beta wins.', evidence: 'Beta are 7-3.' },
        ],
      },
    },
    {
      ...base,
      state: {
        claims: [
          { id: 'b', claim: 'Beta wins.', evidence: 'Beta are 7-3.' },
          { id: 'a', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' },
        ],
      },
    },
  ];
  for (const parts of changed) assert.notEqual(decisionCacheKey(parts).hash, first.hash);
});

test('jev rerank identical rerun makes no second provider call and re-applies keepRanked', async () => {
  await withDecisionCache(async () => {
    selectDecisionModel('jev');
    const input = {
      query: 'who is favored?',
      items: [
        { id: 'a', text: 'Alpha are favored at home.' },
        { id: 'b', text: 'Beta are underdogs on the road.' },
      ],
      topK: 8,
      minRelevance: 0.6,
    };
    const first = { n: 0 };
    const ranked = await rerank(input, { client: jevRerankClient(first, [0.9, 0.4]) });
    assert.equal(first.n, 1);
    assert.deepEqual(
      ranked.items.map((item) => item.id),
      ['a'],
    );
    assert.deepEqual(ranked.usage, { inputTokens: 11, outputTokens: 3 });
    assert.equal(ranked.providerModel, 'jev-test-model');

    // Second call: a different fake that would answer differently must not run.
    resetTelemetry();
    const second = { n: 0 };
    const again = await rerank(input, { client: jevRerankClient(second, [0.2, 0.2]) });
    assert.equal(second.n, 0);
    assert.equal(first.n, 1);
    assert.deepEqual(again.scored, ranked.scored);
    assert.deepEqual(again.items, ranked.items);
    assert.equal(again.usage, null);
    assert.equal(again.executionMs, 0);
    assert.equal(again.providerModel, 'jev-test-model');
    const summary = telemetryAggregate();
    assert.equal(summary.requests, 0);
    assert.equal(summary.cacheHits, 1);
    assert.equal(telemetryRecords().length, 1);
    assert.equal(telemetryRecords()[0]?.cacheState, 'hit');

    // One changed character in a candidate text is a miss.
    const changed = { n: 0 };
    const reranked = await rerank(
      { ...input, items: [{ ...input.items[0]!, text: `${input.items[0]?.text}x` }, input.items[1]!] },
      { client: jevRerankClient(changed, [0.9, 0.4]) },
    );
    assert.equal(changed.n, 1);
    assert.equal(reranked.scored.length, 2);
  });
});

test('jev verify identical rerun is a hit; changed evidence, claim, or minConfidence misses', async () => {
  await withDecisionCache(async () => {
    selectDecisionModel('jev');
    const claims = [{ id: 'c1', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' }];
    const first = { n: 0 };
    const result = await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(first, 0.7) });
    assert.equal(first.n, 1);
    assert.equal(result.checks[0]?.status, 'review');
    assert.equal(result.checks[0]?.confidence, 0.7);
    assert.deepEqual(result.checks[0]?.usage, { inputTokens: 12, outputTokens: 4 });

    resetTelemetry();
    const second = { n: 0 };
    const again = await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(second, 0.95) });
    assert.equal(second.n, 0);
    assert.equal(again.checks[0]?.verdict, 'supported');
    assert.equal(again.checks[0]?.confidence, 0.7);
    assert.equal(again.checks[0]?.status, 'review');
    assert.equal(again.checks[0]?.usage, null);
    assert.equal(again.checks[0]?.executionMs, 0);
    assert.equal(again.checks[0]?.providerModel, 'jev-test-model');
    assert.equal(telemetryAggregate().requests, 0);
    assert.equal(telemetryAggregate().cacheHits, 1);

    // Changed evidence character: miss.
    const third = { n: 0 };
    await verify(
      { claims: [{ ...claims[0]!, evidence: 'Alpha are 9-2x.' }], minConfidence: 0.8 },
      { client: jevVerifyClient(third, 0.7) },
    );
    assert.equal(third.n, 1);
    // Changed claim point: miss.
    const fourth = { n: 0 };
    await verify(
      { claims: [{ ...claims[0]!, claim: 'Alpha wins by 20.' }], minConfidence: 0.8 },
      { client: jevVerifyClient(fourth, 0.7) },
    );
    assert.equal(fourth.n, 1);
    // Changed minConfidence: miss, and the fresh gate applies (0.70 >= 0.60).
    const fifth = { n: 0 };
    const relaxed = await verify({ claims, minConfidence: 0.6 }, { client: jevVerifyClient(fifth, 0.7) });
    assert.equal(fifth.n, 1);
    assert.equal(relaxed.checks[0]?.status, 'ready');
  });
});

test('tail-jev verify and rerank identical reruns make no second provider call', async () => {
  await withDecisionCache(async () => {
    tailEnv();
    let calls = 0;
    globalThis.fetch = async (input, init) => {
      calls += 1;
      void input;
      const body = JSON.parse(String(init?.body ?? '{}')) as { questions?: { answer?: { type?: string } } };
      if (body.questions?.answer?.type === 'noul') {
        return Response.json({
          model: 'autojev-test',
          usage: { input_tokens: 10, output_tokens: 1 },
          answers: { answer: { noul: 0.9 } },
        });
      }
      return Response.json({
        model: 'autojev-test',
        usage: { input_tokens: 40, output_tokens: 5 },
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.85, contradicted: 0.1, unsupported: 0.05 },
          },
        },
      });
    };
    const claims = [{ id: 'g1', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' }];
    const checked = await verify({ claims, minConfidence: 0.8, stage: 'games-verify' });
    assert.equal(calls, 1);
    assert.equal(checked.checks[0]?.status, 'ready');
    assert.deepEqual(checked.checks[0]?.usage, { inputTokens: 40, outputTokens: 5 });

    resetTelemetry();
    const again = await verify({ claims, minConfidence: 0.8, stage: 'games-verify' });
    assert.equal(calls, 1);
    assert.equal(again.checks[0]?.verdict, 'supported');
    assert.equal(again.checks[0]?.confidence, 0.85);
    assert.equal(again.checks[0]?.usage, null);
    assert.equal(again.checks[0]?.executionMs, 0);
    assert.equal(again.checks[0]?.providerModel, 'autojev-test');
    assert.equal(telemetryAggregate().requests, 0);
    assert.equal(telemetryAggregate().cacheHits, 1);

    // Changed evidence character: miss.
    await verify({ claims: [{ ...claims[0]!, evidence: 'Alpha are 9-2x.' }], minConfidence: 0.8 });
    assert.equal(calls, 2);

    // Rerank tail: one call per item first time, zero on the identical rerun.
    const ranked = await rerank({
      query: 'q',
      items: [
        { id: 'a', text: 'alpha text' },
        { id: 'b', text: 'beta text' },
      ],
      topK: 8,
      minRelevance: 0.6,
    });
    assert.equal(calls, 4);
    assert.equal(ranked.scored.length, 2);
    resetTelemetry();
    const reranked = await rerank({
      query: 'q',
      items: [
        { id: 'a', text: 'alpha text' },
        { id: 'b', text: 'beta text' },
      ],
      topK: 8,
      minRelevance: 0.6,
    });
    assert.equal(calls, 4);
    assert.deepEqual(reranked.scored, ranked.scored);
    assert.equal(reranked.usage, null);
    assert.equal(reranked.executionMs, 0);
    assert.equal(telemetryAggregate().cacheHits, 2);
  });
});

test('switching provider misses even when the other provider cached the same claim', async () => {
  await withDecisionCache(async () => {
    const claims = [{ id: 'g1', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' }];
    selectDecisionModel('jev');
    const jev = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(jev, 0.85) });
    assert.equal(jev.n, 1);

    tailEnv();
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return Response.json({
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.85, contradicted: 0.1, unsupported: 0.05 },
          },
        },
      });
    };
    const checked = await verify({ claims, minConfidence: 0.8 });
    assert.equal(calls, 1);
    assert.equal(checked.checks.length, 1);
  });
});

test('corrupt and mismatched-version entries recover as misses, then hit again', async () => {
  await withDecisionCache(async (dir) => {
    selectDecisionModel('jev');
    const claims = [{ id: 'c1', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' }];
    const first = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(first, 0.85) });
    assert.equal(first.n, 1);
    const names = await readdir(dir);
    assert.equal(names.length, 1);
    const file = join(dir, names[0]!);

    await writeFile(file, 'not json{');
    const second = { n: 0 };
    const recovered = await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(second, 0.85) });
    assert.equal(second.n, 1);
    assert.equal(recovered.checks[0]?.confidence, 0.85);

    const entry = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    assert.equal(entry.keyVersion, '1');
    await writeFile(file, `${JSON.stringify({ ...entry, keyVersion: '999' })}\n`);
    const third = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(third, 0.85) });
    assert.equal(third.n, 1);

    const fourth = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(fourth, 0.85) });
    assert.equal(fourth.n, 0);
  });
});

test('failures, invalid payloads, and cancellation leave no cache entry', async () => {
  await withDecisionCache(async (dir) => {
    // Jev invalid payload (chosen probability missing) rejects and writes nothing.
    selectDecisionModel('jev');
    const badClient: FakeClient = {
      systemOne: async () => ({
        model: 'jev-test-model',
        usage: { input_tokens: 1, output_tokens: 1 },
        answers: {
          claim_0: {
            type: 'choice',
            choice: 'supported',
            confidence: 0.9,
            probabilities: { contradicted: 0.5, unsupported: 0.5 },
          },
        },
      }),
    };
    await assert.rejects(
      verify(
        { claims: [{ id: 'c1', claim: 'Alpha wins.', evidence: 'facts' }], minConfidence: 0.8 },
        { client: badClient },
      ),
    );
    assert.deepEqual(await readdir(dir), []);

    // Tail fetch failure, then an invalid probability mass: still nothing.
    tailEnv();
    globalThis.fetch = async () => {
      const error = new Error('down');
      error.name = 'TimeoutError';
      throw error;
    };
    const failed = await verify({ claims: [{ id: 'a', claim: 'Alpha wins.', evidence: 'facts' }], minConfidence: 0.8 });
    assert.equal(failed.checks.length, 0);
    assert.deepEqual(await readdir(dir), []);

    resetDecisionBreaker();
    globalThis.fetch = async () =>
      Response.json({
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.02 },
          },
        },
      });
    const invalid = await verify({ claims: [{ id: 'b', claim: 'Beta wins.', evidence: 'facts' }], minConfidence: 0.8 });
    assert.equal(invalid.checks.length, 0);
    assert.deepEqual(await readdir(dir), []);

    // Cancellation mid-call: RunCancelled and no entry.
    resetDecisionBreaker();
    const controller = new AbortController();
    configureRun({ signal: controller.signal });
    let startedFetch = false;
    globalThis.fetch = (_input, init) =>
      new Promise((_, reject) => {
        startedFetch = true;
        const abort = () => {
          const error = new Error('The operation was aborted.');
          error.name = 'AbortError';
          reject(error);
        };
        if (init?.signal?.aborted) abort();
        else init?.signal?.addEventListener('abort', abort, { once: true });
      });
    const pending = verify({ claims: [{ id: 'c', claim: 'Gamma wins.', evidence: 'facts' }], minConfidence: 0.8 });
    for (let tick = 0; tick < 50 && !startedFetch; tick++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(startedFetch, true);
    controller.abort();
    await assert.rejects(pending, (error: Error) => error.name === 'RunCancelled');
    assert.deepEqual(await readdir(dir), []);
  });
});

test('refresh bypasses the read, records a bypass, and overwrites the entry', async () => {
  await withDecisionCache(async () => {
    selectDecisionModel('jev');
    const claims = [{ id: 'c1', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' }];
    const first = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(first, 0.85) });
    assert.equal(first.n, 1);

    setDecisionRefresh(true);
    assert.equal(decisionRefresh(), true);
    resetTelemetry();
    const second = { n: 0 };
    const bypassed = await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(second, 0.7) });
    assert.equal(second.n, 1);
    assert.equal(bypassed.checks[0]?.confidence, 0.7);
    assert.equal(bypassed.checks[0]?.status, 'review');
    const summary = telemetryAggregate();
    assert.equal(summary.requests, 1);
    assert.equal(summary.cacheBypasses, 1);
    assert.equal(summary.cacheMisses, 0);
    assert.equal(telemetryRecords()[0]?.cacheState, 'bypass');

    // The bypass overwrote the entry: with refresh off the new answer hits.
    resetDecisionCacheRefresh();
    assert.equal(decisionRefresh(), false);
    const third = { n: 0 };
    const again = await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(third, 0.95) });
    assert.equal(third.n, 0);
    assert.equal(again.checks[0]?.confidence, 0.7);
  });
});

test('entries older than the bounded TTL miss and are rewritten', async () => {
  await withDecisionCache(async (dir) => {
    selectDecisionModel('jev');
    const claims = [{ id: 'c1', claim: 'Alpha wins.', evidence: 'Alpha are 9-2.' }];
    const first = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(first, 0.85) });
    assert.equal(first.n, 1);
    const names = await readdir(dir);
    const file = join(dir, names[0]!);
    const entry = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    entry.createdAt = new Date(Date.now() - ENTRIES_TTL_MS - 60_000).toISOString();
    await writeFile(file, `${JSON.stringify(entry, null, 2)}\n`);

    const second = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(second, 0.85) });
    assert.equal(second.n, 1);
    const third = { n: 0 };
    await verify({ claims, minConfidence: 0.8 }, { client: jevVerifyClient(third, 0.85) });
    assert.equal(third.n, 0);
  });
});

test('decisions=fresh parses alongside --fresh and rejects every other value naming the valid one', () => {
  assert.deepEqual(readStartArgs([]), { day: undefined, model: 'jev', odds: undefined, fresh: false });
  assert.deepEqual(readStartArgs(['decisions=fresh']), {
    day: undefined,
    model: 'jev',
    odds: undefined,
    fresh: false,
    decisionsFresh: true,
  });
  const both = readStartArgs(['--fresh', 'decisions=fresh', '2026-11-15']);
  assert.equal(both.fresh, true);
  assert.equal(both.decisionsFresh, true);
  assert.equal(both.day, '2026-11-15');
  assert.throws(() => readStartArgs(['decisions=on']), /Use decisions=fresh/);
  assert.throws(() => readStartArgs(['decisions=cache']), /decisions=fresh/);
  assert.throws(() => readStartArgs(['decisions=']), /decisions=fresh/);
  assert.equal(isSlateArg('decisions=fresh'), true);
  assert.deepEqual(classifyStart(['decisions=fresh']), { mode: 'slate', args: ['decisions=fresh'] });
  assert.equal(classifyStart(['--tui', 'decisions=fresh']).mode, 'tui');
});

test('view and compare never import the decision cache', async () => {
  for (const file of ['../scripts/view.ts', '../scripts/compare.ts']) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8');
    assert.equal(source.includes('decisions/cache'), false, file);
    assert.equal(source.includes('readDecisionCache'), false, file);
    assert.equal(source.includes('rerank('), false, file);
  }
});
