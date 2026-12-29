import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { selectDecisionModel } from '../../decisions/judge.js';
import { writeEspnCache } from '../../espn/cache.js';
import type { SideBrief } from '../../espn/evidence.js';
import {
  loadMarketOpens,
  marketOpenEnabled,
  marketOpenFor,
  parseOfficials,
  parsePickcenter,
  summaryUrl,
} from '../../espn/summary.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../../odds/cache.js';
import { acceptedMarketOpen, marketMoveText, spreadOpenedLabel } from '../../shared/market-open.js';
import { officialsLine } from '../../shared/officials.js';
import { resolveRiskPolicy } from '../../shared/risk.js';
import type { SavedDecision } from '../../shared/saved-slate.js';
import { buildBoard } from '../../slate/board/index.js';
import { easternDay, easternRange, oddsStamp } from '../../slate/window.js';
import type { BoardSource } from '../../sports/types.js';

const FIXTURES = new URL('../fixtures/espn/', import.meta.url);
const STAMP = '2026-12-28T18:00:00.000Z';
const SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard';

async function fixture(name: string) {
  return JSON.parse(await readFile(new URL(name, FIXTURES), 'utf8')) as unknown;
}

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

test('parsePickcenter reads pregame close as the current price', async () => {
  const parsed = parsePickcenter(await fixture('summary-nba-pregame-pickcenter.json'), STAMP);
  assert.ok(parsed);
  assert.equal(parsed.provider, 'DraftKings');
  assert.deepEqual(parsed.moneyline.home, {
    openPrice: -365,
    openPoint: null,
    currentPrice: -345,
    currentPoint: null,
  });
  assert.equal(parsed.moneyline.away.openPrice, 291);
  assert.equal(parsed.moneyline.away.currentPrice, 275);
  assert.deepEqual(parsed.spread.home, {
    openPrice: -110,
    openPoint: -5.5,
    currentPrice: -108,
    currentPoint: -4.5,
  });
  assert.equal(parsed.spread.away.openPoint, 5.5);
  assert.equal(parsed.total.over.openPoint, 218.5);
  assert.equal(parsed.total.over.currentPoint, 220.5);
  assert.equal(parsed.total.under.openPoint, 218.5);
});

test('parsePickcenter uses live as the current price after the game starts', async () => {
  const parsed = parsePickcenter(await fixture('summary-nba-live-pickcenter.json'), STAMP);
  assert.ok(parsed);
  assert.equal(parsed.moneyline.home.openPrice, -236);
  assert.equal(parsed.moneyline.home.currentPrice, -1180);
  assert.notEqual(parsed.moneyline.home.currentPrice, -179);
  assert.equal(parsed.spread.home.currentPoint, -13.5);
  assert.notEqual(parsed.spread.home.currentPoint, -4.5);
  assert.equal(parsed.total.over.currentPoint, 217.5);
  assert.equal(parsed.total.under.currentPrice, -117);
});

test('parsePickcenter leaves the current price null when live odds are OFF', async () => {
  const parsed = parsePickcenter(await fixture('summary-nba-live-off.json'), STAMP);
  assert.ok(parsed);
  assert.equal(parsed.moneyline.home.openPrice, -416);
  assert.equal(parsed.moneyline.home.currentPrice, null);
  assert.notEqual(parsed.moneyline.home.currentPrice, -394);
  assert.equal(parsed.moneyline.away.openPrice, 330);
  assert.equal(parsed.moneyline.away.currentPrice, null);
  assert.equal(parsed.spread.home.openPoint, -7.5);
  assert.equal(parsed.spread.home.currentPoint, null);
  assert.notEqual(parsed.spread.home.currentPoint, -6.5);
  assert.equal(parsed.spread.home.currentPrice, -112);
  assert.equal(parsed.spread.away.currentPoint, 9.5);
  const event = { home: 'Home Club', away: 'Away Club', swapped: false, lines: parsed, officials: null };
  const money = marketOpenFor({ market: 'moneyline', team: 'Home Club', side: null }, event);
  const spread = marketOpenFor({ market: 'spread', team: 'Home Club', side: null }, event);
  assert.equal(money?.openPrice, -416);
  assert.equal(money?.currentPrice, null);
  assert.equal(marketMoveText(money), null);
  assert.equal(spread?.openPoint, -7.5);
  assert.equal(spread?.currentPoint, null);
  assert.equal(spreadOpenedLabel(spread), null);
});

