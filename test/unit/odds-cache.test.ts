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

test('odds cache key drops the api key and the kickoff window', () => {
  const url =
    'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&apiKey=secret-key&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
  const key = oddsRequestKey(url);
  assert.equal(key.request.includes('secret-key'), false);
  assert.equal(key.request.includes('apiKey'), false);
  const shifted = url
    .replace('commenceTimeFrom=2026-11-15T05:00:00Z', 'commenceTimeFrom=2026-12-01T05:00:00Z')
    .replace('commenceTimeTo=2026-11-16T05:00:00Z', 'commenceTimeTo=2026-12-02T05:00:00Z');
  assert.equal(oddsSlateFamily(key.request), oddsSlateFamily(oddsRequestKey(shifted).request));
  const moneylineOnly = url.replace('markets=h2h,spreads,totals', 'markets=h2h');
  assert.notEqual(oddsSlateFamily(key.request), oddsSlateFamily(oddsRequestKey(moneylineOnly).request));
});

test('an empty odds body loses to a sibling that still has games', () => {
  const games = { savedAt: '2026-11-18T12:00:00Z', body: [{ id: 'game-1' }] };
  const newerEmpty = { savedAt: '2026-11-18T18:00:00Z', body: [] as unknown[] };
  const newerGames = {
    savedAt: '2026-11-18T20:00:00Z',
    body: [{ id: 'game-2' }, { id: 'game-3' }],
  };
  assert.equal(preferFreshRecord([newerEmpty, games]), games);
  assert.equal(preferFreshRecord([games, newerEmpty]), games);
  assert.equal(preferFreshRecord([games, newerGames]), newerGames);
  assert.deepEqual(preferFreshRecord([newerEmpty])?.body, []);
  assert.equal(preferFreshRecord([]), null);
});

