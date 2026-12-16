// R18: provider usage is metered once per chargeable request, progress says
// completed claims only after a chunk answers, and stage timing is logged.
// Everything here is offline with injected fake clients/fetches.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { configureRun, formatElapsed, info, problem, resetRun, runElapsedMs } from '../core/progress.js';
import { rerank, resetDecisionBreaker, selectDecisionModel, verify } from '../decisions/judge.js';
import {
  estimateDecisionRequests,
  recordProviderRequest,
  resetTelemetry,
  telemetryAggregate,
  telemetryRecords,
  telemetrySummaryText,
} from '../decisions/telemetry.js';
import { formatTimingSummary, median, parseTimingLines, summarizeTiming } from '../scripts/timing.js';
import { compareSlates } from '../shared/compare-rows.js';
import { loadSavedSlate, slateDto } from '../shared/legacy.js';
import { resolveRiskPolicy } from '../shared/risk.js';
import { verifyAll } from '../slate/board/verify.js';
import { flushTimingLog, resetTiming, timed, timingEntries, timingSportTotals } from '../slate/timing.js';

function jevClient(usage: { input_tokens: number; output_tokens: number }) {
  const answer = {
    type: 'choice',
    choice: 'supported',
    confidence: 0.9,
    probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
  };
  return {
    systemOne: async () => ({
      model: 'jev-test',
      usage,
      answers: { claim_0: answer, claim_1: answer, claim_2: answer, claim_3: answer },
    }),
  };
}

function tailEnv() {
  const previous = { url: process.env.AUTOJEV_URL, key: process.env.AUTOJEV_API_KEY, fetch: globalThis.fetch };
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  return () => {
    globalThis.fetch = previous.fetch;
    if (previous.url == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previous.url;
    if (previous.key == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previous.key;
    selectDecisionModel('jev');
  };
}

test('jev chunk usage is metered once, not once per saved row (R18)', async () => {
  selectDecisionModel('jev');
  resetDecisionBreaker();
  resetTelemetry();
  try {
    const claims = ['a', 'b', 'c'].map((id) => ({ id, claim: `${id} wins.`, evidence: 'facts' }));
    const result = await verify(
      { claims, minConfidence: 0.8, stage: 'games-verify', league: 'NFL', sport: 'football_nfl' },
      { client: jevClient({ input_tokens: 300, output_tokens: 30 }) },
    );
    assert.equal(result.checks.length, 3);
    // Every row carries the chunk usage for provenance...
    assert.deepEqual(result.checks[0]?.usage, { inputTokens: 300, outputTokens: 30 });
    // ...but telemetry counts the one request once.
    const summary = telemetryAggregate();
    assert.equal(summary.requests, 1);
    assert.equal(summary.inputTokens, 300);
    assert.equal(summary.outputTokens, 30);
    assert.equal(summary.byStage['games-verify']?.requests, 1);
    assert.equal(telemetryRecords()[0]?.claimCount, 3);
    assert.equal(telemetryRecords()[0]?.model, 'jev-test');
    assert.match(telemetrySummaryText(summary), /games-verify 1/);
  } finally {
    resetDecisionBreaker();
    resetTelemetry();
    selectDecisionModel('jev');
  }
});

test('tail-jev records partial failure per claim and breaker-open records nothing (R18)', async () => {
  const restore = tailEnv();
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  resetTelemetry();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      const error = new Error('down');
      error.name = 'TimeoutError';
      throw error;
    }
    return Response.json({
      model: 'autojev-test',
      usage: { input_tokens: 40, output_tokens: 5 },
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
        },
      },
    });
  };
  try {
    const result = await verify({
      claims: [
        { id: 'a', claim: 'a', evidence: 'e' },
        { id: 'b', claim: 'b', evidence: 'e' },
      ],
      minConfidence: 0.8,
      stage: 'props-verify',
      league: 'NBA',
      sport: 'basketball_nba',
    });
    assert.equal(result.checks.length, 1);
    const summary = telemetryAggregate();
    assert.equal(summary.requests, 2);
    assert.equal(summary.failures, 1);
    assert.equal(summary.inputTokens, 40);
    assert.equal(summary.outputTokens, 5);
    // The failed request reported no usage: unknown, not zero.
    assert.equal(summary.unknownCount, 1);
    assert.equal(summary.byStage['props-verify']?.failures, 1);

    // Trip the breaker with three more failures, then confirm later calls
    // (which make no provider request) add no records.
    globalThis.fetch = async () => {
      calls += 1;
      const error = new Error('down');
      error.name = 'TimeoutError';
      throw error;
    };
    await verify({
      claims: ['c', 'd', 'e', 'f'].map((id) => ({ id, claim: id, evidence: 'e' })),
      minConfidence: 0.8,
      stage: 'props-verify',
    });
    const afterTrip = telemetryRecords().length;
    const again = await verify({
      claims: [{ id: 'g', claim: 'g', evidence: 'e' }],
      minConfidence: 0.8,
      stage: 'props-verify',
    });
    assert.equal(again.checks.length, 0);
    assert.equal(telemetryRecords().length, afterTrip);
    assert.equal(telemetryAggregate().requests, afterTrip);
  } finally {
    resetDecisionBreaker();
    resetTelemetry();
    restore();
  }
});

