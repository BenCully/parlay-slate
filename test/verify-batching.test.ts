import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { resetDecisionBreaker, selectDecisionModel, verify } from '../decisions/judge.js';
import type { GameBrief, SideBrief } from '../espn/evidence.js';
import { configureRun, resetRun } from '../core/progress.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { buildBoard, VERIFY_WORKERS } from '../slate/board/index.js';
import { resolveRiskPolicy } from '../shared/risk.js';
import { easternDay, easternRange, oddsStamp } from '../slate/window.js';
import type { BoardSource } from '../sports/types.js';

function side(name: string): SideBrief {
  return {
    name,
    short: name,
    record: '1-0',
    rest: 'off a bye',
    injury: 'no significant injuries listed',
    margin: null,
    scored: null,
    allowed: null,
  };
}

function game(id: string, home: string, homePrice: number, away = `${home} Opp`, awayPrice = 150) {
  return {
    id,
    commence_time: oddsStamp(kickoff.toISOString()),
    home_team: home,
    away_team: away,
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: home, price: homePrice },
              { name: away, price: awayPrice },
            ],
          },
        ],
      },
    ],
  };
}

const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
const { from, to } = easternRange(easternDay(kickoff));
const oddsKey = 'americanfootball_nfl';
const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
const key = oddsRequestKey(url);

type SavedEnv = {
  dir?: string;
  cache?: string;
  source?: string;
  url?: string;
  autokeys?: string;
  typesafe?: string;
  fetch: typeof globalThis.fetch;
};

function saveEnv(): SavedEnv {
  return {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    url: process.env.AUTOJEV_URL,
    autokeys: process.env.AUTOJEV_API_KEY,
    typesafe: process.env.TYPESAFE_API_KEY,
    fetch: globalThis.fetch,
  };
}

function restoreEnv(saved: SavedEnv) {
  globalThis.fetch = saved.fetch;
  if (saved.dir == null) delete process.env.ODDS_CACHE_DIR;
  else process.env.ODDS_CACHE_DIR = saved.dir;
  if (saved.cache == null) delete process.env.ODDS_CACHE;
  else process.env.ODDS_CACHE = saved.cache;
  if (saved.source == null) delete process.env.ODDS_SOURCE;
  else process.env.ODDS_SOURCE = saved.source;
  if (saved.url == null) delete process.env.AUTOJEV_URL;
  else process.env.AUTOJEV_URL = saved.url;
  if (saved.autokeys == null) delete process.env.AUTOJEV_API_KEY;
  else process.env.AUTOJEV_API_KEY = saved.autokeys;
  if (saved.typesafe == null) delete process.env.TYPESAFE_API_KEY;
  else process.env.TYPESAFE_API_KEY = saved.typesafe;
}

