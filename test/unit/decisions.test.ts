import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Value } from '@sinclair/typebox/value';
import { resolveDataPaths } from '../../core/paths.js';
import { configureRun, type RunNote, resetRun } from '../../core/progress.js';
import { executeSlate } from '../../core/run.js';
import {
  readStartArgs,
  requireRunKeys,
  rerank,
  resetDecisionBreaker,
  selectDecisionModel,
  verify,
} from '../../decisions/judge.js';
import { ESPN_DAY_HOURS, ESPN_INJURY_HOURS, espnCacheFresh, readEspnCache, writeEspnCache } from '../../espn/cache.js';
import {
  aliasTarget,
  clubKey,
  createEvidence,
  type GameBrief,
  matchKey,
  NFL_EVIDENCE,
  nameKey,
} from '../../espn/evidence.js';
import { createPlayers } from '../../espn/players.js';
import { resetEvidenceCaches } from '../../espn/runtime.js';
import {
  attachSpreads,
  betMgmCacheSize,
  betMgmSessionOpen,
  holdBetMgmSport,
  normalizeBetMgm,
} from '../../odds/betmgm.js';
import { bookLabel, postedMarket } from '../../odds/books.js';
import {
  type BookRead,
  buildCoverage,
  listSavedOdds,
  oddsCacheName,
  oddsGet,
  oddsReplayCommand,
  oddsRequestKey,
  oddsRequestSource,
  oddsSlateFamily,
  oddsSourceLabel,
  parseOddsBody,
  preferFreshRecord,
  recordMergedBook,
  resetMergedBooks,
  setOddsReplay,
} from '../../odds/cache.js';
import { caesarsDataUrl, caesarsFetch, hardEmptyCaesars, normalizeCaesars } from '../../odds/caesars.js';
import {
  bookCacheSize,
  bookEventId,
  booksFetch,
  compositeId,
  eventKeyOf,
  mergeBookEvents,
  mergePropEvent,
  placeholderEvent,
  resetBookReads,
  splitBookId,
} from '../../odds/direct.js';
import {
  draftKingsCacheSize,
  draftkingsFetch,
  hardEmptyDraftKings,
  normalizeDraftKings,
} from '../../odds/draftkings.js';
import {
  buildTeamIndex,
  chooseDriverBets,
  classifyProp,
  eventSides,
  fanduelFetch,
  hardEmptyFanDuel,
  marketOutcomes,
  pickBalanced,
  propOutcomes,
  resolvePostedName,
  resolveTeamName,
  sidesFromName,
  teamResolver,
} from '../../odds/fanduel/index.js';
import { balancedSpreads } from '../../odds/lines.js';
import { appendQuota, easternClock, quotaEntry, quotaLogFile } from '../../odds/quota.js';
import { loadPropBoard, type PropProfile, pickLayeredExtra } from '../../props/board.js';
import { acquireRunLock, releaseOwnedLock } from '../../scripts/lock.js';
import { scrubError, scrubText } from '../../scripts/scrub.js';
import { archiveStamp, saveDecisionSnapshot } from '../../scripts/snapshot.js';
import { readSavedSlateFile } from '../../scripts/view.js';
import { type JobRecord, JobSupervisor } from '../../server/jobs.js';
import { ProgressSchema } from '../../shared/contracts.js';
import { mapPool } from '../../slate/pool.js';
import { realExtra as mlbRealExtra } from '../../sports/baseball/index.js';
import { basketball, realExtra as nbaRealExtra } from '../../sports/basketball/index.js';
import { ncaaLeague } from '../../sports/football/ncaa.js';
import { nflLeague } from '../../sports/football/nfl.js';
import { realExtra as footballRealExtra } from '../../sports/football/props.js';
import { describeDriver, driverLine, driverLines, matchDriver, standingsSeason } from '../../sports/formula1/brief.js';
import { hockey, realExtra as nhlRealExtra } from '../../sports/hockey/index.js';
import {
  absenceText,
  applyFotmob,
  createFotmob,
  type FotmobLeague,
  matchClub,
  openAbsences,
  parseLeague,
  pickFixture,
} from '../../sports/soccer/fotmob.js';
import { soccer } from '../../sports/soccer/index.js';
import { headerText, type ScreenPage } from '../../ui/table.js';