test('tail-jev rerank records one request per item with its usage (R18)', async () => {
  const restore = tailEnv();
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  resetTelemetry();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({
      usage: { inputTokens: 10 * calls, outputTokens: calls },
      answers: { answer: { noul: 0.9 } },
    });
  };
  try {
    const ranked = await rerank({
      query: 'q',
      items: [
        { id: 'a', text: 'a' },
        { id: 'b', text: 'b' },
      ],
      topK: 8,
      minRelevance: 0.6,
      stage: 'rerank',
      league: 'NFL',
      sport: 'football_nfl',
    });
    assert.equal(ranked.scored.length, 2);
    const records = telemetryRecords();
    assert.equal(records.length, 2);
    assert.equal(
      records.every((r) => r.stage === 'rerank' && r.itemCount === 1 && r.success),
      true,
    );
    const summary = telemetryAggregate();
    assert.equal(summary.requests, 2);
    assert.equal(summary.inputTokens, 30);
    assert.equal(summary.outputTokens, 3);
  } finally {
    resetDecisionBreaker();
    resetTelemetry();
    restore();
  }
});

test('cache hits, retries, and unknown usage reconcile in the aggregate (R18)', () => {
  // No retry loop exists in the adapters today: the field is recorded when a
  // caller supplies it, and stays 0 on real requests until a retry exists.
  resetTelemetry();
  recordProviderRequest({
    provider: 'jev',
    stage: 'rerank',
    durationMs: 50,
    inputTokens: 100,
    outputTokens: 10,
    success: true,
    retries: 2,
  });
  recordProviderRequest({
    provider: 'jev',
    stage: 'games-verify',
    durationMs: 0,
    success: true,
    cacheState: 'hit',
  });
  recordProviderRequest({
    provider: 'jev',
    stage: 'games-verify',
    durationMs: 70,
    success: false,
    cacheState: 'bypass',
  });
  const records = telemetryRecords();
  assert.equal(records[0]?.retries, 2);
  assert.equal(records[1]?.inputTokens, null);
  const summary = telemetryAggregate();
  // The hit is traceable but chargeable totals count only the two real calls.
  assert.equal(summary.cacheHits, 1);
  assert.equal(summary.cacheBypasses, 1);
  assert.equal(summary.cacheMisses, 1);
  assert.equal(summary.requests, 2);
  assert.equal(summary.failures, 1);
  // Known tokens come only from the request that reported them.
  assert.equal(summary.inputTokens, 100);
  assert.equal(summary.outputTokens, 10);
  assert.equal(summary.unknownCount, 1);
  assert.equal(summary.durationMs, 120);
  assert.match(telemetrySummaryText(summary), /cache hits 1, misses 1/);
  resetTelemetry();
  assert.equal(telemetrySummaryText(), '');
});