test('parsePickcenter returns null when pickcenter is missing or not DraftKings', async () => {
  assert.equal(parsePickcenter(await fixture('summary-nba-no-pickcenter.json'), STAMP), null);
  assert.equal(parsePickcenter({ pickcenter: [] }, STAMP), null);
  assert.equal(
    parsePickcenter(
      {
        pickcenter: [
          {
            provider: { name: 'FanDuel' },
            moneyline: { home: { open: { odds: '-110' }, close: { odds: '-120' } } },
          },
        ],
      },
      STAMP,
    ),
    null,
  );
  assert.equal(parsePickcenter(null, STAMP), null);
});

const CREW = [
  { name: 'Scott Foster', position: 'Crew Chief' },
  { name: 'James Capers', position: null },
];

test('parseOfficials reads displayName and position, and returns null when none are posted', async () => {
  assert.deepEqual(parseOfficials(await fixture('summary-nba-pregame-pickcenter.json')), CREW);
  assert.equal(parseOfficials(await fixture('summary-nba-no-pickcenter.json')), null);
  assert.equal(parseOfficials(await fixture('summary-nba-live-pickcenter.json')), null);
  assert.equal(parseOfficials({ gameInfo: { officials: [] } }), null);
  assert.equal(parseOfficials({ gameInfo: { officials: [{ displayName: '  ' }, { fullName: 'No Display' }] } }), null);
  assert.deepEqual(
    parseOfficials({
      gameInfo: {
        officials: [
          { displayName: ' Scott Foster ', position: { displayName: ' Crew Chief ' } },
          { displayName: 'James Capers' },
          { displayName: '', position: { displayName: 'Umpire' } },
        ],
      },
    }),
    CREW,
  );
  assert.equal(officialsLine(CREW), 'Scott Foster (crew chief), James Capers.');
  assert.equal(officialsLine(null), null);
  assert.equal(officialsLine([]), null);
});

test('market move text uses implied probability for a moneyline and points for a spread', () => {
  assert.equal(
    marketMoveText({
      provider: 'DraftKings',
      market: 'moneyline',
      openPrice: -365,
      openPoint: null,
      currentPrice: -345,
      currentPoint: null,
      observedAt: STAMP,
    }),
    'DraftKings opened -365, now -345 (implied 78.5% → 77.5%)',
  );
  assert.equal(
    marketMoveText({
      provider: 'DraftKings',
      market: 'spread',
      openPrice: -110,
      openPoint: -5.5,
      currentPrice: -108,
      currentPoint: -4.5,
      observedAt: STAMP,
    }),
    'DraftKings opened -5.5, now -4.5',
  );
  assert.equal(
    spreadOpenedLabel({
      provider: 'DraftKings',
      market: 'spread',
      openPrice: -110,
      openPoint: -5.5,
      currentPrice: -108,
      currentPoint: -4.5,
      observedAt: STAMP,
    }),
    'Opened -5.5 → -4.5',
  );
  assert.equal(
    spreadOpenedLabel({
      provider: 'DraftKings',
      market: 'spread',
      openPrice: -110,
      openPoint: -5.5,
      currentPrice: -110,
      currentPoint: -5.5,
      observedAt: STAMP,
    }),
    null,
  );
  assert.equal(marketMoveText(undefined), null);
  assert.equal(spreadOpenedLabel(null), null);
  assert.equal(acceptedMarketOpen({ provider: 'FanDuel', market: 'moneyline' }), undefined);
});

test('PARLAY_MARKET_OPEN defaults on and 0 skips the summary read', async () => {
  const previous = process.env.PARLAY_MARKET_OPEN;
  const original = globalThis.fetch;
  delete process.env.PARLAY_MARKET_OPEN;
  try {
    assert.equal(marketOpenEnabled(), true);
    process.env.PARLAY_MARKET_OPEN = '0';
    assert.equal(marketOpenEnabled(), false);
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      throw new Error('network must not run');
    };
    const opens = await loadMarketOpens({
      scoreboard: SCOREBOARD,
      day: '2026-12-28',
      games: [{ eventId: 'game-1', home: 'Home Club', away: 'Away Club', commence: STAMP }],
    });
    assert.equal(opens.size, 0);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
    if (previous == null) delete process.env.PARLAY_MARKET_OPEN;
    else process.env.PARLAY_MARKET_OPEN = previous;
  }
});