process.env.QUOTA_LOG ??= '0';

import { DECISION_PROMPT_VERSION } from '../../decisions/judge.js';
import { compareSlates } from '../../shared/compare-rows.js';
import type { RowDto, SlateDto } from '../../shared/contracts.js';
import { loadSavedSlate, slateDto } from '../../shared/legacy.js';
import type { SavedBoard, SavedDecision } from '../../shared/saved-slate.js';
import {
  droppedCall,
  implied,
  type Judgment,
  moneylineSlip,
  spreadSlip,
  toDecimal,
  totalSlip,
} from '../../slate/board/index.js';
import { decisionRecord } from '../../slate/records.js';
import {
  easternDay,
  easternRange,
  kickoffCell,
  oddsStamp,
  scoreboardEvents,
  upcomingWindow,
} from '../../slate/window.js';
import { comparisonPages } from '../../ui/compare.js';
import {
  oddsDayOf,
  renderBoard,
  type SavedSlate,
  savedOddsLabel,
  slateHeaders,
  slatePages,
  statusLines,
} from '../../ui/screen.js';

import {
  collegeTeam,
  fixture,
  oddsGame,
  outcomes,
  progressRun,
  same,
  sampleLeague,
  withEnv,
  writeOdds,
} from './helpers.js';

test('start args accept model before or after the day', () => {
  assert.deepEqual(readStartArgs(['2026-11-15', 'model=tail-jev']), {
    day: '2026-11-15',
    model: 'tail-jev',
    odds: undefined,
    fresh: false,
  });
  assert.deepEqual(readStartArgs(['model=autojev', 'odds=2026-11-15']), {
    day: undefined,
    model: 'autojev',
    odds: '2026-11-15',
    fresh: false,
  });
  assert.deepEqual(readStartArgs(['--fresh', 'model=jev']), {
    day: undefined,
    model: 'jev',
    odds: undefined,
    fresh: true,
  });
  assert.throws(() => readStartArgs(['odds=2026-11-15', '--fresh']), /fresh/);
  assert.throws(() => readStartArgs(['odds=2026-11-15', '2026-11-16']), /not both/);
  assert.throws(() => readStartArgs(['odds=yesterday']), /YYYY-MM-DD/);
  assert.throws(() => readStartArgs(['11/20']), /Date must be a real YYYY-MM-DD/);
  assert.throws(() => readStartArgs(['--freshh']), /Unknown option "--freshh"/);
  assert.throws(() => readStartArgs(['2026-11-20', '2026-11-21']), /Pass one date/);
  // A real calendar day, leap years included; impossible dates fail (R09).
  assert.deepEqual(readStartArgs(['2028-02-29']), {
    day: '2028-02-29',
    model: 'jev',
    odds: undefined,
    fresh: false,
  });
  assert.throws(() => readStartArgs(['2026-02-30']), /real YYYY-MM-DD/);
  assert.throws(() => readStartArgs(['2025-02-29']), /real YYYY-MM-DD/);
  // An empty named argument fails instead of silently becoming live (R09).
  assert.throws(() => readStartArgs(['odds=']), /odds= needs/);
  assert.throws(() => readStartArgs(['model=']), /model= needs/);
});

test('start args accept risk= and reject an invalid or above-ceiling level', () => {
  assert.deepEqual(readStartArgs(['risk=90']), {
    day: undefined,
    model: 'jev',
    odds: undefined,
    fresh: false,
    risk: 90,
  });
  assert.throws(() => readStartArgs(['risk=']), /risk= needs/);
  assert.throws(() => readStartArgs(['risk=abc']), /whole number/);
  assert.throws(() => readStartArgs(['risk=50.5']), /whole number/);
  assert.throws(() => readStartArgs(['risk=101']), /whole number/);
  withEnv({ PARLAY_RISK_MAX: '60' }, () => {
    assert.equal(readStartArgs(['risk=60']).risk, 60);
    assert.throws(() => readStartArgs(['risk=70']), /limit of 60/);
  });
});

