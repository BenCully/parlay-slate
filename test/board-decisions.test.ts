import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { resetDecisionBreaker, selectDecisionModel } from '../decisions/judge.js';
import type { SideBrief } from '../espn/evidence.js';
import { oddsCacheName, oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { slateDto, stripFrozenAge } from '../shared/legacy.js';
import { resolveRiskPolicy } from '../shared/risk.js';
import type { SavedSlate } from '../shared/saved-slate.js';
import { buildBoard, cacheSentence } from '../slate/board/index.js';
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

test('a historical injury report unavailable warns on the moneyline row only (E9)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-e9-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'americanfootball_nfl';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'e9-stub-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const makeGame = (id: string, home: string) => ({
    id,
    commence_time: commence,
    home_team: home,
    away_team: `${home} Opp`,
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: home, price: -300 },
              { name: `${home} Opp`, price: 240 },
            ],
          },
          {
            key: 'spreads',
            outcomes: [
              { name: home, price: -110, point: -6.5 },
              { name: `${home} Opp`, price: -110, point: 6.5 },
            ],
          },
          {
            key: 'totals',
            outcomes: [
              { name: 'Over', price: -110, point: 44 },
              { name: 'Under', price: -110, point: 44 },
            ],
          },
        ],
      },
    ],
  });
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      body: [
        makeGame('hist', 'HistClub'),
        makeGame('opphist', 'OppHistClub'),
        makeGame('legacy', 'LegacyClub'),
        makeGame('clean', 'CleanClub'),
      ],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      return Response.json({ answers: { answer: { noul: 0.99 } } });
    }
    return Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.85, contradicted: 0.05, unsupported: 0.1 },
        },
      },
    });
  };
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL test' }),
    getBrief: async (leg) => {
      const pick = side(leg.team);
      const opponent = side(leg.opponent);
      if (leg.team === 'HistClub') pick.injury = 'historical injury report unavailable';
      if (leg.team === 'OppHistClub') opponent.injury = 'historical injury report unavailable';
      if (leg.team === 'LegacyClub') pick.injury = 'injury report unavailable (no ESPN team match)';
      return { text: 'rel=0.99', pick, opponent };
    },
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined, { league: 'NFL' });
    const byId = new Map((board.decisions ?? []).map((decision) => [decision.id, decision]));
    const histMoney = byId.get('hist:HistClub');
    assert.ok(histMoney);
    assert.equal(histMoney.warning, 'Injury status unknown: historical injury report unavailable.');
    const histSpread = byId.get('hist:HistClub:spread');
    assert.ok(histSpread);
    assert.equal(histSpread.warning, null);
    const histTotal = byId.get('hist:HistClub:total');
    assert.ok(histTotal);
    assert.equal(histTotal.warning, null);
    const oppHistMoney = byId.get('opphist:OppHistClub');
    assert.ok(oppHistMoney);
    assert.equal(oppHistMoney.warning, 'Injury status unknown: historical injury report unavailable.');
    const oppHistSpread = byId.get('opphist:OppHistClub:spread');
    assert.ok(oppHistSpread);
    assert.equal(oppHistSpread.warning, null);
    const oppHistTotal = byId.get('opphist:OppHistClub:total');
    assert.ok(oppHistTotal);
    assert.equal(oppHistTotal.warning, null);
    const legacyMoney = byId.get('legacy:LegacyClub');
    assert.ok(legacyMoney);
    assert.equal(legacyMoney.warning, 'Injury status unknown: injury report unavailable (no ESPN team match).');
    const cleanMoney = byId.get('clean:CleanClub');
    assert.ok(cleanMoney);
    assert.equal(cleanMoney.warning, null);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('duplicate alias listings of one game never pair into one ticket (R07)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r07-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'basketball_nba';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'r07-stub-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const game = (id: string, favorite: string, underdog: string) => ({
    id,
    commence_time: commence,
    home_team: favorite,
    away_team: underdog,
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: favorite, price: -300 },
              { name: underdog, price: 240 },
            ],
          },
        ],
      },
    ],
  });
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      // One game spelled two ways: the same fixture listed twice.
      body: [
        game('a1', 'LA Clippers', 'Sacramento Kings'),
        game('a2', 'Los Angeles Clippers', 'Sacramento Kings'),
        game('b1', 'Phoenix Suns', 'Portland Trail Blazers'),
      ],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      return Response.json({ answers: { answer: { noul: 0.99 } } });
    }
    return Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.85, contradicted: 0.05, unsupported: 0.1 },
        },
      },
    });
  };
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which team in that league is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NBA test' }),
    getBrief: async (leg) => ({
      text: 'rel=0.99',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined);
    const decisions = board.decisions ?? [];
    const moneylineRows = decisions.filter((decision) => decision.market === 'moneyline');
    assert.equal(moneylineRows.length, 2);
    assert.match(board.title, /2 upcoming games/);
    const clipperLegs = decisions.filter(
      (decision) => decision.market === 'moneyline' && decision.team.includes('Clippers'),
    );
    assert.equal(clipperLegs.length, 1);
    assert.equal(new Set(clipperLegs.map((decision) => decision.eventId)).size, 1);
    const tickets = board.tickets ?? [];
    assert.ok(tickets.length >= 1);
    const ids = new Set(clipperLegs.map((decision) => decision.id));
    for (const ticket of tickets) {
      const legs = ticket.legs.filter((leg) => leg.decisionId != null && ids.has(leg.decisionId));
      assert.equal(legs.length <= 1, true, 'a ticket paired two legs of the same game');
    }
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a same-teams doubleheader stays two games, and a ticket pairs one leg per game', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-doubleheader-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  // A fixed December 2026 day is already in the past, and started games are dropped.
  const day = easternDay(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000));
  const { from, to } = easternRange(day);
  const oddsKey = 'basketball_nba';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'dh-stub-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const game = (id: string, commence: string) => ({
    id,
    commence_time: commence,
    home_team: 'LA Clippers',
    away_team: 'Sacramento Kings',
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'LA Clippers', price: -300 },
              { name: 'Sacramento Kings', price: 240 },
            ],
          },
        ],
      },
    ],
  });
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      body: [game('dh-early', `${day}T18:00:00Z`), game('dh-late', `${day}T23:00:00Z`)],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      return Response.json({ answers: { answer: { noul: 0.99 } } });
    }
    return Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.85, contradicted: 0.05, unsupported: 0.1 },
        },
      },
    });
  };
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NBA team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NBA doubleheader' }),
    getBrief: async (leg) => ({
      text: 'rel=0.99',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined);
    assert.match(board.title, /2 upcoming games/);
    const decisions = (board.decisions ?? []).filter((row) => row.market === 'moneyline');
    assert.equal(decisions.length, 2);
    assert.deepEqual(decisions.map((row) => row.eventId).sort(), ['dh-early', 'dh-late']);
    const tickets = board.tickets ?? [];
    assert.ok(tickets.length >= 1);
    const paired = tickets.find(
      (ticket) =>
        ticket.legs.some((leg) => leg.eventId === 'dh-early') && ticket.legs.some((leg) => leg.eventId === 'dh-late'),
    );
    assert.ok(paired, 'two games on the same day must be pairable in one ticket');
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('mismatched total points are not a total, and matching ones still are (R08)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r08-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'americanfootball_nfl';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'r08-stub-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const game = (id: string, favorite: string, underdog: string, overPoint: number, underPoint: number | null) => ({
    id,
    commence_time: commence,
    home_team: favorite,
    away_team: underdog,
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: favorite, price: -300 },
              { name: underdog, price: 240 },
            ],
          },
          {
            key: 'totals',
            outcomes:
              underPoint == null
                ? [{ name: 'Over', price: -110, point: overPoint }]
                : [
                    { name: 'Over', price: -110, point: overPoint },
                    { name: 'Under', price: -115, point: underPoint },
                  ],
          },
        ],
      },
    ],
  });
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      body: [
        game('bad-total', 'Mismatch Club', 'Mismatch Opp', 44, 45),
        game('good-total', 'Matched Club', 'Matched Opp', 44, 44),
        game('half-total', 'Half Club', 'Half Opp', 41, null),
      ],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      return Response.json({ answers: { answer: { noul: 0.99 } } });
    }
    return Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.85, contradicted: 0.05, unsupported: 0.1 },
        },
      },
    });
  };
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL test' }),
    getBrief: async (leg) => ({
      text: 'rel=0.99',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined);
    const totals = (board.decisions ?? []).filter((decision) => decision.market === 'total' && decision.point != null);
    assert.equal(totals.length, 1);
    assert.equal(totals[0]?.team, 'Matched Club');
    assert.equal(totals[0]?.point, 44);
    assert.equal(totals[0]?.book, 'FanDuel');
    // The mismatched and one-sided games keep a total row, but it is a
    // no-line row, never a quote from a broken pair.
    const noLine = (board.decisions ?? []).filter(
      (decision) => decision.market === 'total' && decision.action === 'no-line',
    );
    assert.equal(noLine.length, 2);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a cache note keeps the Eastern stamp and drops a frozen relative age', () => {
  const fresh = cacheSentence('2026-12-06T16:49:00.000Z', false);
  assert.equal(/\d+[mhd] ago/.test(fresh), false);
  assert.match(fresh, /Eastern\./);
  const stored = 'Game prices are from the odds cache, saved Sat, Dec 6, 11:49 AM Eastern (4d ago). Replay kept.';
  assert.equal(
    stripFrozenAge(stored),
    'Game prices are from the odds cache, saved Sat, Dec 6, 11:49 AM Eastern. Replay kept.',
  );
  assert.equal(stripFrozenAge('Kept (the top 8).'), 'Kept (the top 8).');
  const saved = {
    savedAt: '2026-12-10T16:00:00.000Z',
    oddsAt: '2026-12-06T16:49:00.000Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], note: stored, oddsAt: '2026-12-06T16:49:00.000Z' },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  } as SavedSlate;
  const previousStale = process.env.STALE_HOURS;
  delete process.env.STALE_HOURS;
  let dto: ReturnType<typeof slateDto>;
  try {
    dto = slateDto(saved, {
      runId: 'file_0123456789abcdef01234567',
      now: Date.parse('2026-12-10T16:00:00.000Z'),
    });
  } finally {
    if (previousStale === undefined) delete process.env.STALE_HOURS;
    else process.env.STALE_HOURS = previousStale;
  }
  const note = dto.sports[0]?.leagues[0]?.games.note ?? '';
  assert.equal(note.includes('ago'), false);
  assert.match(note, /11:49 AM Eastern/);
  assert.equal(dto.sports[0]?.leagues[0]?.games.quoteAge, '4 days old · Prices 95h old');
});