test('a summary miss or a fetch error leaves the map empty', async () => {
  const previous = process.env.PARLAY_MARKET_OPEN;
  const original = globalThis.fetch;
  delete process.env.PARLAY_MARKET_OPEN;
  const empty = await fixture('summary-nba-no-pickcenter.json');
  const board = {
    events: [
      {
        id: '401',
        date: STAMP,
        competitions: [
          {
            competitors: [
              { homeAway: 'home', team: { displayName: 'Home Club' } },
              { homeAway: 'away', team: { displayName: 'Away Club' } },
            ],
          },
        ],
      },
    ],
  };
  try {
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes('/summary')) return Response.json(empty);
      if (url.includes('scoreboard')) return Response.json(board);
      throw new Error(`unexpected ${url}`);
    };
    const missed = await loadMarketOpens({
      scoreboard: SCOREBOARD,
      games: [{ eventId: 'game-1', home: 'Home Club', away: 'Away Club', commence: STAMP }],
    });
    assert.equal(missed.size, 0);
    globalThis.fetch = async () => {
      throw new Error('ESPN down');
    };
    const failed = await loadMarketOpens({
      scoreboard: SCOREBOARD,
      games: [{ eventId: 'game-1', home: 'Home Club', away: 'Away Club', commence: STAMP }],
    });
    assert.equal(failed.size, 0);
  } finally {
    globalThis.fetch = original;
    if (previous == null) delete process.env.PARLAY_MARKET_OPEN;
    else process.env.PARLAY_MARKET_OPEN = previous;
  }
});

test('loadMarketOpens caches the summary, keeps the pregame close, and reads officials from that body', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-espn-summary-`);
  const previous = {
    open: process.env.PARLAY_MARKET_OPEN,
    cache: process.env.ESPN_CACHE_DIR,
    fetch: globalThis.fetch,
  };
  delete process.env.PARLAY_MARKET_OPEN;
  process.env.ESPN_CACHE_DIR = dir;
  const pregame = await fixture('summary-nba-pregame-pickcenter.json');
  let summaries = 0;
  const board = {
    events: [
      {
        id: '401',
        date: STAMP,
        competitions: [
          {
            competitors: [
              { homeAway: 'away', team: { displayName: 'Home Club' } },
              { homeAway: 'home', team: { displayName: 'Away Club' } },
            ],
          },
        ],
      },
    ],
  };
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/summary')) {
      summaries += 1;
      return Response.json(pregame);
    }
    if (url.includes('scoreboard')) return Response.json(board);
    throw new Error(`unexpected ${url}`);
  };
  const games = [{ eventId: 'game-1', home: 'Home Club', away: 'Away Club', commence: STAMP }];
  try {
    assert.equal(summaryUrl(SCOREBOARD, '401')?.includes('/summary?event=401'), true);
    assert.equal(summaryUrl('https://example.com/scoreboard', '401'), null);
    const first = await loadMarketOpens({ scoreboard: SCOREBOARD, games });
    const second = await loadMarketOpens({ scoreboard: SCOREBOARD, games });
    assert.equal(summaries, 1);
    const home = first.get('game-1');
    assert.ok(home);
    assert.ok(home.lines);
    assert.equal(home.swapped, true);
    assert.equal(home.lines.moneyline.away.openPrice, 291);
    assert.deepEqual(home.officials, CREW);
    const quote = {
      market: 'moneyline',
      team: 'Home Club',
      side: null,
    };
    assert.equal(marketOpenFor(quote, home)?.openPrice, 291);
    assert.equal(marketOpenFor(quote, home)?.currentPrice, 275);
    assert.equal(second.get('game-1')?.lines?.moneyline.away.currentPrice, 275);
    assert.deepEqual(second.get('game-1')?.officials, CREW);
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.open == null) delete process.env.PARLAY_MARKET_OPEN;
    else process.env.PARLAY_MARKET_OPEN = previous.open;
    if (previous.cache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous.cache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a summary that lists officials but no opening line still uses one fetch', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-espn-officials-`);
  const previous = {
    open: process.env.PARLAY_MARKET_OPEN,
    cache: process.env.ESPN_CACHE_DIR,
    fetch: globalThis.fetch,
  };
  delete process.env.PARLAY_MARKET_OPEN;
  process.env.ESPN_CACHE_DIR = dir;
  let summaries = 0;
  const board = {
    events: [
      {
        id: '401',
        date: STAMP,
        competitions: [
          {
            competitors: [
              { homeAway: 'home', team: { displayName: 'Home Club' } },
              { homeAway: 'away', team: { displayName: 'Away Club' } },
            ],
          },
        ],
      },
    ],
  };
  const body = {
    gameInfo: {
      officials: [
        { displayName: 'Scott Foster', position: { displayName: 'Crew Chief' } },
        { displayName: 'James Capers' },
      ],
    },
  };
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/summary')) {
      summaries += 1;
      return Response.json(body);
    }
    if (url.includes('scoreboard')) return Response.json(board);
    throw new Error(`unexpected ${url}`);
  };
  const games = [{ eventId: 'game-1', home: 'Home Club', away: 'Away Club', commence: STAMP }];
  try {
    const first = await loadMarketOpens({ scoreboard: SCOREBOARD, games });
    const second = await loadMarketOpens({ scoreboard: SCOREBOARD, games });
    assert.equal(summaries, 1);
    assert.equal(first.get('game-1')?.lines, null);
    assert.deepEqual(first.get('game-1')?.officials, CREW);
    assert.deepEqual(second.get('game-1')?.officials, CREW);
    assert.equal(marketOpenFor({ market: 'moneyline', team: 'Home Club', side: null }, first.get('game-1')), null);
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.open == null) delete process.env.PARLAY_MARKET_OPEN;
    else process.env.PARLAY_MARKET_OPEN = previous.open;
    if (previous.cache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous.cache;
    await rm(dir, { recursive: true, force: true });
  }
});