test('reading and comparing a save produces no decision usage (R18)', () => {
  resetTelemetry();
  const saved = {
    savedAt: '2026-12-01T00:00:00.000Z',
    schemaVersion: 1,
    runId: 'run_a1b2c3d4',
    status: 'succeeded',
    model: 'jev',
    usageSummary: {
      at: '2026-12-01T00:01:00.000Z',
      requests: 3,
      failures: 0,
      unknownCount: 1,
      inputTokens: 300,
      outputTokens: 30,
      durationMs: 1234,
      cacheHits: 0,
      cacheMisses: 3,
      cacheBypasses: 0,
      byStage: {},
    },
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'NFL',
        games: { title: 'NFL', groups: [], decisions: [] },
        props: { title: 'Player props', groups: [], decisions: [] },
      },
    ],
  };
  const loaded = loadSavedSlate(saved);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  assert.equal(loaded.slate.usageSummary?.requests, 3);
  const dto = slateDto(loaded.slate, { runId: 'run_a1b2c3d4' });
  const compared = compareSlates(dto, dto, { left: 'Jev', right: 'Jev' });
  assert.ok(compared.rows.length >= 0);
  assert.deepEqual(telemetryRecords(), []);
  // A malformed summary fails the load instead of opening with bad numbers.
  const bad = loadSavedSlate({ ...saved, usageSummary: { ...saved.usageSummary, inputTokens: 'many' } });
  assert.equal(bad.ok, false);
  // Older saves without the field still load.
  const older = loadSavedSlate({ savedAt: saved.savedAt, title: 'NFL', groups: [] });
  assert.equal(older.ok, true);
});

test('dry-run estimate counts requests per stage without implying token charges (R18)', () => {
  assert.deepEqual(
    estimateDecisionRequests({ model: 'jev', rerankItems: 12, gamesClaims: 30, gamesBatches: 10, propsClaims: 120 }),
    { rerankRequests: 1, gamesVerifyRequests: 10, propsVerifyRequests: 3, totalRequests: 14 },
  );
  assert.deepEqual(
    estimateDecisionRequests({
      model: 'tail-jev',
      rerankItems: 12,
      gamesClaims: 30,
      gamesBatches: 10,
      propsClaims: 120,
    }),
    { rerankRequests: 12, gamesVerifyRequests: 30, propsVerifyRequests: 120, totalRequests: 162 },
  );
  assert.deepEqual(estimateDecisionRequests({ model: 'jev' }), {
    rerankRequests: 0,
    gamesVerifyRequests: 0,
    propsVerifyRequests: 0,
    totalRequests: 0,
  });
});

test('progress notes dedupe repeats and elapsed formats (R18)', () => {
  const messages: string[] = [];
  configureRun({ sink: (note) => messages.push(note.message) });
  try {
    info('Same note.');
    info('Same note.');
    info('Different note.');
    info('Same note.');
    problem('Same note.');
    assert.deepEqual(messages, ['Same note.', 'Different note.', 'Same note.', 'Same note.']);
    assert.ok(runElapsedMs() >= 0);
    assert.equal(formatElapsed(0), '0s');
    assert.equal(formatElapsed(12_000), '12s');
    assert.equal(formatElapsed(65_000), '1m05s');
  } finally {
    resetRun();
  }
});

test('verify progress reports claims only after the chunk completes (R18)', async () => {
  const restore = tailEnv();
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  resetTelemetry();
  const notes: Array<{ message: string; completed?: number; total?: number }> = [];
  configureRun({ sink: (note) => notes.push(note) });
  globalThis.fetch = async () =>
    Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
        },
      },
    });
  try {
    const claims = ['a', 'b'].map((id) => ({ id, claim: `${id} wins.`, evidence: 'facts' }));
    await verifyAll(claims, resolveRiskPolicy(50), { stage: 'games-verify', league: 'NFL', sport: 'football_nfl' });
    const checking = notes.filter((n) => n.message.startsWith('Checking'));
    assert.ok(checking.length > 0);
    // No note claims the chunk is done before any claim completed.
    assert.ok(checking.every((n) => (n.completed ?? 0) >= 1));
    assert.ok(checking.every((n) => /elapsed\)$/.test(n.message)));
    assert.equal(checking.at(-1)?.completed, 2);
    assert.equal(checking.at(-1)?.total, 2);
  } finally {
    resetRun();
    resetDecisionBreaker();
    resetTelemetry();
    restore();
  }
});