function source(options: { risk?: number; policy?: ReturnType<typeof resolveRiskPolicy> } = {}) {
  const boardSource: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL batching' }),
    getBrief: async (leg) => ({
      text: 'rel=0.99',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props.',
  };
  return boardSource;
}

async function cacheGames(dir: string, body: unknown[]) {
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      source: 'the-odds-api',
      body,
    })}\n`,
  );
}

test('verify peak concurrency is 2 for Jev and 1 for Tail-Jev', async () => {
  assert.deepEqual(VERIFY_WORKERS, { jev: 2, 'tail-jev': 1 });
  const dir = await mkdtemp(`${tmpdir()}/parlay-concurrency-`);
  const saved = saveEnv();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  process.env.TYPESAFE_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  try {
    await cacheGames(dir, [
      game('c1', 'ConcA', -200),
      game('c2', 'ConcB', -200),
      game('c3', 'ConcC', -200),
      game('c4', 'ConcD', -200),
    ]);
    // Tail-Jev: choice requests are one claim at a time, peak 1.
    selectDecisionModel('tail-jev');
    resetDecisionBreaker();
    let active = 0;
    let peak = 0;
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        state?: { item?: string; claim?: string };
        questions?: { answer?: { type?: string } };
      };
      if (body.questions?.answer?.type === 'noul') return Response.json({ answers: { answer: { noul: 0.99 } } });
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      return Response.json({
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.85, contradicted: 0.1, unsupported: 0.05 },
          },
        },
      });
    };
    const tail = await buildBoard(source(), undefined, { includeProps: false });
    assert.equal(tail.decisions?.length, 12);
    assert.equal(tail.decisions?.filter((decision) => decision.market === 'moneyline').length, 4);
    assert.equal(peak, 1);

    // Jev: two workers dispatch two Games verify requests at once, peak 2.
    selectDecisionModel('jev');
    resetDecisionBreaker();
    active = 0;
    peak = 0;
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        questions?: Record<string, unknown>;
      };
      const keys = Object.keys(body.questions ?? {});
      if (keys[0]?.startsWith('item_')) {
        return Response.json({
          model: 'jev-test',
          usage: { input_tokens: 1, output_tokens: 1 },
          answers: Object.fromEntries(keys.map((name) => [name, { type: 'noul', noul: 0.99 }])),
        });
      }
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      return Response.json({
        model: 'jev-test',
        usage: { input_tokens: 1, output_tokens: 1 },
        answers: Object.fromEntries(
          keys.map((name) => [
            name,
            {
              type: 'choice',
              choice: 'supported',
              confidence: 0.85,
              probabilities: { supported: 0.85, contradicted: 0.1, unsupported: 0.05 },
            },
          ]),
        ),
      });
    };
    const jev = await buildBoard(source(), undefined, { includeProps: false });
    assert.equal(jev.decisions?.length, 12);
    assert.equal(jev.decisions?.filter((decision) => decision.market === 'moneyline').length, 4);
    assert.equal(peak, 2);
  } finally {
    resetDecisionBreaker();
    resetRun();
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    restoreEnv(saved);
    await rm(dir, { recursive: true, force: true });
  }
});

test('breaker trip stops new dispatches and keeps the already failed rows as No call', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-breaker-dispatch-`);
  const saved = saveEnv();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  try {
    await cacheGames(dir, [
      game('b1', 'BreakerA', -200),
      game('b2', 'BreakerB', -200),
      game('b3', 'BreakerC', -200),
      game('b4', 'BreakerD', -200),
    ]);
    let choiceCalls = 0;
    const attempted: string[] = [];
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        state?: { item?: string; claim?: string };
        questions?: { answer?: { type?: string } };
      };
      if (body.questions?.answer?.type === 'noul') return Response.json({ answers: { answer: { noul: 0.99 } } });
      choiceCalls += 1;
      attempted.push(body.state?.claim ?? '');
      const error = new Error('timed out');
      error.name = 'TimeoutError';
      throw error;
    };
    const board = await buildBoard(source(), undefined, { includeProps: false });
    assert.equal(choiceCalls, 3);
    assert.equal(attempted.length, 3);
    assert.equal(
      attempted.some((claim) => claim.includes('BreakerD')),
      false,
    );
    assert.equal(
      board.decisions?.every((decision) => (decision.market === 'moneyline' ? decision.action === 'no-call' : true)),
      true,
    );
    assert.match(board.note ?? '', /Provider unavailable/);
    assert.match(board.note ?? '', /stopped after 3 consecutive failures/);
  } finally {
    resetDecisionBreaker();
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    restoreEnv(saved);
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancel mid-batch rejects with RunCancelled and does not dispatch the next game', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-cancel-batch-`);
  const saved = saveEnv();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  const controller = new AbortController();
  configureRun({ signal: controller.signal });
  try {
    await cacheGames(dir, [game('k1', 'CancelA', -200), game('k2', 'CancelB', -200), game('k3', 'CancelC', -200)]);
    let choiceCalls = 0;
    let verifyStarted = false;
    globalThis.fetch = (_input, init) =>
      new Promise((resolve, reject) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          state?: { item?: string; claim?: string };
          questions?: { answer?: { type?: string } };
        };
        if (body.questions?.answer?.type === 'noul') {
          resolve(Response.json({ answers: { answer: { noul: 0.99 } } }));
          return;
        }
        choiceCalls += 1;
        verifyStarted = true;
        const abort = () => {
          const error = new Error('The operation was aborted.');
          error.name = 'AbortError';
          reject(error);
        };
        if (init?.signal?.aborted) {
          abort();
          return;
        }
        init?.signal?.addEventListener('abort', abort, { once: true });
      });
    const pending = buildBoard(source(), undefined, { includeProps: false });
    for (let tick = 0; tick < 50 && !verifyStarted; tick += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(verifyStarted, true);
    controller.abort();
    await assert.rejects(pending, (error: Error) => error.name === 'RunCancelled');
    assert.equal(choiceCalls, 1);
  } finally {
    resetRun();
    resetDecisionBreaker();
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    restoreEnv(saved);
    await rm(dir, { recursive: true, force: true });
  }
});

