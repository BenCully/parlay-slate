import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { resetDecisionBreaker, selectDecisionModel } from '../decisions/judge.js';
import type { GameBrief, SideBrief } from '../espn/evidence.js';
import { oddsCacheName, oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { buildBoard, cacheSentence } from '../slate/board.js';
import { resolveRiskPolicy } from '../shared/risk.js';
import { loadSavedSlate, slateDto, stripFrozenAge } from '../shared/legacy.js';
import type { SavedSlate } from '../shared/saved-slate.js';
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

test('the favorite gate, the top 8, and the tickets stay at the documented numbers', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-board-`);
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
  const relevance: Record<string, string> = {
    GateCity: '0.59',
    CapCity: '0.70',
    ReviewClub: '0.97',
    ReadyF: '0.65',
    ReadyG: '0.65',
  };
  const game = (id: string, home: string, price: number, away = `${home} Opp`, awayPrice = 150) => ({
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
              { name: home, price },
              { name: away, price: awayPrice },
            ],
          },
        ],
      },
    ],
  });
  const games = [
    game('low', 'UnderDog', -122),
    game('gate', 'GateCity', -200),
    game('a', 'ReadyAlpha', -500),
    game('b', 'ReadyBravo', -400),
    game('c', 'ReadyC', -300),
    game('d', 'ReadyD', -250),
    game('e', 'ReadyE', -200),
    game('f', 'ReadyF', -190),
    game('g', 'ReadyG', -180),
    game('review', 'ReviewClub', -200),
    game('p1', 'PassOne', -200),
    game('p2', 'PassTwo', -200),
    game('p3', 'PassThree', -200),
    game('p4', 'PassFour', -200),
    game('p5', 'PassFive', -200),
    game('cap', 'CapCity', -200),
    game('vig', 'VigHome', -160, 'VigAway', -155),
  ];
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      body: games,
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      const yes = Number(/rel=([0-9.]+)/.exec(body.state?.item ?? '')?.[1] ?? '0');
      return Response.json({ answers: { answer: { noul: yes } } });
    }
    const claim = body.state?.claim ?? '';
    const ready = claim.includes('Ready') || claim.includes('VigHome') || claim.includes('VigAway');
    const review = claim.includes('ReviewClub');
    const verdict = ready || review ? 'supported' : 'unsupported';
    const supported = ready ? 0.85 : review ? 0.79 : 0.05;
    return Response.json({
      answers: {
        answer: {
          choice: verdict,
          probabilities: {
            supported,
            contradicted: 0.05,
            unsupported: ready || review ? (review ? 0.16 : 0.1) : 0.9,
          },
        },
      },
    });
  };
  let active = 0;
  let peak = 0;
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL test' }),
    getBrief: async (leg) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      const pass = leg.team.startsWith('Pass');
      return {
        text: `rel=${relevance[leg.team] ?? (pass ? '0.61' : '0.99')}`,
        pick: side(leg.team),
        opponent: side(leg.opponent),
      } satisfies GameBrief;
    },
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined);
    assert.equal(peak, 6);
    const text = board.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.equal(text.includes('UnderDog'), false);
    assert.match(text, /GateCity/);
    assert.match(text, /Dropped 0\.59/);
    assert.match(text, /CapCity/);
    assert.match(text, /Pass 0\.90/);
    assert.equal(text.includes('VigAway |'), false);
    assert.match(text, /ReadyF/);
    assert.match(text, /Dropped 0\.65/);
    assert.match(text, /top 8/);
    assert.match(text, /ReviewClub/);
    assert.match(text, /Lean 0\.79/);
    const tickets = board.ticketGroups ?? [];
    assert.equal(tickets.length, 10);
    const slips = tickets.map((group) => group[0]?.[2] ?? '');
    const hits = tickets.map((group) => Number.parseFloat(group[0]?.[0] ?? ''));
    for (let index = 1; index < hits.length; index += 1) assert.ok(hits[index - 1]! >= hits[index]!);
    const slip = slips[0] ?? '';
    assert.match(slip, /ReadyAlpha/);
    assert.match(slip, /ReadyBravo/);
    assert.equal(
      slips.some((row) => row.includes('ReviewClub')),
      false,
    );
    assert.equal(
      slips.some((row) => row.includes('PassOne')),
      false,
    );
    assert.equal(
      slips.some((row) => row.includes('VigHome') && row.includes('VigAway')),
      false,
    );
    for (const row of slips) {
      const legs = row.split(' + ');
      assert.equal(new Set(legs).size, legs.length);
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

test('a confident verdict against the pick reads Pass, never Ready, and stays out of tickets (R16)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r16-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const game = (id: string, home: string, price: number) => ({
    id,
    commence_time: kickoff.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    home_team: home,
    away_team: `${home} Opp`,
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: home, price },
              { name: `${home} Opp`, price: 200 },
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
      body: [game('a', 'TakeClub', -300), game('b', 'PassClub', -300)],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      const yes = body.state?.item?.includes('TakeClub') ? 0.99 : 0.98;
      return Response.json({ answers: { answer: { noul: yes } } });
    }
    const ready = (body.state?.claim ?? '').includes('TakeClub');
    return Response.json({
      answers: {
        answer: {
          choice: ready ? 'supported' : 'unsupported',
          // An unsupported verdict at 0.95 is still a Pass (R16).
          probabilities: ready
            ? { supported: 0.85, contradicted: 0.05, unsupported: 0.1 }
            : { supported: 0.025, contradicted: 0.025, unsupported: 0.95 },
        },
      },
    });
  };
  try {
    const source: BoardSource = {
      oddsKey: 'americanfootball_nfl',
      unit: 'points',
      query: 'Which NFL team is very likely to win this game?',
      threeWay: false,
      shortNames: false,
      window: async () => ({ from, to, label: 'R16 test' }),
      getBrief: async (leg) => ({
        text: `rel=${leg.team === 'TakeClub' ? '0.99' : '0.98'}`,
        pick: side(leg.team),
        opponent: side(leg.opponent),
      }),
      profile: null,
      propsNote: 'No props in this test.',
    };
    const board = await buildBoard(source, undefined);
    const text = board.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.match(text, /TakeClub/);
    assert.match(text, /Take 0\.85/);
    assert.match(text, /Pass 0\.95/);
    assert.equal(text.includes('Ready 0.95'), false);
    assert.equal(text.includes('Take 0.95'), false);
    const tickets = board.ticketGroups ?? [];
    assert.equal(
      tickets.some((group) => (group[0]?.[2] ?? '').includes('PassClub')),
      false,
    );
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

test('a Formula 1 driver with one moneyline is a leg', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-f1-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const oddsKey = 'motorsport_f1';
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
    `${dir}/${oddsCacheName(key.hash, 'fanduel')}`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      source: 'fanduel',
      body: [
        {
          id: 'race:max',
          commence_time: oddsStamp(kickoff.toISOString()),
          home_team: 'Max Verstappen',
          away_team: 'Las Vegas',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [{ name: 'Max Verstappen', price: -150, description: 'to win the race' }],
                },
              ],
            },
          ],
        },
      ],
    })}\n`,
  );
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
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which driver is very likely to win the race, finish top 2, or finish on the podium?',
    threeWay: false,
    outright: true,
    shortNames: false,
    window: async () => ({ from, to, label: 'Formula 1 test' }),
    getBrief: async (leg) => ({
      text: 'rel=0.90',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'Formula 1 has no player props.',
  };
  try {
    const board = await buildBoard(source, undefined);
    const text = board.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.match(text, /Verstappen/);
    assert.equal(text.includes('No qualifying legs'), false);
    assert.equal(board.groups.length, 1);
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

test('Formula 1 ticket legs carry their phrase, and a same-race ticket carries the same-race assumption', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-f1-tickets-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const oddsKey = 'motorsport_f1';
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
  const driverEvent = (id: string, driver: string, race: string, price: number, phrase: string) => ({
    id,
    commence_time: oddsStamp(kickoff.toISOString()),
    home_team: driver,
    away_team: race,
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [{ name: driver, price, description: phrase }],
          },
        ],
      },
    ],
  });
  await writeFile(
    `${dir}/${oddsCacheName(key.hash, 'fanduel')}`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      source: 'fanduel',
      body: [
        // Two drivers from race1 share the race prefix before the colon; the
        // third driver is the only leg from race2.
        driverEvent('race1:sel-max', 'Max Verstappen', 'Las Vegas Grand Prix', -200, 'to win the race'),
        driverEvent('race1:sel-norris', 'Lando Norris', 'Las Vegas Grand Prix', -180, 'to finish top 2'),
        driverEvent('race2:sel-ham', 'Lewis Hamilton', 'Sao Paulo Grand Prix', -170, 'to finish on the podium'),
      ],
    })}\n`,
  );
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
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which driver is very likely to win the race, finish top 2, or finish on the podium?',
    threeWay: false,
    outright: true,
    shortNames: false,
    window: async () => ({ from, to, label: 'Formula 1 test' }),
    getBrief: async (leg) => ({
      text: 'rel=0.90',
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'Formula 1 has no player props.',
  };
  try {
    const board = await buildBoard(source, undefined);
    const tickets = board.tickets ?? [];
    assert.ok(tickets.length >= 1);
    const phraseByTeam: Record<string, string> = {
      Verstappen: 'to win the race',
      Norris: 'to finish top 2',
      Hamilton: 'to finish on the podium',
    };
    const decisionIds = new Set((board.decisions ?? []).map((decision) => decision.id));
    for (const ticket of tickets) {
      for (const leg of ticket.legs) {
        assert.equal(leg.phrase, phraseByTeam[leg.team], `phrase for ${leg.team}`);
        assert.ok(leg.decisionId != null && decisionIds.has(leg.decisionId), `decisionId for ${leg.team}`);
      }
    }
    const sameRaceSentence = 'More than one leg is from the same race. Those legs are not independent.';
    const sameRace = tickets.find(
      (ticket) =>
        ticket.legs.some((leg) => leg.team === 'Verstappen') && ticket.legs.some((leg) => leg.team === 'Norris'),
    );
    assert.ok(sameRace);
    assert.equal(sameRace.assumptions.includes(sameRaceSentence), true);
    const differentRaces = tickets.find(
      (ticket) =>
        ticket.legs.some((leg) => leg.team === 'Verstappen') &&
        ticket.legs.some((leg) => leg.team === 'Hamilton') &&
        !ticket.legs.some((leg) => leg.team === 'Norris'),
    );
    assert.ok(differentRaces);
    assert.equal(differentRaces.assumptions.includes(sameRaceSentence), false);
    const ticketText = (board.ticketGroups ?? [])
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.match(ticketText, /Verstappen to win the race/);
    assert.match(ticketText, /Norris to finish top 2/);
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

test('a saved decision keeps its provenance, round-trips, and carries no secret (R13)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r13-`);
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
  process.env.AUTOJEV_API_KEY = 'r13-stub-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const savedAt = new Date().toISOString();
  const game = {
    id: 'a',
    commence_time: commence,
    home_team: 'TakeClub',
    away_team: 'TakeClub Opp',
    // Payload order is reversed (DraftKings first) on purpose: quoted
    // alternatives must still follow book order, FanDuel then DraftKings.
    bookmakers: [
      {
        key: 'draftkings',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'TakeClub', price: -280 },
              { name: 'TakeClub Opp', price: 230 },
            ],
          },
          {
            key: 'spreads',
            outcomes: [
              { name: 'TakeClub', price: -115, point: -6.5 },
              { name: 'TakeClub Opp', price: -105, point: 6.5 },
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
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'TakeClub', price: -300 },
              { name: 'TakeClub Opp', price: 240 },
            ],
          },
          {
            key: 'spreads',
            outcomes: [
              { name: 'TakeClub', price: -110, point: -6.5 },
              { name: 'TakeClub Opp', price: -110, point: 6.5 },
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
  };
  const gateGame = {
    ...game,
    id: 'gate',
    home_team: 'GateCity',
    away_team: 'GateCity Opp',
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'GateCity', price: -200 },
              { name: 'GateCity Opp', price: 170 },
            ],
          },
        ],
      },
    ],
  };
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt,
      remaining: null,
      request: key.request,
      body: [game, gateGame],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      const yes = body.state?.item?.includes('TakeClub') ? 0.99 : 0.4;
      return Response.json({
        model: 'stub-model-1',
        usage: { input_tokens: 11, output_tokens: 7 },
        answers: { answer: { noul: yes } },
      });
    }
    return Response.json({
      model: 'stub-model-1',
      usage: { input_tokens: 13, output_tokens: 5 },
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.85, contradicted: 0.05, unsupported: 0.1 },
          confidence: 0.5,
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
      text: `rel=${leg.team === 'TakeClub' ? '0.99' : '0.40'}`,
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined, { league: 'NFL' });
    const decisions = board.decisions ?? [];
    assert.ok(decisions.length >= 3);
    // The games board carries its source coverage (R15): the saved body priced
    // both FanDuel and DraftKings, so both answered.
    assert.ok(board.sourceCoverage);
    assert.ok(board.sourceCoverage.answered.includes('FanDuel'));
    assert.ok(board.sourceCoverage.answered.includes('DraftKings'));
    // Every new field is present on every decision, even a dropped or no-line one.
    for (const decision of decisions) {
      assert.equal(decision.sport, oddsKey);
      assert.equal(decision.league, 'NFL');
      assert.equal(decision.provider, 'tail-jev');
      assert.equal(decision.promptVersion, '3');
      assert.deepEqual(decision.gates, {
        favoriteMin: 0.6,
        rerankMin: 0.6,
        topK: 8,
        verifyMin: 0.8,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
      });
      assert.equal(decision.quoteState, 'cached');
      assert.ok(decision.quoteAt && Number.isFinite(Date.parse(decision.quoteAt)));
      assert.ok(decision.evidenceObservedAt && Number.isFinite(Date.parse(decision.evidenceObservedAt)));
      // The game cutoff is the kickoff; every decision records it (R03).
      assert.ok(decision.evidenceCutoff && Number.isFinite(Date.parse(decision.evidenceCutoff)));
      assert.ok(typeof decision.inputHash === 'string' && decision.inputHash.length > 0);
      assert.ok(Array.isArray(decision.quotedAlternatives));
    }
    const byId = new Map(decisions.map((decision) => [decision.id, decision]));
    const money = byId.get('a:TakeClub');
    assert.ok(money);
    assert.equal(money.verdict, 'supported');
    assert.deepEqual(money.probabilities, {
      supported: 0.85,
      contradicted: 0.05,
      unsupported: 0.1,
    });
    assert.equal(money.chosenProbability, 0.85);
    assert.equal(money.providerConfidence, 0.5);
    assert.equal(money.providerModel, 'stub-model-1');
    assert.deepEqual(money.usage, { inputTokens: 13, outputTokens: 5 });
    assert.ok(typeof money.executionMs === 'number' && money.executionMs >= 0);
    // E3: one row per book from that book's own market only, in book order
    // (FanDuel before DraftKings despite the reversed payload order), with
    // no spread price leaking into the moneyline rows.
    assert.deepEqual(money.quotedAlternatives, [
      { market: 'moneyline', side: 'TakeClub', book: 'FanDuel', americanPrice: -300, point: null },
      {
        market: 'moneyline',
        side: 'TakeClub',
        book: 'DraftKings',
        americanPrice: -280,
        point: null,
      },
    ]);
    const spread = byId.get('a:TakeClub:spread');
    assert.ok(spread);
    assert.deepEqual(spread.quotedAlternatives, [
      { market: 'spread', side: 'TakeClub', book: 'FanDuel', americanPrice: -110, point: -6.5 },
      { market: 'spread', side: 'TakeClub', book: 'DraftKings', americanPrice: -115, point: -6.5 },
    ]);
    assert.deepEqual(spread.usage, { inputTokens: 13, outputTokens: 5 });
    const total = byId.get('a:TakeClub:total');
    assert.ok(total);
    assert.deepEqual(total.quotedAlternatives, [
      { market: 'total', side: 'Over', book: 'FanDuel', americanPrice: -110, point: 44 },
      { market: 'total', side: 'Over', book: 'DraftKings', americanPrice: -105, point: 44.5 },
    ]);
    const gate = byId.get('gate:GateCity');
    assert.ok(gate);
    assert.equal(gate.dropReason, 'gate');
    assert.equal(gate.action, 'dropped');
    assert.equal(gate.probabilities, null);
    assert.equal(gate.chosenProbability, null);
    assert.equal(gate.providerModel, 'stub-model-1');
    // E10: the dropped row carries the accumulated rerank usage
    // (2 rerank items x the stub's {11, 7}), not just the last call's.
    assert.deepEqual(gate.usage, { inputTokens: 22, outputTokens: 14 });

    // The same claim and evidence hash the same; a changed claim does not reuse the hash.
    const again = decisions.find((row) => row.id === 'a:TakeClub:spread');
    assert.ok(again && typeof again.inputHash === 'string');
    assert.notEqual(money.inputHash, again.inputHash);

    // A new save round-trips without dropping ids or numeric precision.
    const saved = {
      savedAt,
      schemaVersion: 1 as const,
      runId: 'r13-test',
      status: 'succeeded' as const,
      startedAt: savedAt,
      model: 'tail-jev',
      oddsSource: 'the-odds-api',
      title: 'NFL test',
      groups: [],
      sports: [
        {
          label: 'Football',
          leagues: [
            {
              label: 'NFL',
              games: { title: 'NFL test', groups: board.groups, decisions: board.decisions },
              props: { title: 'Player props', groups: [] },
            },
          ],
        },
      ],
    };
    const text = JSON.stringify(saved);
    const loaded = loadSavedSlate(JSON.parse(text));
    assert.equal(loaded.ok, true);
    if (!loaded.ok) return;
    const roundTrip = loaded.slate.sports?.[0]?.leagues?.[0]?.games.decisions ?? [];
    assert.equal(roundTrip.length, decisions.length);
    assert.deepEqual(JSON.parse(JSON.stringify(roundTrip)), JSON.parse(JSON.stringify(decisions)));

    // Redaction: no new field may carry the stub key, the stub URL, or a bearer token.
    for (const decision of decisions) {
      for (const [field, value] of Object.entries(decision)) {
        const shown = JSON.stringify(value) ?? '';
        assert.equal(shown.includes('r13-stub-key'), false, `${field} carries the stub key`);
        assert.equal(shown.includes('http://stub'), false, `${field} carries the stub url`);
        assert.equal(shown.includes('Bearer '), false, `${field} carries a bearer token`);
      }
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

test('a spread decision carries its own check probability, not the moneyline verdict (E2)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-e2-`);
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
  process.env.AUTOJEV_API_KEY = 'e2-stub-key';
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
      body: [makeGame('a', 'TakeClub'), makeGame('drop', 'DropClub')],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      const yes = Number(/rel=([0-9.]+)/.exec(body.state?.item ?? '')?.[1] ?? '0');
      return Response.json({ answers: { answer: { noul: yes } } });
    }
    // The spread claim ("wins by more than 6.5 points") is contradicted;
    // every other claim is supported.
    if ((body.state?.claim ?? '').includes('wins by more than')) {
      return Response.json({
        answers: {
          answer: {
            choice: 'contradicted',
            probabilities: { supported: 0.1, contradicted: 0.8, unsupported: 0.1 },
          },
        },
      });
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
      text: `rel=${leg.team === 'DropClub' ? '0.40' : '0.99'}`,
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined, { league: 'NFL' });
    const byId = new Map((board.decisions ?? []).map((decision) => [decision.id, decision]));
    const money = byId.get('a:TakeClub');
    assert.ok(money);
    assert.equal(money.verdict, 'supported');
    assert.equal(money.chosenProbability, 0.85);
    assert.deepEqual(money.probabilities, {
      supported: 0.85,
      contradicted: 0.05,
      unsupported: 0.1,
    });
    // The spread's own check is contradicted at 0.80: chosenProbability is
    // that check's contradicted probability, not the moneyline's 0.85/0.10.
    const spread = byId.get('a:TakeClub:spread');
    assert.ok(spread);
    assert.equal(spread.verdict, 'contradicted');
    assert.equal(spread.confidence, 0.8);
    assert.deepEqual(spread.probabilities, { supported: 0.1, contradicted: 0.8, unsupported: 0.1 });
    assert.equal(spread.chosenProbability, 0.8);
    // Moneyline dropped at the rerank gate, but the spread check is present:
    // the spread still carries its own chosen probability, not null.
    const droppedMoney = byId.get('drop:DropClub');
    assert.ok(droppedMoney);
    assert.equal(droppedMoney.dropReason, 'gate');
    assert.equal(droppedMoney.chosenProbability, null);
    const droppedSpread = byId.get('drop:DropClub:spread');
    assert.ok(droppedSpread);
    assert.equal(droppedSpread.verdict, 'contradicted');
    assert.deepEqual(droppedSpread.probabilities, {
      supported: 0.1,
      contradicted: 0.8,
      unsupported: 0.1,
    });
    assert.equal(droppedSpread.chosenProbability, 0.8);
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
    const clipperLegs = decisions.filter(
      (decision) => decision.market === 'moneyline' && decision.team.includes('Clippers'),
    );
    assert.equal(clipperLegs.length, 2);
    assert.equal(new Set(clipperLegs.map((decision) => decision.eventId)).size, 2);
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
  const dto = slateDto(saved, {
    runId: 'file_0123456789abcdef01234567',
    now: Date.parse('2026-12-10T16:00:00.000Z'),
  });
  const note = dto.sports[0]?.leagues[0]?.games.note ?? '';
  assert.equal(note.includes('ago'), false);
  assert.match(note, /11:49 AM Eastern/);
  assert.equal(dto.sports[0]?.leagues[0]?.games.quoteAge, '4 days old');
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
      `${JSON.stringify({ savedAt: '2026-12-13T12:00:00.000Z', remaining: null, request: key.request, source: sourceName, body })}\n`,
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
      savedAt: '2026-12-13T12:00:00.000Z',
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
      savedAt: '2026-12-13T12:00:00.000Z',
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
