import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import type { RankResult } from '../../decisions/judge.js';
import type { GameBrief, SideBrief } from '../../espn/evidence.js';
import { setOddsFresh, setOddsReplay } from '../../odds/cache.js';
import { SlateSchema } from '../../shared/contracts.js';
import { loadSavedSlate, slateDto } from '../../shared/legacy.js';
import { implied, pointsOffMedian } from '../../shared/parlay-math.js';
import type { SavedDecision, SavedSlate } from '../../shared/saved-slate.js';
import { gameDecisions, marketConsensus } from '../../slate/board/decisions.js';
import { getLegs, type Leg } from '../../slate/board/legs.js';
import type { Check } from '../../slate/board/verify.js';
import { easternDay, easternRange, oddsStamp } from '../../slate/window.js';
import { writeOdds } from './helpers.js';

function quote(book: string, americanPrice: number, point: number | null, market = 'moneyline') {
  return { market, book, americanPrice, point };
}

test('market consensus uses four books, two books, and omits a single book', () => {
  const four = marketConsensus({
    market: 'moneyline',
    point: null,
    book: 'FanDuel',
    americanPrice: -140,
    quotedAlternatives: [
      quote('FanDuel', -150, null),
      quote('FanDuel', -400, null),
      quote('DraftKings', -200, null),
      quote('BetMGM', 100, null),
      quote('Caesars', -110, null),
      quote('Hard Rock', -300, -3),
      quote('FanDuel', -130, null, 'spread'),
    ],
  });
  const probs = [-150, -200, 100, -110].map((price) => implied(price) ?? 0).sort((a, b) => a - b);
  assert.ok(four);
  assert.equal(four.books, 4);
  assert.equal(four.fairConsensus, null);
  assert.equal(four.medianImplied, (probs[1]! + probs[2]!) / 2);
  assert.equal(four.spreadImplied, probs[3]! - probs[0]!);

  const two = marketConsensus({
    market: 'moneyline',
    point: null,
    book: 'FanDuel',
    americanPrice: -150,
    quotedAlternatives: [quote('DraftKings', 100, null)],
  });
  const fan = implied(-150) ?? 0;
  const draft = implied(100) ?? 0;
  assert.deepEqual(two, {
    books: 2,
    medianImplied: (fan + draft) / 2,
    fairConsensus: null,
    spreadImplied: Math.abs(fan - draft),
  });

  assert.equal(
    marketConsensus({
      market: 'moneyline',
      point: null,
      book: 'FanDuel',
      americanPrice: -150,
      quotedAlternatives: [quote('FanDuel', -150, null)],
    }),
    undefined,
  );
  assert.equal(
    marketConsensus({
      market: 'spread',
      point: -3.5,
      book: 'FanDuel',
      americanPrice: -110,
      quotedAlternatives: [quote('FanDuel', -110, -3.5, 'spread'), quote('DraftKings', -115, -4, 'spread')],
    }),
    undefined,
  );
  assert.equal(
    marketConsensus({
      market: 'prop',
      point: 24.5,
      book: 'FanDuel',
      americanPrice: -120,
      quotedAlternatives: [],
    }),
    undefined,
  );
});

test('a book 3.2 points from the median is flagged and a smaller gap is not', () => {
  assert.equal(pointsOffMedian(0.632, 0.6), '3.2');
  assert.equal(pointsOffMedian(0.568, 0.6), '3.2');
  assert.equal(pointsOffMedian(0.63, 0.6), '3.0');
  assert.equal(pointsOffMedian(0.62, 0.6), null);
  assert.equal(pointsOffMedian(0.629, 0.6), null);
});