test('a raw zod parse failure reads as a short board-note sentence (L-8)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-parse-note-`);
  const saved = saveEnv();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.TYPESAFE_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('jev');
  resetDecisionBreaker();
  try {
    await cacheGames(dir, [game('z1', 'ZodClub', -200)]);
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        questions?: Record<string, unknown>;
      };
      const keys = Object.keys(body.questions ?? {});
      if (keys[0]?.startsWith('item_')) {
        return Response.json({
          model: 'jev-test',
          usage: { input_tokens: 1, output_tokens: 1 },
          answers: Object.fromEntries(keys.map((name) => [name, { type: 'noul', noul: 0.99 }])),
        });
      }
      return Response.json({
        model: 'jev-test',
        usage: { input_tokens: 1, output_tokens: 1 },
        answers: Object.fromEntries(
          keys.map((name) => [
            name,
            {
              type: 'choice',
              choice: 'supported',
              confidence: 0.85,
              probabilities: { supported: 'bad', contradicted: 0.1, unsupported: 0.05 },
            },
          ]),
        ),
      });
    };
    const board = await buildBoard(source(), undefined, { includeProps: false });
    assert.match(board.note ?? '', /The decision check failed\./);
    assert.equal(/invalid input|received string|expected number|zod|"expected"/i.test(board.note ?? ''), false);
  } finally {
    resetDecisionBreaker();
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    restoreEnv(saved);
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard note and no-op at floors >= 0.55 (L-1, M-5)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-guard-note-`);
  const saved = saveEnv();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  try {
    await cacheGames(dir, [
      game('collide', 'CollideHome', -160, 'CollideAway', -155),
      game('single', 'OneHome', -200, 'OneAway', 150),
    ]);
    globalThis.fetch = async () =>
      Response.json({
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.85, contradicted: 0.1, unsupported: 0.05 },
          },
        },
      });
    const notes: string[] = [];
    configureRun({
      sink: (note) => {
        if (note.message) notes.push(note.message);
      },
    });
    for (const risk of [75, 50, 25, 0]) {
      notes.length = 0;
      const board = await buildBoard(source(), undefined, {
        includeProps: false,
        policy: resolveRiskPolicy(risk),
      });
      const text = board.groups
        .flat()
        .map((row) => row[0])
        .join(' ');
      if (risk === 75 || risk === 50) {
        assert.equal(text.includes('CollideHome'), true);
        assert.equal(text.includes('CollideAway'), false);
        assert.equal(text.includes('OneHome'), true);
        assert.equal(text.includes('OneAway'), false);
        assert.match(board.note ?? '', /1 near-even game kept its favorite only\./);
        assert.match(notes.join(' '), /1 near-even game kept its favorite only/);
      } else {
        // At floor 0.65 and 0.70 no both-side collision is priced; the guard removes nothing.
        assert.equal(text.includes('CollideHome'), false);
        assert.equal(text.includes('CollideAway'), false);
        if (risk === 25) assert.equal(text.includes('OneHome'), true);
        else assert.equal(text.includes('OneHome'), false);
        assert.equal((board.note ?? '').includes('near-even'), false);
        assert.equal(
          notes.some((line) => line.includes('near-even')),
          false,
        );
      }
    }
  } finally {
    resetRun();
    resetDecisionBreaker();
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    restoreEnv(saved);
    await rm(dir, { recursive: true, force: true });
  }
});