test('a near pick em keeps one favorite and an outright keeps every driver (T8)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-t8-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  globalThis.fetch = async () =>
    Response.json({
      answers: {
        answer: {
          noul: 0.9,
          choice: 'supported',
          probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
        },
      },
    });
  const write = async (oddsKey: string, body: unknown[], sourceName: 'the-odds-api' | 'fanduel') => {
    const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
    const key = oddsRequestKey(url);
    const file = sourceName === 'fanduel' ? `${dir}/${oddsCacheName(key.hash, 'fanduel')}` : `${dir}/${key.hash}.json`;
    await writeFile(
      file,
      `${JSON.stringify({ savedAt: new Date().toISOString(), remaining: null, request: key.request, source: sourceName, body })}\n`,
    );
  };
  const h2h = (id: string, home: string, homePrice: number, away: string, awayPrice: number) => ({
    id,
    commence_time: commence,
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
  });
  try {
    await write(
      'americanfootball_nfl',
      [h2h('near', 'NearHome', -120, 'NearAway', -115), h2h('tie', 'TieHome', -110, 'TieAway', -110)],
      'the-odds-api',
    );
    const nfl: BoardSource = {
      oddsKey: 'americanfootball_nfl',
      unit: 'points',
      query: 'Which NFL team is very likely to win this game?',
      threeWay: false,
      shortNames: false,
      window: async () => ({ from, to, label: 'NFL near' }),
      getBrief: async (leg) => ({
        text: 'rel=0.90',
        pick: side(leg.team),
        opponent: side(leg.opponent),
      }),
      profile: null,
      propsNote: 'No props.',
    };
    const lowPolicy = resolveRiskPolicy(90);
    const low = await buildBoard(nfl, undefined, { policy: lowPolicy, includeProps: false });
    const names = low.groups.flat().map((row) => row[0]);
    assert.equal(names.includes('NearHome'), true);
    assert.equal(names.includes('NearAway'), false);
    assert.equal(names.includes('TieHome'), true);
    assert.equal(names.includes('TieAway'), false);
    assert.equal(low.decisions?.[0]?.gates?.favoriteMin, lowPolicy.minImplied);
    assert.deepEqual(low.decisions?.[0]?.gates?.ticketSizes, lowPolicy.ticketSizes);
    assert.equal(low.decisions?.[0]?.gates?.maxTickets, lowPolicy.maxTickets);
    const balanced = await buildBoard(nfl, undefined, {
      policy: resolveRiskPolicy(50),
      includeProps: false,
    });
    const balancedNames = balanced.groups.flat().map((row) => row[0]);
    assert.equal(balancedNames.includes('NearHome'), false);
    assert.equal(balancedNames.includes('TieHome'), false);

    await write(
      'motorsport_f1',
      [
        {
          id: 'race:a',
          commence_time: commence,
          home_team: 'DriverA',
          away_team: 'Field',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'DriverA', price: -110, description: 'to win' },
                    { name: 'DriverA', price: -400, description: 'to finish on the podium' },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'race:b',
          commence_time: commence,
          home_team: 'DriverB',
          away_team: 'Field',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'DriverB', price: -115, description: 'to win' },
                    { name: 'DriverB', price: -500, description: 'to finish top 2' },
                  ],
                },
              ],
            },
          ],
        },
      ],
      'fanduel',
    );
    const f1: BoardSource = {
      oddsKey: 'motorsport_f1',
      unit: 'places',
      query: 'Which driver?',
      threeWay: false,
      outright: true,
      shortNames: false,
      window: async () => ({ from, to, label: 'F1 near' }),
      getBrief: async (leg) => ({
        text: 'rel=0.90',
        pick: side(leg.team),
        opponent: side(leg.opponent),
      }),
      profile: null,
      propsNote: 'No props.',
    };
    const drivers = await buildBoard(f1, undefined, {
      policy: resolveRiskPolicy(90),
      includeProps: false,
    });
    const driverText = drivers.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.match(driverText, /DriverA/);
    assert.match(driverText, /DriverB/);
    assert.match(driverText, /DriverA to win/);
    assert.match(driverText, /DriverB to win/);
    assert.equal(driverText.includes('DriverA to finish on the podium'), false);
    const drivers50 = await buildBoard(f1, undefined, {
      policy: resolveRiskPolicy(50),
      includeProps: false,
    });
    const driverText50 = drivers50.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.match(driverText50, /DriverA to finish on the podium/);
    assert.match(driverText50, /DriverB to finish top 2/);
    assert.equal(driverText50.includes('DriverA to win'), false);
    assert.equal(driverText50.includes('DriverB to win'), false);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a contradicted spread saves its flip as a derivedFrom decision', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-flip-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'americanfootball_nfl';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      source: 'the-odds-api',
      body: [
        {
          id: 'flip-game',
          commence_time: commence,
          home_team: 'FlipHome',
          away_team: 'FlipAway',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'FlipHome', price: -300 },
                    { name: 'FlipAway', price: 240 },
                  ],
                },
                {
                  key: 'spreads',
                  outcomes: [
                    { name: 'FlipHome', price: -110, point: -6.5 },
                    { name: 'FlipAway', price: -110, point: 6.5 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      return Response.json({ answers: { answer: { noul: 0.99 } } });
    }
    const claim = body.state?.claim ?? '';
    const spreadClaim = claim.includes('wins by more') || claim.includes('covers');
    return Response.json({
      answers: {
        answer: {
          choice: spreadClaim ? 'contradicted' : 'supported',
          probabilities: spreadClaim
            ? { supported: 0.1, contradicted: 0.85, unsupported: 0.05 }
            : { supported: 0.85, contradicted: 0.05, unsupported: 0.1 },
        },
      },
    });
  };
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL flip' }),
    getBrief: async (leg) => ({
      text: 'rel=0.99',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props.',
  };
  try {
    const board = await buildBoard(source, undefined, { includeProps: false });
    const decisions = board.decisions ?? [];
    const derived = board.derivedDecisions ?? [];
    // M-6: derived flips stay in their sibling array, out of the row-aligned decisions list.
    assert.equal(decisions.filter((row) => row.derivedFrom != null).length, 0);
    assert.equal(decisions.length, board.groups.flat().length);
    const flip = derived.find((row) => row.id === 'flip-game:FlipHome:spread-flip');
    assert.ok(flip);
    assert.equal(flip.derivedFrom, 'spread-flip');
    assert.equal(flip.team, 'FlipAway');
    assert.equal(flip.opponent, 'FlipHome');
    assert.equal(flip.point, 6.5);
    assert.equal(flip.americanPrice, -110);
    assert.equal(flip.action, 'take');
    assert.equal(flip.actionLabel, 'Take 0.85');
    assert.equal(flip.slip, 'Take FlipAway +6.5');
    assert.equal(flip.verdict, 'contradicted');
    assert.equal(flip.confidence, 0.85);
    assert.equal(flip.chosenProbability, 0.85);
    const original = decisions.find((row) => row.id === 'flip-game:FlipHome:spread');
    assert.ok(original);
    assert.equal(original.action, 'pass');
    assert.equal(original.slip, 'Take FlipAway +6.5');
    assert.equal(original.derivedFrom, undefined);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('one failed game group leaves the other game checks in place', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-group-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'americanfootball_nfl';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      source: 'the-odds-api',
      body: ['GoodGame', 'BadGame'].map((team) => ({
        id: team.toLowerCase(),
        commence_time: commence,
        home_team: team,
        away_team: `${team} Opp`,
        bookmakers: [
          {
            key: 'fanduel',
            markets: [
              {
                key: 'h2h',
                outcomes: [
                  { name: team, price: -300 },
                  { name: `${team} Opp`, price: 200 },
                ],
              },
            ],
          },
        ],
      })),
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') return Response.json({ answers: { answer: { noul: 0.99 } } });
    const claim = body.state?.claim ?? '';
    if (claim.includes('BadGame')) {
      const error = new Error('timed out');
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
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL groups' }),
    getBrief: async (leg) => ({
      text: 'rel=0.99',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props.',
  };
  try {
    const board = await buildBoard(source, undefined, { includeProps: false });
    const good = board.decisions?.find((row) => row.id === 'goodgame:GoodGame');
    const bad = board.decisions?.find((row) => row.id === 'badgame:BadGame');
    assert.equal(good?.action, 'take');
    assert.equal(good?.slip, 'Take GoodGame -300');
    assert.equal(bad?.action, 'no-call');
    assert.equal(bad?.verdict, null);
    assert.equal(bad?.confidence, null);
    assert.match(board.note ?? '', /timed out/);
    assert.equal(
      board.groups.flat().some((row) => row[0] === 'GoodGame'),
      true,
    );
    assert.equal(
      board.groups.flat().some((row) => row[0] === 'BadGame'),
      true,
    );
  } finally {
    resetDecisionBreaker();
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});