test('family lookup skips an empty slate when a fresh sibling has games', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousHours = process.env.ODDS_CACHE_HOURS;
  const previousCache = process.env.ODDS_CACHE;
  const original = globalThis.fetch;
  const previousSource = process.env.ODDS_SOURCE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE_HOURS = '24';
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  globalThis.fetch = async () => {
    throw new Error('odds fetch should not run');
  };
  const gamesUrl =
    'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-19T05:00:00Z&commenceTimeTo=2026-11-22T05:00:00Z';
  const emptyUrl =
    'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-20T05:00:00Z&commenceTimeTo=2026-11-23T05:00:00Z';
  const askUrl =
    'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-20T05:00:00Z&commenceTimeTo=2026-11-21T05:00:00Z';
  const staleGamesUrl =
    'https://api.the-odds-api.com/v4/sports/basketball_nba/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-19T05:00:00Z&commenceTimeTo=2026-11-22T05:00:00Z';
  const freshEmptyUrl =
    'https://api.the-odds-api.com/v4/sports/basketball_nba/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-20T05:00:00Z&commenceTimeTo=2026-11-23T05:00:00Z';
  const askNba =
    'https://api.the-odds-api.com/v4/sports/basketball_nba/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-20T05:00:00Z&commenceTimeTo=2026-11-21T05:00:00Z';
  try {
    const now = Date.now();
    const game = {
      id: 'game-1',
      commence_time: '2026-11-20T18:00:00Z',
      home_team: 'Home',
      away_team: 'Away',
      bookmakers: [],
    };
    await writeOdds(dir, gamesUrl, new Date(now - 3_600_000).toISOString(), [game]);
    await writeOdds(dir, emptyUrl, new Date(now - 60_000).toISOString(), []);
    const family = await oddsGet(askUrl);
    assert.equal(family.cached, true);
    assert.ok(Array.isArray(family.body));
    assert.equal(family.body.length, 1);
    assert.equal(family.body[0]?.id, 'game-1');
    const exact = await oddsGet(emptyUrl);
    assert.equal(exact.cached, true);
    assert.deepEqual(exact.body, []);
    await writeOdds(dir, staleGamesUrl, new Date(now - 48 * 3_600_000).toISOString(), [{ ...game, id: 'old-game' }]);
    await writeOdds(dir, freshEmptyUrl, new Date(now - 60_000).toISOString(), []);
    const onlyFresh = await oddsGet(askNba);
    assert.equal(onlyFresh.cached, true);
    assert.deepEqual(onlyFresh.body, []);
  } finally {
    globalThis.fetch = original;
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousHours == null) delete process.env.ODDS_CACHE_HOURS;
    else process.env.ODDS_CACHE_HOURS = previousHours;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('odds bodies are parsed once and a bad shape throws', () => {
  const slate = parseOddsBody([
    oddsGame('g1', [
      {
        key: 'fanduel',
        title: 'FanDuel',
        last_update: '2026-11-15T12:00:00Z',
        markets: [{ key: 'spreads', outcomes: [{ name: 'Home', price: -110, point: -1.5 }] }],
      },
    ]),
  ]);
  assert.ok(Array.isArray(slate));
  assert.equal(slate[0]?.bookmakers[0]?.markets[0]?.outcomes[0]?.point, -1.5);
  assert.equal('sport_key' in (slate[0] ?? {}), false);
  const prop = parseOddsBody(
    oddsGame('g2', [
      {
        key: 'draftkings',
        markets: [
          {
            key: 'player_goal_scorer_anytime',
            outcomes: [{ name: 'Yes', description: 'A Player', price: 150 }],
          },
        ],
      },
    ]),
  );
  assert.ok(!Array.isArray(prop));
  assert.equal(prop.bookmakers[0]?.markets[0]?.outcomes[0]?.description, 'A Player');
  assert.deepEqual(parseOddsBody([]), []);
  const noBooks = parseOddsBody([oddsGame('g3')]);
  assert.ok(Array.isArray(noBooks));
  assert.deepEqual(noBooks[0]?.bookmakers, []);
  assert.throws(() => parseOddsBody({ message: 'nope' }), /unexpected payload/);
  assert.throws(() => parseOddsBody([oddsGame('g4', [{ key: 'fanduel', markets: 'nope' }])]), /unexpected payload/);
  assert.throws(
    () =>
      parseOddsBody([
        oddsGame('g5', [{ key: 'fanduel', markets: [{ key: 'h2h', outcomes: [{ name: 'Home', price: '150' }] }] }]),
      ]),
    /unexpected payload/,
  );
});

test('a cached odds body with the wrong shape throws and does not fetch', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const original = globalThis.fetch;
  let fetched = 0;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  globalThis.fetch = async () => {
    fetched += 1;
    throw new Error('odds fetch should not run');
  };
  const url = 'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?regions=us&markets=h2h';
  try {
    await writeOdds(dir, url, new Date().toISOString(), { nope: true });
    await assert.rejects(oddsGet(url), /unexpected payload/);
    assert.equal(fetched, 0);
  } finally {
    globalThis.fetch = original;
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a credit-floor miss does not call the network', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previous = process.env.ODDS_CACHE_DIR;
  process.env.ODDS_CACHE_DIR = dir;
  setOddsReplay(null);
  try {
    const result = await oddsGet(
      'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h',
      undefined,
      { cacheOnly: true },
    );
    assert.equal(result.skipped, true);
    assert.equal(result.cached, false);
    assert.equal(result.body, null);
  } finally {
    setOddsReplay(null);
    if (previous == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a replaced snapshot keeps the previous file in the archive', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-snapshot-`);
  const first = { savedAt: '2026-11-18T15:00:00.000Z', title: 'first' };
  const second = { savedAt: '2026-11-18T18:00:00.000Z', title: 'second' };
  try {
    const created = await saveDecisionSnapshot(dir, '2026-11-15', 'tail-jev', first);
    assert.equal(created.archived, undefined);
    assert.equal(created.path.endsWith('/2026-11-15-tail-jev.json'), true);
    const replaced = await saveDecisionSnapshot(dir, '2026-11-15', 'tail-jev', second);
    assert.equal(replaced.path, created.path);
    assert.match(replaced.archived ?? '', /archive\/2026-11-15-tail-jev-2026-11-18T150000Z\.json$/);
    const archived = JSON.parse(await readFile(replaced.archived ?? '', 'utf8')) as {
      title: string;
    };
    const current = JSON.parse(await readFile(replaced.path, 'utf8')) as { title: string };
    assert.equal(archived.title, 'first');
    assert.equal(current.title, 'second');
    const same = await saveDecisionSnapshot(dir, '2026-11-15', 'tail-jev', second);
    assert.equal(same.archived, undefined);
    assert.equal(archiveStamp('2026-11-18T15:00:00.000Z'), '2026-11-18T150000Z');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a live odds response writes a quota line without the url or the key', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-quota-`);
  const previousLog = process.env.QUOTA_LOG;
  const previousPath = process.env.QUOTA_LOG_PATH;
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const original = globalThis.fetch;
  const log = `${dir}/quota.jsonl`;
  process.env.QUOTA_LOG = '1';
  process.env.QUOTA_LOG_PATH = log;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  const slate =
    'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?apiKey=secret-key&regions=us&markets=h2h';
  const prop =
    'https://api.the-odds-api.com/v4/sports/icehockey_nhl/events/evt-9/odds?apiKey=secret-key&regions=us&markets=player_goal_scorer_anytime';
  const game = {
    id: 'evt-9',
    commence_time: '2026-11-18T23:00:00Z',
    home_team: 'Home',
    away_team: 'Away',
    bookmakers: [],
  };
  globalThis.fetch = async () =>
    new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'x-requests-remaining': '42' },
    });
  try {
    const shaped = quotaEntry(
      '/v4/sports/icehockey_nhl/events/evt-9/odds?regions=us',
      'live',
      42,
      new Date('2026-11-18T15:00:00Z'),
    );
    assert.equal(shaped.time, '2026-11-18T10:00:00');
    assert.equal(shaped.sport, 'icehockey_nhl');
    assert.equal(shaped.event, 'evt-9');
    assert.equal(easternClock(new Date('2026-11-18T15:00:00Z')), '2026-11-18T10:00:00');
    assert.equal(JSON.stringify(shaped).includes('http'), false);
    assert.equal(JSON.stringify(shaped).includes('apiKey'), false);

    await assert.rejects(oddsGet(slate), /no longer called/);
    await writeOdds(dir, prop, new Date().toISOString(), game);
    const cached = await oddsGet(prop);
    assert.equal(cached.cached, true);
    const lines = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map(
        (line) =>
          JSON.parse(line) as {
            sport: string;
            event?: string;
            source: string;
            remaining: number | null;
          },
      );
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.sport, 'icehockey_nhl');
    assert.equal(lines[0]?.event, 'evt-9');
    assert.equal(lines[0]?.source, 'cached');
    assert.equal(lines[0]?.remaining, null);
    const text = await readFile(log, 'utf8');
    assert.equal(text.includes('secret-key'), false);
    assert.equal(text.includes('apiKey'), false);
    assert.equal(text.includes('http'), false);
  } finally {
    globalThis.fetch = original;
    setOddsReplay(null);
    if (previousLog == null) delete process.env.QUOTA_LOG;
    else process.env.QUOTA_LOG = previousLog;
    if (previousPath == null) delete process.env.QUOTA_LOG_PATH;
    else process.env.QUOTA_LOG_PATH = previousPath;
    process.env.QUOTA_LOG ??= '0';
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('merged book ids and cache files stay apart', () => {
  assert.deepEqual(splitBookId('fd=10,dk=20,mgm=6:44037,czr='), {
    fd: '10',
    dk: '20',
    mgm: '6:44037',
    czr: '',
  });
  assert.equal(splitBookId('34118011'), null);
  const merged = mergeBookEvents([
    {
      source: 'fanduel',
      events: [
        {
          id: '10',
          commence_time: '2026-11-20T01:15:00Z',
          home_team: 'Houston Texans',
          away_team: 'Indianapolis Colts',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [{ key: 'h2h', outcomes: [{ name: 'Houston Texans', price: -690 }] }],
            },
          ],
        },
      ],
    },
    {
      source: 'draftkings',
      events: [
        {
          id: '20',
          commence_time: '2026-11-20T01:15:00Z',
          home_team: 'Houston Texans',
          away_team: 'Indianapolis Colts',
          bookmakers: [
            {
              key: 'draftkings',
              markets: [{ key: 'h2h', outcomes: [{ name: 'Houston Texans', price: -650 }] }],
            },
          ],
        },
      ],
    },
    {
      source: 'williamhill_us',
      events: [
        {
          id: '30',
          commence_time: '2026-11-21T01:15:00Z',
          home_team: 'Houston Texans',
          away_team: 'Indianapolis Colts',
          bookmakers: [{ key: 'williamhill_us', markets: [] }],
        },
      ],
    },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0]?.id, compositeId({ fd: '10', dk: '20' }));
  assert.deepEqual(
    merged[0]?.bookmakers.map((book) => book.key),
    ['fanduel', 'draftkings'],
  );
  const hash = 'abc123';
  assert.equal(oddsCacheName(hash, 'draftkings'), `draftkings-${hash}.json`);
  assert.equal(oddsCacheName(hash, 'betmgm'), `betmgm-${hash}.json`);
  assert.equal(oddsCacheName(hash, 'caesars'), `caesars-${hash}.json`);
  assert.equal(oddsCacheName(hash, 'books'), `books-${hash}.json`);
  assert.equal(oddsCacheName(hash, 'the-odds-api'), `${hash}.json`);
  resetMergedBooks();
  assert.equal(oddsSourceLabel('books'), 'FanDuel · DraftKings · BetMGM · Caesars');
  assert.equal(oddsSourceLabel('draftkings'), 'DraftKings');
  assert.equal(oddsSourceLabel('betmgm'), 'BetMGM');
  assert.equal(oddsSourceLabel('caesars'), 'Caesars');
  assert.equal(oddsSourceLabel('nope'), '');
  recordMergedBook('betmgm', false);
  assert.equal(oddsSourceLabel('books'), 'FanDuel · DraftKings · Caesars');
  resetMergedBooks();
});

test('a direct source does not require the Odds API key', () => {
  withEnv(
    {
      ODDS_SOURCE: 'books',
      ODDS_API_KEY: undefined,
      TYPESAFE_API_KEY: 'present',
    },
    () => {
      requireRunKeys('jev');
    },
  );
  withEnv(
    {
      ODDS_SOURCE: 'draftkings',
      ODDS_API_KEY: undefined,
      TYPESAFE_API_KEY: 'present',
    },
    () => {
      requireRunKeys('jev');
    },
  );
});

test('resetBookReads drops in-memory book prices', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-espn-`);
  const previousEspn = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  let draftKingsCalls = 0;
  process.env.ESPN_CACHE_DIR = dir;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('draftkings.com')) draftKingsCalls += 1;
    return new Response(JSON.stringify({ events: [], markets: [], selections: [], sports: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const oddsUrl = 'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h';
  try {
    resetBookReads();
    assert.equal(bookCacheSize(), 0);
    await draftkingsFetch(oddsUrl);
    const afterFirst = draftKingsCalls;
    assert.ok(afterFirst > 0);
    assert.ok(draftKingsCacheSize() > 0);
    await draftkingsFetch(oddsUrl);
    assert.equal(draftKingsCalls, afterFirst);
    const cached = { id: '1', optionMarkets: [{ name: { value: 'Moneyline' } }] };
    holdBetMgmSport('11', [cached]);
    assert.equal(betMgmSessionOpen(), true);
    assert.ok(betMgmCacheSize() > 0);
    recordMergedBook('betmgm', false);
    assert.equal(oddsSourceLabel('books').includes('BetMGM'), false);
    resetBookReads();
    assert.equal(draftKingsCacheSize(), 0);
    assert.equal(betMgmCacheSize(), 0);
    assert.equal(betMgmSessionOpen(), false);
    assert.equal(bookCacheSize(), 0);
    assert.equal(oddsSourceLabel('books'), 'FanDuel · DraftKings · BetMGM · Caesars');
    assert.equal(cached.optionMarkets?.length, 1);
    await draftkingsFetch(oddsUrl);
    assert.ok(draftKingsCalls > afterFirst);
  } finally {
    globalThis.fetch = original;
    resetBookReads();
    if (previousEspn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousEspn;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a hard-empty league stays unsupported through the adapter entry and fetches nothing', async () => {
  // R22: DraftKings and Caesars configure MLB with empty: true. Until a fixture
  // proves the adapter returns games, the flag stands and the league is labeled
  // unsupported rather than silently empty. Women's college hockey and non-FanDuel
  // Formula 1 keep their flags.
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const mlb = 'https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h';
    assert.deepEqual(await draftkingsFetch(mlb), []);
    assert.deepEqual(await caesarsFetch(mlb), []);
    assert.equal(calls, 0);
    assert.equal(hardEmptyDraftKings('baseball_mlb'), true);
    assert.equal(hardEmptyCaesars('baseball_mlb'), true);
    assert.equal(hardEmptyDraftKings('americanfootball_nfl'), false);
    assert.equal(hardEmptyCaesars('americanfootball_nfl'), false);
    assert.equal(hardEmptyFanDuel('icehockey_wncaah'), true);
    assert.equal(hardEmptyFanDuel('icehockey_nhl'), false);
    assert.equal(hardEmptyCaesars('motorsport_f1'), true);
  } finally {
    globalThis.fetch = original;
    resetBookReads();
  }
});

test('coverage distinguishes unsupported, empty, a 403, an unknown sport, and a changed payload', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-cover-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_SOURCE = 'draftkings';
  setOddsReplay(null);
  const original = globalThis.fetch;
  const emptyBody = { events: [], markets: [], selections: [], sports: [] };
  try {
    // A hard-empty league never fetches and is labeled unsupported (R22).
    const mlb = await oddsGet('https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h');
    assert.deepEqual(mlb.reads, [
      {
        book: 'DraftKings',
        state: 'unsupported',
        reason: 'DraftKings is not posting this league.',
      },
    ]);
    // A supported league with nothing posted is a genuine empty (R22).
    globalThis.fetch = async () =>
      new Response(JSON.stringify(emptyBody), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    resetBookReads();
    const window = 'commenceTimeFrom=2026-12-05T00:00:00Z&commenceTimeTo=2026-12-06T00:00:00Z';
    const empty = await oddsGet(
      `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h&${window}`,
    );
    assert.deepEqual(empty.reads, [{ book: 'DraftKings', state: 'empty', reason: null }]);
    // A 403 keeps the book and the status, with no request URL (R22).
    globalThis.fetch = async () => new Response('forbidden', { status: 403 });
    resetBookReads();
    await assert.rejects(
      oddsGet(`https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h&${window}&x=1`),
      /DraftKings 403/,
    );
    // An unknown sport is not a network problem (R22).
    await assert.rejects(
      oddsGet('https://api.the-odds-api.com/v4/sports/baseball_nooo/odds?regions=us&markets=h2h'),
      /DraftKings has no odds for/,
    );
    // A 200 whose body is not JSON is a changed payload, not an empty board (R22).
    globalThis.fetch = async () =>
      new Response('not json', { status: 200, headers: { 'content-type': 'application/json' } });
    resetBookReads();
    await assert.rejects(
      oddsGet(`https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h&${window}&x=2`),
      /DraftKings 200/,
    );
  } finally {
    globalThis.fetch = original;
    resetBookReads();
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildCoverage groups one read set and keeps the first failure reason', () => {
  const reads: BookRead[] = [
    { book: 'FanDuel', state: 'answered', reason: null },
    {
      book: 'DraftKings',
      state: 'failed',
      reason: 'DraftKings did not post this league (DraftKings 403).',
    },
    { book: 'FanDuel', state: 'answered', reason: null },
    { book: 'BetMGM', state: 'unsupported', reason: 'BetMGM is not posting this league.' },
    { book: 'Caesars', state: 'empty', reason: null },
  ];
  const coverage = buildCoverage({
    configured: 'books',
    used: 'books',
    reads,
    at: '2026-12-03T15:00:00Z',
  });
  assert.deepEqual(coverage.attempted, ['FanDuel', 'DraftKings', 'BetMGM', 'Caesars']);
  assert.deepEqual(coverage.answered, ['FanDuel']);
  assert.deepEqual(coverage.empty, ['Caesars']);
  assert.deepEqual(coverage.unsupported, ['BetMGM']);
  assert.deepEqual(coverage.failed, ['DraftKings']);
  assert.equal(coverage.reason, 'DraftKings did not post this league (DraftKings 403).');
  // A failure outranks an unsupported note, which outranks an emptiness note.
  const empty = buildCoverage({
    configured: 'books',
    used: 'books',
    reads: [{ book: 'Caesars', state: 'empty', reason: null }],
    at: '2026-12-03T15:00:00Z',
  });
  assert.equal(empty.reason, null);
});

test('a cache hit rebuilds the book coverage from the saved body', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-cover2-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_SOURCE = 'books';
  setOddsReplay(null);
  const url =
    'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?regions=us&markets=h2h&commenceTimeFrom=2026-12-05T00:00:00Z&commenceTimeTo=2026-12-06T00:00:00Z';
  try {
    const { request, hash } = oddsRequestKey(url);
    const savedAt = new Date().toISOString();
    await writeFile(
      `${dir}/books-${hash}.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: [
          oddsGame('nhl1', [
            {
              key: 'fanduel',
              markets: [{ key: 'h2h', outcomes: [{ name: 'Home', price: -200 }] }],
            },
          ]),
        ],
        request,
        source: 'books',
        omitted: ['Caesars did not post this league (Caesars 403).'],
      })}\n`,
    );
    const hit = await oddsGet(url);
    assert.equal(hit.cached, true);
    assert.ok(hit.reads?.some((read) => read.book === 'FanDuel' && read.state === 'answered'));
    assert.ok(
      hit.reads?.some(
        (read) => read.book === 'Caesars' && read.state === 'failed' && read.reason?.includes('Caesars 403'),
      ),
    );
  } finally {
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a dated run does not reuse another day from the family cache', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const saved =
    'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h&commenceTimeFrom=2026-11-21T05:00:00Z&commenceTimeTo=2026-11-22T05:00:00Z';
  const next =
    'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h&commenceTimeFrom=2026-11-22T05:00:00Z&commenceTimeTo=2026-11-23T05:00:00Z';
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'books';
  setOddsReplay(null);
  try {
    const { hash, request } = oddsRequestKey(saved);
    const game = {
      ...oddsGame('nov-21'),
      commence_time: '2026-11-21T18:00:00Z',
      bookmakers: [{ key: 'fanduel', markets: [{ key: 'h2h', outcomes: [{ name: 'Home', price: -150 }] }] }],
    };
    await writeFile(
      `${dir}/${oddsCacheName(hash, 'books')}`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        body: [game],
        request,
        source: 'books',
      })}\n`,
    );
    const missed = await oddsGet(next, undefined, { cacheOnly: true });
    assert.equal(missed.skipped, true);
    assert.equal(missed.body, null);
  } finally {
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a partial merged read stays fresh for 30 minutes', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const url = 'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h';
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'books';
  setOddsReplay(null);
  try {
    const { hash, request } = oddsRequestKey(url);
    const file = `${dir}/${oddsCacheName(hash, 'books')}`;
    const game = {
      ...oddsGame('partial'),
      bookmakers: [{ key: 'fanduel', markets: [{ key: 'h2h', outcomes: [{ name: 'Home', price: -150 }] }] }],
    };
    const write = (savedAt: string) =>
      writeFile(
        file,
        `${JSON.stringify({
          savedAt,
          remaining: null,
          body: [game],
          request,
          source: 'books',
          partial: true,
        })}\n`,
      );
    await write(new Date(Date.now() - 31 * 60_000).toISOString());
    const stale = await oddsGet(url, undefined, { cacheOnly: true });
    assert.equal(stale.skipped, true);
    await write(new Date(Date.now() - 5 * 60_000).toISOString());
    const fresh = await oddsGet(url, undefined, { cacheOnly: true });
    assert.equal(fresh.cached, true);
    assert.ok(Array.isArray(fresh.body));
    assert.equal(fresh.body[0]?.id, 'partial');
  } finally {
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('QUOTA_LOG=1 uses the default file and a path is QUOTA_LOG_PATH', () => {
  const previousLog = process.env.QUOTA_LOG;
  const previousPath = process.env.QUOTA_LOG_PATH;
  try {
    process.env.QUOTA_LOG = '0';
    delete process.env.QUOTA_LOG_PATH;
    assert.equal(quotaLogFile(), '');
    process.env.QUOTA_LOG = '1';
    assert.equal(quotaLogFile(), '');
    process.env.QUOTA_LOG_PATH = '/tmp/parlay-quota.jsonl';
    assert.equal(quotaLogFile(), '/tmp/parlay-quota.jsonl');
  } finally {
    if (previousLog == null) delete process.env.QUOTA_LOG;
    else process.env.QUOTA_LOG = previousLog;
    if (previousPath == null) delete process.env.QUOTA_LOG_PATH;
    else process.env.QUOTA_LOG_PATH = previousPath;
    process.env.QUOTA_LOG ??= '0';
  }
});

test('a family cache hit has to cover the requested window', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-window-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const sport =
    'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h&oddsFormat=american';
  const narrow = `${sport}&commenceTimeFrom=2026-11-21T05:00:00Z&commenceTimeTo=2026-11-22T05:00:00Z`;
  const wide = `${sport}&commenceTimeFrom=2026-11-21T05:00:00Z&commenceTimeTo=2026-11-26T05:00:00Z`;
  const day = `${sport}&commenceTimeFrom=2026-11-22T05:00:00Z&commenceTimeTo=2026-11-23T05:00:00Z`;
  const event = (id: string, time: string) => ({
    id,
    commence_time: time,
    home_team: 'Home',
    away_team: 'Away',
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'Home', price: -150 },
              { name: 'Away', price: 130 },
            ],
          },
        ],
      },
    ],
  });
  const save = async (url: string, savedAt: string, body: unknown) => {
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${oddsCacheName(hash, 'books')}`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body,
        request,
        source: 'books',
      })}\n`,
    );
  };
  const previousHours = process.env.ODDS_CACHE_HOURS;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_CACHE_HOURS = '168';
  process.env.ODDS_SOURCE = 'books';
  setOddsReplay(null);
  try {
    // savedAt has to stay inside the cache lifetime. The wide file is older so a newer miss cannot hide it.
    const newer = new Date().toISOString();
    const older = new Date(Date.now() - 60_000).toISOString();
    await save(narrow, newer, [event('nov-21', '2026-11-21T18:00:00Z')]);
    const missed = await oddsGet(wide, undefined, { cacheOnly: true });
    assert.equal(missed.skipped, true);
    await save(wide, older, [
      event('nov-21', '2026-11-21T18:00:00Z'),
      event('nov-22', '2026-11-22T18:00:00Z'),
      event('nov-25', '2026-11-25T18:00:00Z'),
    ]);
    const covered = await oddsGet(wide, undefined, { cacheOnly: true });
    assert.equal(covered.cached, true);
    assert.deepEqual((covered.body as { id: string }[]).map((row) => row.id).sort(), ['nov-21', 'nov-22', 'nov-25']);
    const sliced = await oddsGet(day, undefined, { cacheOnly: true });
    assert.equal(sliced.cached, true);
    assert.deepEqual(
      (sliced.body as { id: string }[]).map((row) => row.id),
      ['nov-22'],
    );
  } finally {
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousHours == null) delete process.env.ODDS_CACHE_HOURS;
    else process.env.ODDS_CACHE_HOURS = previousHours;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a partial merged read is stored and an empty partial slate is not', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-partial-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const previousEspn = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  const game = {
    id: 'mlb-1',
    startDate: '2026-11-21T18:00:00Z',
    fixtureType: 'PairGame',
    stage: 'PreMatch',
    isOpenForBetting: true,
    competition: { name: { value: 'MLB' } },
    participants: [
      { name: { value: 'New York Yankees' }, properties: { type: 'HomeTeam' } },
      { name: { value: 'Boston Red Sox' }, properties: { type: 'AwayTeam' } },
    ],
    optionMarkets: [
      {
        name: { value: 'Moneyline' },
        parameters: [
          { key: 'MarketType', value: '2way' },
          { key: 'Period', value: 'FullTime' },
        ],
        options: [
          { name: { value: 'New York Yankees' }, price: { americanOdds: -150 }, status: 'Visible' },
          { name: { value: 'Boston Red Sox' }, price: { americanOdds: 130 }, status: 'Visible' },
        ],
      },
    ],
  };
  const filled = 'https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h&oddsFormat=american';
  const empty =
    'https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h,spreads&oddsFormat=american';
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  delete process.env.ODDS_SOURCE;
  process.env.ESPN_CACHE_DIR = dir;
  setOddsReplay(null);
  globalThis.fetch = async () => {
    throw new Error('stubbed book read');
  };
  try {
    holdBetMgmSport('23', [game]);
    const saved = await oddsGet(filled);
    assert.equal(saved.cached, false);
    const { hash } = oddsRequestKey(filled);
    const raw = await readFile(`${dir}/${oddsCacheName(hash, 'books')}`, 'utf8');
    const record = JSON.parse(raw) as { partial?: boolean; body?: { id?: string }[] };
    assert.equal(record.partial, true);
    assert.match(record.body?.[0]?.id ?? '', /mlb-1/);
    holdBetMgmSport('23', []);
    const blank = await oddsGet(empty);
    assert.equal(blank.cached, false);
    const missed = oddsCacheName(oddsRequestKey(empty).hash, 'books');
    const names = await readdir(dir);
    assert.equal(names.includes(missed), false);
  } finally {
    resetBookReads();
    setOddsReplay(null);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousEspn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousEspn;
    await rm(dir, { recursive: true, force: true });
  }
});