test('the actual start entry rejects a typo in non-TTY mode (R09)', async () => {
  const previousKey = process.env.TYPESAFE_API_KEY;
  delete process.env.TYPESAFE_API_KEY;
  const child = await new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
    const spawned = spawn(process.execPath, ['--import', 'tsx', 'scripts/start.ts', '--typo'], {
      env: { ...process.env, TYPESAFE_API_KEY: '' },
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    let stderr = '';
    spawned.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    spawned.on('error', reject);
    spawned.on('close', (code) => resolve({ code, stderr }));
  });
  assert.equal(child.code, 1);
  assert.match(child.stderr, /Unknown option "--typo"/);
  if (previousKey != null) process.env.TYPESAFE_API_KEY = previousKey;
});

test('keys are required before a run, and the odds key is not one of them', () => {
  withEnv(
    {
      ODDS_API_KEY: undefined,
      ODDS_SOURCE: undefined,
      TYPESAFE_API_KEY: 'present',
      AUTOJEV_URL: 'http://example.test',
      AUTOJEV_API_KEY: 'present',
    },
    () => {
      requireRunKeys('jev');
      requireRunKeys('jev');
    },
  );
  withEnv({ ODDS_API_KEY: 'present', TYPESAFE_API_KEY: undefined }, () => {
    assert.throws(() => requireRunKeys('jev'), /TYPESAFE_API_KEY/);
  });
  withEnv(
    {
      ODDS_API_KEY: 'present',
      AUTOJEV_URL: undefined,
      AUTOJEV_API_KEY: undefined,
    },
    () => {
      assert.throws(() => requireRunKeys('tail-jev'), /AUTOJEV_URL and AUTOJEV_API_KEY/);
    },
  );
});