test('timed records a stage and still records a thrown stage before rethrowing (FI-8)', async () => {
  resetTiming({ model: 'jev', day: '2026-12-15' });
  const value = await timed('briefs', 'NFL', async () => 42);
  assert.equal(value, 42);
  await assert.rejects(
    timed('odds', 'NFL', async () => {
      throw new Error('book down');
    }),
    /book down/,
  );
  const entries = timingEntries();
  assert.equal(entries.length, 2);
  assert.equal(entries[0]?.stage, 'briefs');
  assert.equal(entries[0]?.model, 'jev');
  assert.equal(entries[0]?.day, '2026-12-15');
  assert.ok((entries[0]?.ms ?? -1) >= 0);
  assert.equal(entries[1]?.stage, 'odds');
  assert.equal(timingSportTotals().get('NFL'), (entries[0]?.ms ?? 0) + (entries[1]?.ms ?? 0));
  resetTiming();
});

test('flush appends one JSON line per run, and TIMING_LOG_PATH is honored (FI-8)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'parlay-timing-'));
  const file = join(dir, 'timing.jsonl');
  const previous = { path: process.env.TIMING_LOG_PATH, flag: process.env.TIMING_LOG };
  process.env.TIMING_LOG_PATH = file;
  delete process.env.TIMING_LOG;
  try {
    resetTiming({ model: 'tail-jev', day: '2026-12-15' });
    await timed('verify', 'NBA', async () => undefined);
    assert.equal(await flushTimingLog(), 1);
    resetTiming({ model: 'tail-jev', day: '2026-12-16' });
    await timed('odds', 'NBA', async () => undefined);
    assert.equal(await flushTimingLog(), 1);
    const lines = (await readFile(file, 'utf8')).trim().split('\n');
    assert.equal(lines.length, 2);
    const runs = parseTimingLines(lines.join('\n'));
    assert.equal(runs.length, 2);
    assert.equal(runs[0]?.[0]?.day, '2026-12-15');
    assert.equal(runs[1]?.[0]?.stage, 'odds');
    // TIMING_LOG=0 writes nothing.
    process.env.TIMING_LOG = '0';
    resetTiming({ model: 'jev', day: '2026-12-17' });
    await timed('verify', 'NBA', async () => undefined);
    assert.equal(await flushTimingLog(), 0);
    assert.equal((await readFile(file, 'utf8')).trim().split('\n').length, 2);
  } finally {
    resetTiming();
    if (previous.path == null) delete process.env.TIMING_LOG_PATH;
    else process.env.TIMING_LOG_PATH = previous.path;
    if (previous.flag == null) delete process.env.TIMING_LOG;
    else process.env.TIMING_LOG = previous.flag;
    await rm(dir, { recursive: true, force: true });
  }
});

test('npm run timing summarizes medians and the slowest stages over the last N runs (FI-8)', () => {
  assert.equal(median([30, 10, 20]), 20);
  assert.equal(median([10, 20]), 15);
  assert.equal(median([]), 0);
  const entry = (sport: string, stage: string, ms: number, at: string) => ({
    at,
    model: 'jev',
    day: '2026-12-15',
    sport,
    stage,
    ms,
    cached: null,
  });
  const runs = [
    [entry('NFL', 'verify', 100, '2026-12-13T00:00:00Z'), entry('NFL', 'odds', 900, '2026-12-13T00:00:00Z')],
    [entry('NFL', 'verify', 300, '2026-12-14T00:00:00Z')],
    [entry('NFL', 'verify', 200, '2026-12-15T00:00:00Z'), entry('NBA', 'briefs', 50, '2026-12-15T00:00:00Z')],
  ];
  const summary = summarizeTiming(runs, 2);
  assert.equal(summary.runCount, 2);
  const verify = summary.rows.find((r) => r.sport === 'NFL' && r.stage === 'verify');
  assert.equal(verify?.medianMs, 250);
  assert.equal(verify?.runs, 2);
  // The 900ms odds entry is in the dropped run, so it is not the slowest kept.
  assert.equal(summary.slowest[0]?.ms, 300);
  assert.match(formatTimingSummary(summary, 2), /median 250ms over 2 runs/);
  assert.match(formatTimingSummary(summarizeTiming(runs, 10), 10), /last 3 runs/);
});