test('QUOTA_LOG set to a path warns and writes there', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-quota-`);
  const log = `${dir}/x.jsonl`;
  const previousLog = process.env.QUOTA_LOG;
  const previousPath = process.env.QUOTA_LOG_PATH;
  const errors: string[] = [];
  const write = console.error;
  console.error = (message?: unknown) => {
    errors.push(String(message ?? ''));
  };
  process.env.QUOTA_LOG = log;
  delete process.env.QUOTA_LOG_PATH;
  try {
    assert.equal(quotaLogFile(), log);
    assert.equal(quotaLogFile(), log);
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? '', /QUOTA_LOG_PATH/);
    await appendQuota(
      quotaEntry('/v4/sports/americanfootball_nfl/odds', 'cached', null, new Date('2026-11-20T18:00:00Z')),
    );
    const text = await readFile(log, 'utf8');
    assert.match(text, /americanfootball_nfl/);
    assert.equal(text.includes('apiKey'), false);
  } finally {
    console.error = write;
    if (previousLog == null) delete process.env.QUOTA_LOG;
    else process.env.QUOTA_LOG = previousLog;
    if (previousPath == null) delete process.env.QUOTA_LOG_PATH;
    else process.env.QUOTA_LOG_PATH = previousPath;
    process.env.QUOTA_LOG ??= '0';
    await rm(dir, { recursive: true, force: true });
  }
});

test('a corrupt replay save reports the cache and never fetches (R08)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-replay-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const original = globalThis.fetch;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_SOURCE = 'the-odds-api';
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched += 1;
    throw new Error('odds fetch should not run');
  };
  const url = 'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?regions=us&markets=h2h';
  try {
    await writeOdds(dir, url, new Date().toISOString(), { nope: true });
    setOddsReplay(easternDay(new Date().toISOString()));
    await assert.rejects(oddsGet(url), /corrupt/);
    await assert.rejects(oddsGet(url), /unexpected payload/);
    assert.equal(fetched, 0);
  } finally {
    setOddsReplay(null);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a malformed favored book loses to a valid later book (R08)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r08b-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const original = globalThis.fetch;
  const game = {
    id: 'mlb-8',
    startDate: '2026-11-21T18:00:00Z',
    fixtureType: 'PairGame',
    stage: 'PreMatch',
    isOpenForBetting: true,
    competition: { name: { value: 'MLB' } },
    participants: [
      { name: { value: 'New York Yankees' }, properties: { type: 'HomeTeam' } },
      { name: { value: 'Boston Red Sox' }, properties: { type: 'AwayTeam' } },
    ],
    optionMarkets: [
      {
        name: { value: 'Moneyline' },
        parameters: [
          { key: 'MarketType', value: '2way' },
          { key: 'Period', value: 'FullTime' },
        ],
        options: [
          { name: { value: 'New York Yankees' }, price: { americanOdds: -150 }, status: 'Visible' },
          { name: { value: 'Boston Red Sox' }, price: { americanOdds: 130 }, status: 'Visible' },
        ],
      },
    ],
  };
  const url = 'https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h&oddsFormat=american';
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  delete process.env.ODDS_SOURCE;
  globalThis.fetch = async (input) => {
    const target = String(input);
    // FanDuel answers with garbage; every other host is refused.
    if (target.includes('fanduel')) return new Response('<html>no</html>');
    throw new Error('book refused');
  };
  try {
    holdBetMgmSport('23', [game]);
    const result = await oddsGet(url);
    const body = result.body as { id?: string }[];
    // The valid later book still prices the slate.
    assert.equal(Array.isArray(body), true);
    assert.match(body[0]?.id ?? '', /mlb-8/);
    const notes = (result.omitted ?? []).join(' ');
    assert.match(notes, /FanDuel/);
    // The diagnostics stay safe.
    assert.equal(notes.includes('api.the-odds-api.com'), false);
  } finally {
    resetBookReads();
    setOddsReplay(null);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});