function decision(over: Partial<SavedDecision> = {}): SavedDecision {
  return {
    id: 'alpha:moneyline',
    eventId: 'event-nov-21',
    market: 'moneyline',
    matchup: 'Alpha at Beta',
    team: 'Alpha',
    opponent: 'Beta',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-11-21T18:00:00Z',
    book: 'FanDuel',
    americanPrice: -140,
    implied: 0.583,
    action: 'take',
    actionLabel: 'Ready 0.91',
    slip: 'Take Alpha -140',
    comment: 'supported',
    relevance: 0.8,
    verdict: 'supported',
    confidence: 0.91,
    eligibility: 'clears 0.80',
    evidenceHash: 'aaaa1111',
    warning: null,
    ...over,
  };
}

function slate(rows: SavedDecision[]): SavedSlate {
  return {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: rows },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
}

test('a bad consensus fails closed and a good one reaches the row', () => {
  const consensus = { books: 4, medianImplied: 0.55, fairConsensus: null, spreadImplied: 0.1 };
  const bad = loadSavedSlate(slate([decision({ consensus: { ...consensus, medianImplied: Number.NaN } })]));
  assert.equal(bad.ok, false);
  const missing = loadSavedSlate(
    slate([
      decision({ consensus: { books: 2, fairConsensus: null, spreadImplied: 0.1 } as SavedDecision['consensus'] }),
    ]),
  );
  assert.equal(missing.ok, false);

  const loaded = loadSavedSlate(slate([decision({ consensus }), decision({ id: 'alpha:prop', market: 'prop' })]));
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const dto = slateDto(loaded.slate, { runId: 'run_consensus01' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  const row = dto.sports[0]?.leagues[0]?.games.rows[0];
  if (!row || row.legacy) {
    assert.fail('expected a structured row');
    return;
  }
  assert.deepEqual(row.consensus, consensus);
  const older = dto.sports[0]?.leagues[0]?.games.rows[1];
  if (!older || older.legacy) {
    assert.fail('expected the older row');
    return;
  }
  assert.equal('consensus' in older, false);
});

test('over and under at 44.5 from two books do not produce one median', () => {
  const quotes = [
    { market: 'total', side: 'Over', book: 'FanDuel', americanPrice: -110, point: 44.5 },
    { market: 'total', side: 'Under', book: 'DraftKings', americanPrice: -110, point: 44.5 },
  ];
  assert.equal(
    marketConsensus({
      market: 'total',
      side: null,
      point: 44.5,
      book: null,
      americanPrice: null,
      quotedAlternatives: quotes,
    }),
    undefined,
  );
  assert.equal(
    marketConsensus({
      market: 'total',
      side: 'Over',
      point: 44.5,
      book: 'FanDuel',
      americanPrice: -110,
      quotedAlternatives: quotes,
    }),
    undefined,
  );
});

test('an under row medians the other books unders at that point', () => {
  const under = marketConsensus({
    market: 'total',
    side: 'Under',
    point: 44.5,
    book: 'FanDuel',
    americanPrice: -115,
    quotedAlternatives: [
      { market: 'total', side: 'Over', book: 'FanDuel', americanPrice: -105, point: 44.5 },
      { market: 'total', side: 'Under', book: 'FanDuel', americanPrice: -115, point: 44.5 },
      { market: 'total', side: 'Over', book: 'DraftKings', americanPrice: -130, point: 44.5 },
      { market: 'total', side: 'Under', book: 'DraftKings', americanPrice: -110, point: 44.5 },
      { market: 'total', side: 'Over', book: 'BetMGM', americanPrice: -140, point: 44.5 },
      { market: 'total', side: 'Under', book: 'BetMGM', americanPrice: -105, point: 44.5 },
      { market: 'total', side: 'Under', book: 'Caesars', americanPrice: -120, point: 41.5 },
    ],
  });
  const probs = [-115, -110, -105].map((price) => implied(price) ?? 0).sort((a, b) => a - b);
  assert.ok(under);
  assert.equal(under.books, 3);
  assert.equal(under.fairConsensus, null);
  assert.equal(under.medianImplied, probs[1]);
  assert.equal(under.spreadImplied, (probs[2] ?? 0) - (probs[0] ?? 0));
});

test('a total quote with no side is left out', () => {
  assert.equal(
    marketConsensus({
      market: 'total',
      side: 'Under',
      point: 44.5,
      book: 'FanDuel',
      americanPrice: -110,
      quotedAlternatives: [{ market: 'total', book: 'DraftKings', americanPrice: -110, point: 44.5 }],
    }),
    undefined,
  );
});

test('moneyline and spread quotes still median when the row side is not the team', () => {
  const money = marketConsensus({
    market: 'moneyline',
    side: null,
    point: null,
    book: 'FanDuel',
    americanPrice: -150,
    quotedAlternatives: [{ market: 'moneyline', side: 'Chiefs', book: 'DraftKings', americanPrice: -160, point: null }],
  });
  assert.equal(money?.books, 2);
  assert.equal(money?.fairConsensus, null);
  const spread = marketConsensus({
    market: 'spread',
    side: 'favorite',
    point: -3.5,
    book: 'FanDuel',
    americanPrice: -110,
    quotedAlternatives: [{ market: 'spread', side: 'Chiefs', book: 'DraftKings', americanPrice: -115, point: -3.5 }],
  });
  assert.equal(spread?.books, 2);
  assert.equal(spread?.fairConsensus, null);
});

function sideBrief(name: string): SideBrief {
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

function gameBrief(name: string, opponent: string): GameBrief {
  return { text: 'brief', pick: sideBrief(name), opponent: sideBrief(opponent) };
}

function totalCheck(supported: number): Check {
  return {
    verdict: 'supported',
    confidence: supported,
    status: 'ready',
    probabilities: { supported, contradicted: 0.1, unsupported: Math.max(0, 0.9 - supported) },
  };
}

function totalDecisions(leg: Leg, over: Check | undefined, under: Check | undefined) {
  const ranked: RankResult = { items: [], scored: [], providerModel: null, usage: null, executionMs: 0 };
  return gameDecisions(
    leg,
    gameBrief(leg.team, leg.opponent),
    { kind: 'dropped', relevance: 0.4, reason: 'gate' },
    undefined,
    undefined,
    over,
    under,
    (name) => name,
    false,
    false,
    null,
    'evidence',
    {
      sport: 'americanfootball_nfl',
      league: 'NFL',
      provider: 'jev',
      promptVersion: '3',
      gates: {
        favoriteMin: 0.6,
        rerankMin: 0.6,
        topK: 8,
        verifyMin: 0.8,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
      },
      quoteAt: '2026-11-21T12:00:00.000Z',
      quoteState: 'cached',
      evidenceObservedAt: '2026-11-21T12:00:00.000Z',
      evidenceCutoff: '2026-11-21T18:00:00.000Z',
    },
    ranked,
    new Map(),
    null,
    null,
  ).decisions;
}

test('total quotes keep one over and one under, and a no-call total publishes no mixed median', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-total-side-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const oddsKey = 'americanfootball_nfl';
  const url =
    `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds` +
    `?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  setOddsFresh(false);
  const game = {
    id: 'game-total',
    commence_time: oddsStamp(kickoff.toISOString()),
    home_team: 'Home',
    away_team: 'Away',
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'Home', price: -200 },
              { name: 'Away', price: 170 },
            ],
          },
          {
            key: 'spreads',
            outcomes: [
              { name: 'Home', price: -110, point: -3.5 },
              { name: 'Away', price: -110, point: 3.5 },
            ],
          },
          {
            key: 'totals',
            outcomes: [
              { name: 'Over', price: -105, point: 44.5 },
              { name: 'Under', price: -115, point: 44.5 },
            ],
          },
        ],
      },
      {
        key: 'draftkings',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'Away', price: 180 },
              { name: 'Home', price: -210 },
            ],
          },
          {
            key: 'spreads',
            outcomes: [
              { name: 'Away', price: -105, point: 3.5 },
              { name: 'Home', price: -115, point: -3.5 },
            ],
          },
          {
            key: 'totals',
            outcomes: [
              { name: 'Under', price: -110, point: 44.5 },
              { name: 'Over', price: -130, point: 44.5 },
            ],
          },
        ],
      },
      {
        key: 'betmgm',
        markets: [
          {
            key: 'totals',
            outcomes: [
              { name: 'Over', price: -140, point: 44.5 },
              { name: 'Under', price: -105, point: 44.5 },
            ],
          },
        ],
      },
      {
        key: 'williamhill_us',
        markets: [
          {
            key: 'totals',
            outcomes: [{ name: 'Over', price: -120, point: 44.5 }],
          },
        ],
      },
    ],
  };
  try {
    await writeOdds(dir, url, new Date().toISOString(), [game]);
    const { legs } = await getLegs(oddsKey, from, to, false, false);
    const leg = legs.find((item) => item.team === 'Home');
    assert.ok(leg);
    assert.deepEqual(
      leg.alternatives.filter((alt) => alt.market === 'total'),
      [
        { market: 'total', side: 'Over', book: 'FanDuel', americanPrice: -105, point: 44.5 },
        { market: 'total', side: 'Over', book: 'DraftKings', americanPrice: -130, point: 44.5 },
        { market: 'total', side: 'Over', book: 'BetMGM', americanPrice: -140, point: 44.5 },
        { market: 'total', side: 'Over', book: 'Caesars', americanPrice: -120, point: 44.5 },
        { market: 'total', side: 'Under', book: 'FanDuel', americanPrice: -115, point: 44.5 },
        { market: 'total', side: 'Under', book: 'DraftKings', americanPrice: -110, point: 44.5 },
        { market: 'total', side: 'Under', book: 'BetMGM', americanPrice: -105, point: 44.5 },
      ],
    );
    assert.equal(
      leg.alternatives.some((alt) => alt.market === 'total' && alt.americanPrice === 0),
      false,
    );
    assert.deepEqual(
      leg.alternatives.filter((alt) => alt.market === 'moneyline'),
      [
        { market: 'moneyline', side: 'Home', book: 'FanDuel', americanPrice: -200, point: null },
        { market: 'moneyline', side: 'Home', book: 'DraftKings', americanPrice: -210, point: null },
      ],
    );
    assert.deepEqual(
      leg.alternatives.filter((alt) => alt.market === 'spread'),
      [
        { market: 'spread', side: 'Home', book: 'FanDuel', americanPrice: -110, point: -3.5 },
        { market: 'spread', side: 'Home', book: 'DraftKings', americanPrice: -115, point: -3.5 },
      ],
    );

    const underRows = totalDecisions(leg, totalCheck(0.4), totalCheck(0.7));
    const under = underRows.find((row) => row.market === 'total');
    assert.ok(under);
    assert.equal(under.side, 'Under');
    assert.equal(under.action, 'take');
    const probs = [-115, -110, -105].map((price) => implied(price) ?? 0).sort((a, b) => a - b);
    assert.deepEqual(under.consensus, {
      books: 3,
      medianImplied: probs[1],
      fairConsensus: null,
      spreadImplied: (probs[2] ?? 0) - (probs[0] ?? 0),
    });
    assert.deepEqual(under.quotedAlternatives, [
      { market: 'total', side: 'Under', book: 'FanDuel', americanPrice: -115, point: 44.5 },
      { market: 'total', side: 'Under', book: 'DraftKings', americanPrice: -110, point: 44.5 },
      { market: 'total', side: 'Under', book: 'BetMGM', americanPrice: -105, point: 44.5 },
    ]);

    const noCallRows = totalDecisions(leg, undefined, undefined);
    const noCall = noCallRows.find((row) => row.market === 'total');
    assert.ok(noCall);
    assert.equal(noCall.side, null);
    assert.equal(noCall.americanPrice, null);
    assert.equal(noCall.action, 'no-call');
    assert.deepEqual(noCall.quotedAlternatives, []);
    assert.equal(noCall.consensus, undefined);
  } finally {
    setOddsReplay(null);
    setOddsFresh(false);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});