test('one Autojev failure leaves the other claim', async () => {
  const original = globalThis.fetch;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      const error = new Error('timed out');
      error.name = 'TimeoutError';
      throw error;
    }
    return new Response(
      JSON.stringify({
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.91, contradicted: 0.04, unsupported: 0.05 },
          },
        },
      }),
    );
  };
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  try {
    const result = await verify({
      claims: [
        { id: 'a', claim: 'Chiefs win.', evidence: 'Chiefs are 8-2.' },
        { id: 'b', claim: 'Bills win.', evidence: 'Bills are 7-3.' },
      ],
      minConfidence: 0.8,
    });
    assert.equal(calls, 2);
    assert.deepEqual(
      result.checks.map((check) => check.id),
      ['b'],
    );
    assert.equal(result.checks[0]?.verdict, 'supported');
    assert.match(result.problem ?? '', /timed out/);
    assert.equal(result.stopped, undefined);
  } finally {
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('an invalid Autojev probability or a disagreeing choice is a contract failure (R10)', async () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  const answers: unknown[] = [
    // Over one, negative, NaN mass, and a choice that is not the maximum.
    {
      choice: 'supported',
      probabilities: { supported: 1.2, contradicted: -0.1, unsupported: -0.1 },
    },
    {
      choice: 'supported',
      probabilities: { supported: 0.6, contradicted: 0.5, unsupported: -0.1 },
    },
    {
      choice: 'supported',
      probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.02 },
    },
    {
      choice: 'contradicted',
      probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
    },
    {
      choice: 'supported',
      probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05, extra: 0.0 },
    },
    { choice: 'supported', probabilities: { supported: 0.6, contradicted: 0.3, unsupported: 0.1 } },
  ];
  let calls = 0;
  globalThis.fetch = async () => Response.json({ answers: { answer: answers[calls++] } });
  try {
    for (let index = 0; index < answers.length - 1; index++) {
      // Each case stands alone: the run breaker is not what this test exercises.
      resetDecisionBreaker();
      const result = await verify({
        claims: [{ id: `a${index}`, claim: 'Chiefs win.', evidence: 'Chiefs are 8-2.' }],
        minConfidence: 0.8,
      });
      assert.equal(result.checks.length, 0, `case ${index} must not produce a check`);
      assert.match(result.problem ?? '', /Autojev decide/);
    }
    // The last case is a valid distribution: it produces a check, and the
    // 0.60 support is a review, not a ready take.
    const valid = await verify({
      claims: [{ id: 'ok', claim: 'Chiefs win.', evidence: 'Chiefs are 8-2.' }],
      minConfidence: 0.8,
    });
    assert.equal(valid.checks.length, 1);
    assert.equal(valid.checks[0]?.verdict, 'supported');
    assert.equal(valid.checks[0]?.confidence, 0.6);
    assert.equal(valid.checks[0]?.status, 'review');
    // The batch contracts sit before any provider call.
    await assert.rejects(verify({ claims: [], minConfidence: 0.8 }), /at least one claim/);
    const claims = Array.from({ length: 101 }, (_, index) => ({
      id: `c${index}`,
      claim: 'x',
      evidence: 'y',
    }));
    await assert.rejects(verify({ claims, minConfidence: 0.8 }), /at most 100 claims/);
  } finally {
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('a Tail-Jev claim missing its chosen probability fails only that claim', async () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  const answers = [
    { choice: 'supported', probabilities: { contradicted: 0.5, unsupported: 0.5 } },
    {
      choice: 'supported',
      probabilities: { supported: 0.91, contradicted: 0.04, unsupported: 0.05 },
    },
  ];
  let calls = 0;
  globalThis.fetch = async () => Response.json({ answers: { answer: answers[calls++] } });
  try {
    resetDecisionBreaker();
    const result = await verify({
      claims: [
        { id: 'a', claim: 'Chiefs win.', evidence: 'Chiefs are 8-2.' },
        { id: 'b', claim: 'Bills win.', evidence: 'Bills are 7-3.' },
      ],
      minConfidence: 0.8,
    });
    assert.deepEqual(
      result.checks.map((check) => check.id),
      ['b'],
    );
    assert.equal(result.checks[0]?.confidence, 0.91);
    assert.match(result.problem ?? '', /Autojev decide/);
    assert.equal(result.stopped, undefined);
  } finally {
    globalThis.fetch = original;
    resetDecisionBreaker();
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('a provider error is scrubbed of the endpoint and key at the first boundary (R11)', async () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  process.env.AUTOJEV_URL = 'http://100.64.0.99:8443/v1';
  process.env.AUTOJEV_API_KEY = 'synthetic-autojev-key-do-not-leak';
  selectDecisionModel('tail-jev');
  const leak =
    'POST http://100.64.0.99:8443/v1/systemone Authorization=Bearer synthetic-autojev-key-do-not-leak body {"apiKey":"synthetic-autojev-key-do-not-leak"} <html>down</html>';
  globalThis.fetch = async () => new Response(leak, { status: 502 });
  try {
    resetDecisionBreaker();
    const result = await verify({
      claims: [{ id: 'a', claim: 'Chiefs win.', evidence: 'Chiefs are 8-2.' }],
      minConfidence: 0.8,
    });
    assert.equal(result.checks.length, 0);
    const problem = result.problem ?? '';
    assert.doesNotMatch(problem, /100\.64\.0\.99|8443|synthetic-autojev-key-do-not-leak/);
    assert.match(problem, /AUTOJEV_URL/);
    assert.match(problem, /AUTOJEV_API_KEY/);
  } finally {
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('three Autojev failures stop the rest of the checks', async () => {
  const original = globalThis.fetch;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    const error = new Error('down');
    error.name = 'TimeoutError';
    throw error;
  };
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  try {
    resetDecisionBreaker();
    const result = await verify({
      claims: ['a', 'b', 'c', 'd'].map((id) => ({ id, claim: id, evidence: 'facts' })),
      minConfidence: 0.8,
    });
    assert.equal(calls, 3);
    assert.equal(result.checks.length, 0);
    assert.equal(result.stopped, true);
    assert.match(result.problem ?? '', /Stopped checking after 3 failures in a row/);
  } finally {
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('the run breaker spans rank, Games, and Props verification and resets per run (R12)', async () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  let calls = 0;
  let failUntil = Infinity;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls <= failUntil) {
      const error = new Error('down');
      error.name = 'TimeoutError';
      throw error;
    }
    return Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
        },
      },
    });
  };
  const claim = { id: 'x', claim: 'Chiefs win.', evidence: 'Chiefs are 8-2.' };
  try {
    // League one: ranking fails three times in a row and the run breaker trips.
    resetDecisionBreaker();
    failUntil = 3;
    const ranked = await rerank({
      query: 'q',
      items: [
        { id: 'a', text: 'a' },
        { id: 'b', text: 'b' },
        { id: 'c', text: 'c' },
      ],
      topK: 8,
      minRelevance: 0.6,
    });
    assert.equal(ranked.stopped, true);
    const afterRank = calls;
    assert.equal(afterRank, 3);
    // League two: a later league's Games verification makes zero calls, and
    // the problem names the provider, not the league.
    const games = await verify({ claims: [claim], minConfidence: 0.8 });
    assert.equal(calls, afterRank);
    assert.equal(games.checks.length, 0);
    assert.match(games.problem ?? '', /Provider unavailable/);
    // Props verification in the same run also makes zero calls (R12).
    const props = await verify({ claims: [{ ...claim, id: 'y' }], minConfidence: 0.8 });
    assert.equal(calls, afterRank);
    assert.match(props.problem ?? '', /Provider unavailable/);
    // The next independent run starts with the breaker closed (R12).
    resetDecisionBreaker();
    failUntil = 0;
    const fresh = await verify({ claims: [claim], minConfidence: 0.8 });
    assert.equal(fresh.checks.length, 1);
    assert.equal(fresh.checks[0]?.verdict, 'supported');
    assert.ok(calls > afterRank);
  } finally {
    resetDecisionBreaker();
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('tail-jev rerank sums usage across its per-item calls (E10)', async () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  type UsageIn = { inputTokens?: number; outputTokens?: number } | undefined;
  let scenario: UsageIn[] = [];
  let calls = 0;
  globalThis.fetch = async () => {
    const usage = scenario[calls];
    calls += 1;
    const payload: Record<string, unknown> = { answers: { answer: { noul: 0.9 } } };
    if (usage) payload.usage = usage;
    return Response.json(payload);
  };
  const runRerank = async (usages: UsageIn[]) => {
    scenario = usages;
    calls = 0;
    resetDecisionBreaker();
    return rerank({
      query: 'q',
      items: [
        { id: 'a', text: 'a' },
        { id: 'b', text: 'b' },
        { id: 'c', text: 'c' },
      ],
      topK: 8,
      minRelevance: 0.6,
    });
  };
  try {
    const summed = await runRerank([
      { inputTokens: 10, outputTokens: 1 },
      { inputTokens: 20, outputTokens: 2 },
      { inputTokens: 30, outputTokens: 3 },
    ]);
    assert.deepEqual(summed.usage, { inputTokens: 60, outputTokens: 6 });
    const none = await runRerank([undefined, undefined, undefined]);
    assert.equal(none.usage, null);
    const middleOmitted = await runRerank([
      { inputTokens: 10, outputTokens: 1 },
      undefined,
      { inputTokens: 30, outputTokens: 3 },
    ]);
    assert.deepEqual(middleOmitted.usage, { inputTokens: 40, outputTokens: 4 });
    const partial = await runRerank([{ inputTokens: 10 }, { outputTokens: 2 }, { inputTokens: 30, outputTokens: 3 }]);
    assert.deepEqual(partial.usage, { inputTokens: 40, outputTokens: 5 });
  } finally {
    resetDecisionBreaker();
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('verification keeps the checks that finished before the breaker tripped (R12)', async () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return Response.json({
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
          },
        },
      });
    }
    const error = new Error('down');
    error.name = 'TimeoutError';
    throw error;
  };
  try {
    resetDecisionBreaker();
    const claims = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, claim: id, evidence: 'facts' }));
    const result = await verify({ claims, minConfidence: 0.8 });
    // One finished check stays, three failures trip the breaker, and the
    // remaining claim is never attempted.
    assert.equal(result.checks.length, 1);
    assert.equal(result.checks[0]?.id, 'a');
    assert.equal(calls, 4);
    assert.equal(result.stopped, true);
    // A second call in the same run fails fast with zero provider calls.
    const again = await verify({
      claims: [{ id: 'f', claim: 'f', evidence: 'facts' }],
      minConfidence: 0.8,
    });
    assert.equal(calls, 4);
    assert.equal(again.checks.length, 0);
    assert.match(again.problem ?? '', /Provider unavailable/);
  } finally {
    resetDecisionBreaker();
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('cancellation interrupts a pending decision call (R12)', async () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  process.env.AUTOJEV_URL = 'http://100.64.0.8/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  selectDecisionModel('tail-jev');
  const controller = new AbortController();
  configureRun({ signal: controller.signal });
  let abortedStarted = false;
  globalThis.fetch = (_input, init) =>
    new Promise((_, reject) => {
      abortedStarted = true;
      if (init?.signal?.aborted) {
        const error = new Error('The operation was aborted.');
        error.name = 'AbortError';
        reject(error);
        return;
      }
      init?.signal?.addEventListener('abort', () => {
        const error = new Error('The operation was aborted.');
        error.name = 'AbortError';
        reject(error);
      });
    });
  try {
    resetDecisionBreaker();
    const pending = verify({
      claims: [{ id: 'a', claim: 'Chiefs win.', evidence: 'facts' }],
      minConfidence: 0.8,
    });
    // Abort only once the fetch is actually pending: wait for the call.
    for (let tick = 0; tick < 50 && !abortedStarted; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    controller.abort();
    await assert.rejects(pending, (error: Error) => error.name === 'RunCancelled');
  } finally {
    resetRun();
    resetDecisionBreaker();
    globalThis.fetch = original;
    selectDecisionModel('jev');
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
  }
});

test('a decision input hash covers the provider, the prompt, the claim, and the evidence (R13)', () => {
  const base = {
    id: 'a:Team',
    eventId: 'a',
    market: 'moneyline' as const,
    matchup: 'Team at Team Opp',
    team: 'Team',
    opponent: 'Team Opp',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-05T18:00:00Z',
    book: 'FanDuel',
    americanPrice: -200,
    implied: 2 / 3,
    action: 'take' as const,
    actionLabel: 'Ready 0.90',
    slip: 'Take Team -200',
    comment: 'c',
    relevance: 0.9,
    verdict: 'supported' as const,
    confidence: 0.9,
    eligibility: 'e',
    warning: null,
    provider: 'jev',
    promptVersion: DECISION_PROMPT_VERSION,
  };
  const first = decisionRecord({ ...base, evidence: 'evidence text', claim: 'Team wins' });
  const same = decisionRecord({ ...base, evidence: 'evidence text', claim: 'Team wins' });
  const otherClaim = decisionRecord({ ...base, evidence: 'evidence text', claim: 'Team loses' });
  const otherEvidence = decisionRecord({ ...base, evidence: 'other evidence', claim: 'Team wins' });
  assert.equal(first.inputHash, same.inputHash);
  assert.notEqual(first.inputHash, otherClaim.inputHash);
  assert.notEqual(first.inputHash, otherEvidence.inputHash);
  // The input hash is not the evidence hash: the claim and the prompt ride in it too.
  assert.notEqual(first.inputHash, first.evidenceHash);
  assert.ok(first.evidenceHash);
});