function scoreboard(state: 'pre' | 'in' | 'post', where: 'competition' | 'event') {
  const status = { type: { state, completed: state === 'post' } };
  return {
    events: [
      {
        id: '401',
        date: STAMP,
        ...(where === 'event' ? { status } : {}),
        competitions: [
          {
            ...(where === 'competition' ? { status } : {}),
            competitors: [
              { homeAway: 'home', team: { displayName: 'Home Club' } },
              { homeAway: 'away', team: { displayName: 'Away Club' } },
            ],
          },
        ],
      },
    ],
  };
}

test('a cached pregame summary is not the current price after tip', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-espn-summary-`);
  const previous = {
    open: process.env.PARLAY_MARKET_OPEN,
    cache: process.env.ESPN_CACHE_DIR,
    fetch: globalThis.fetch,
  };
  delete process.env.PARLAY_MARKET_OPEN;
  process.env.ESPN_CACHE_DIR = dir;
  const pregame = await fixture('summary-nba-pregame-pickcenter.json');
  const live = await fixture('summary-nba-live-pickcenter.json');
  const url = summaryUrl(SCOREBOARD, '401');
  assert.ok(url);
  let summaries = 0;
  let state: 'pre' | 'in' | 'post' = 'pre';
  let where: 'competition' | 'event' = 'competition';
  globalThis.fetch = async (input) => {
    const href = String(input);
    if (href.includes('/summary')) {
      summaries += 1;
      if (summaries > 1) throw new Error('summary must not be fetched again');
      return Response.json(pregame);
    }
    if (href.includes('scoreboard')) return Response.json(scoreboard(state, where));
    throw new Error(`unexpected ${href}`);
  };
  const games = [{ eventId: 'game-1', home: 'Home Club', away: 'Away Club', commence: STAMP }];
  const current = async () => {
    const opens = await loadMarketOpens({ scoreboard: SCOREBOARD, games });
    return opens.get('game-1')?.lines?.moneyline.home.currentPrice ?? null;
  };
  try {
    assert.equal(await current(), -345);
    assert.equal(summaries, 1);
    state = 'in';
    assert.equal(await current(), null);
    assert.equal(summaries, 1);
    state = 'post';
    assert.equal(await current(), null);
    assert.equal(summaries, 1);
    where = 'event';
    state = 'in';
    assert.equal(await current(), null);
    assert.equal(summaries, 1);
    await writeEspnCache(url, live);
    assert.equal(await current(), -1180);
    assert.equal(summaries, 1);
    const priced = await loadMarketOpens({ scoreboard: SCOREBOARD, games });
    assert.equal(priced.get('game-1')?.lines?.moneyline.home.openPrice, -236);
    assert.equal(summaries, 1);
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.open == null) delete process.env.PARLAY_MARKET_OPEN;
    else process.env.PARLAY_MARKET_OPEN = previous.open;
    if (previous.cache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous.cache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildBoard stamps the opening line and leaves the book price and the ticket alone', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-market-open-board-`);
  const previous = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    hours: process.env.ODDS_CACHE_HOURS,
    url: process.env.AUTOJEV_URL,
    key: process.env.AUTOJEV_API_KEY,
    open: process.env.PARLAY_MARKET_OPEN,
    espn: process.env.ESPN_CACHE_DIR,
    fetch: globalThis.fetch,
  };
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const day = easternDay(kickoff);
  const { from, to } = easternRange(day);
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'basketball_nba';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_CACHE_HOURS = '87600';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  process.env.ESPN_CACHE_DIR = join(dir, 'espn');
  delete process.env.PARLAY_MARKET_OPEN;
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const pregame = await fixture('summary-nba-pregame-pickcenter.json');
  const scoreboard = {
    events: [
      {
        id: '401',
        date: commence,
        competitions: [
          {
            competitors: [
              { homeAway: 'home', team: { displayName: 'Home Club' } },
              { homeAway: 'away', team: { displayName: 'Away Club' } },
            ],
          },
        ],
      },
    ],
  };
  const key = oddsRequestKey(url);
  await writeFile(
    join(dir, `${key.hash}.json`),
    `${JSON.stringify({
      savedAt: STAMP,
      remaining: null,
      request: key.request,
      source: 'the-odds-api',
      body: [
        {
          id: 'game-1',
          commence_time: commence,
          home_team: 'Home Club',
          away_team: 'Away Club',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'Home Club', price: -300 },
                    { name: 'Away Club', price: 240 },
                  ],
                },
                {
                  key: 'spreads',
                  outcomes: [
                    { name: 'Home Club', price: -110, point: -6.5 },
                    { name: 'Away Club', price: -110, point: 6.5 },
                  ],
                },
                {
                  key: 'totals',
                  outcomes: [
                    { name: 'Over', price: -110, point: 220 },
                    { name: 'Under', price: -110, point: 220 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })}\n`,
  );
  let espnCalls = 0;
  globalThis.fetch = async (input, init) => {
    const urlText = String(input);
    if (urlText.includes('site.api.espn.com')) {
      espnCalls += 1;
      if (urlText.includes('/summary')) return Response.json(pregame);
      return Response.json(scoreboard);
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') return Response.json({ answers: { answer: { noul: 0.99 } } });
    return Response.json({
      answers: {
        answer: { choice: 'supported', probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 } },
      },
    });
  };
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    scoreboard: SCOREBOARD,
    window: async () => ({ from, to, label: 'NBA test' }),
    getBrief: async (leg) => ({ text: 'rel=0.99', pick: side(leg.team), opponent: side(leg.opponent) }),
    profile: null,
    propsNote: 'No props in this test.',
  };
  const comparable = (decisions: SavedDecision[]) =>
    decisions.map(({ marketOpen, officials, evidenceObservedAt, executionMs, ...rest }) => rest);
  try {
    const on = await buildBoard(source, day, { includeProps: false, policy: resolveRiskPolicy(50) });
    const onDecisions = on.decisions ?? [];
    const money = onDecisions.find((decision) => decision.market === 'moneyline');
    const spread = onDecisions.find((decision) => decision.market === 'spread');
    const total = onDecisions.find((decision) => decision.market === 'total');
    assert.ok(money && spread && total);
    assert.equal(money.americanPrice, -300);
    assert.equal(money.marketOpen?.openPrice, -365);
    assert.equal(money.marketOpen?.currentPrice, -345);
    assert.deepEqual(money.officials, CREW);
    assert.deepEqual(spread.officials, CREW);
    assert.deepEqual(total.officials, CREW);
    assert.equal(spread.point, -6.5);
    assert.equal(spread.marketOpen?.openPoint, -5.5);
    assert.equal(spread.marketOpen?.currentPoint, -4.5);
    assert.equal(total.point, 220);
    assert.equal(total.marketOpen?.openPoint, 218.5);
    assert.equal(total.marketOpen?.currentPoint, 220.5);
    assert.equal(JSON.stringify(on.groups).includes('-4.5'), false);
    assert.equal(JSON.stringify(on.groups).includes('220.5'), false);
    const callsWithFlag = espnCalls;
    assert.equal(callsWithFlag > 0, true);
    espnCalls = 0;
    process.env.PARLAY_MARKET_OPEN = '0';
    const off = await buildBoard(source, day, { includeProps: false, policy: resolveRiskPolicy(50) });
    assert.equal(espnCalls, 0);
    assert.equal(
      (off.decisions ?? []).every((decision) => decision.marketOpen == null && decision.officials == null),
      true,
    );
    assert.deepEqual(comparable(off.decisions ?? []), comparable(onDecisions));
    assert.deepEqual(off.groups, on.groups);
    assert.deepEqual(off.tickets, on.tickets);
    assert.deepEqual(off.ticketGroups, on.ticketGroups);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = previous.fetch;
    if (previous.dir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previous.dir;
    if (previous.cache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previous.cache;
    if (previous.source == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previous.source;
    if (previous.hours == null) delete process.env.ODDS_CACHE_HOURS;
    else process.env.ODDS_CACHE_HOURS = previous.hours;
    if (previous.url == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previous.url;
    if (previous.key == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previous.key;
    if (previous.open == null) delete process.env.PARLAY_MARKET_OPEN;
    else process.env.PARLAY_MARKET_OPEN = previous.open;
    if (previous.espn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous.espn;
    await rm(dir, { recursive: true, force: true });
  }
});
