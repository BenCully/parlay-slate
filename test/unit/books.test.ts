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

test('FanDuel prop types map onto the markets the boards ask for', () => {
  assert.deepEqual(classifyProp('ANY_TIME_TOUCHDOWN_SCORER'), {
    key: 'player_anytime_td',
    kind: 'yes',
  });
  assert.deepEqual(classifyProp('PLAYER_X_PASSING_YARDS_HIGH'), {
    key: 'player_pass_yds',
    kind: 'ou',
  });
  assert.deepEqual(classifyProp('PLAYER_LOW_RECEIVING_YARDS_CFB'), {
    key: 'player_reception_yds',
    kind: 'ou',
  });
  assert.deepEqual(classifyProp('PLAYER_M_TOTAL_MADE_3_POINT_FIELD_GOALS'), {
    key: 'player_threes',
    kind: 'ou',
  });
  assert.deepEqual(classifyProp('PLAYER_TOTAL_SHOTS'), { key: 'player_shots_on_goal', kind: 'ou' });
  assert.deepEqual(classifyProp('PLAYER_TOTAL_POINTS'), { key: 'player_points', kind: 'ou' });
  assert.deepEqual(classifyProp('PLAYER_TOTAL_REBOUNDS'), { key: 'player_rebounds', kind: 'ou' });
  assert.deepEqual(classifyProp('PLAYER_TOTAL_ASSISTS'), { key: 'player_assists', kind: 'ou' });
  assert.equal(classifyProp('TO_SCORE_25+_POINTS_CBB'), null);
  assert.deepEqual(classifyProp('TO_SCORE'), { key: 'player_goal_scorer_anytime', kind: 'yes' });
  assert.deepEqual(classifyProp('PLAYER_TO_HAVE_2_OR_MORE_SHOTS'), {
    key: 'player_shots',
    kind: 'milestone',
    point: 1.5,
  });
  assert.deepEqual(classifyProp('PLAYER_TO_HAVE_1_OR_MORE_SHOTS_ON_TARGET'), {
    key: 'player_shots_on_target',
    kind: 'milestone',
    point: 0.5,
  });
  assert.equal(classifyProp('PLAYER_X_ALT_PASSING_YARDS_HIGH'), null);
  assert.equal(classifyProp('PLAYER_X_1ST_QUARTER_PASSING_YARDS'), null);
  assert.equal(classifyProp('PLAYER_X_PASSING_+_RUSHING_YARDS'), null);
  assert.equal(classifyProp('TO_SCORE_2_OR_MORE_GOALS'), null);
});

test('FanDuel runners become over, under, and yes outcomes', () => {
  assert.deepEqual(
    propOutcomes({ key: 'player_pass_yds', kind: 'ou' }, [
      {
        runnerName: 'Daniel Jones Over',
        handicap: 180.5,
        resultType: 'OVER',
        odds: -114,
        runnerStatus: 'ACTIVE',
      },
      {
        runnerName: 'Daniel Jones Under',
        handicap: 180.5,
        resultType: 'UNDER',
        odds: -106,
        runnerStatus: 'ACTIVE',
      },
      {
        runnerName: 'Daniel Jones Over',
        handicap: 0,
        resultType: 'OVER',
        odds: -600,
        runnerStatus: 'ACTIVE',
      },
    ]),
    [
      { name: 'Over', description: 'Daniel Jones', price: -114, point: 180.5 },
      { name: 'Under', description: 'Daniel Jones', price: -106, point: 180.5 },
    ],
  );
  assert.deepEqual(
    propOutcomes({ key: 'player_shots_on_goal', kind: 'ou' }, [
      {
        runnerName: 'Alex DeBrincat - Over',
        handicap: 3.5,
        resultType: 'OVER',
        odds: -115.4,
        runnerStatus: 'ACTIVE',
      },
    ]),
    [{ name: 'Over', description: 'Alex DeBrincat', price: -115, point: 3.5 }],
  );
  assert.deepEqual(
    propOutcomes({ key: 'player_anytime_td', kind: 'yes' }, [
      { runnerName: 'Jonathan Taylor', handicap: 0, odds: 125, runnerStatus: 'ACTIVE' },
      { runnerName: 'No', handicap: 0, odds: -150, runnerStatus: 'ACTIVE' },
    ]),
    [{ name: 'Yes', description: 'Jonathan Taylor', price: 125, point: null }],
  );
  assert.deepEqual(
    propOutcomes({ key: 'player_shots', kind: 'milestone', point: 1.5 }, [
      { runnerName: 'Erling Haaland', handicap: 0, odds: -140, runnerStatus: 'SUSPENDED' },
      { runnerName: 'Phil Foden', handicap: 0, odds: 120, runnerStatus: 'ACTIVE' },
    ]),
    [{ name: 'Over', description: 'Phil Foden', price: 120, point: 1.5 }],
  );
});

test('FanDuel college names match ESPN location and short name', () => {
  const index = buildTeamIndex(
    [
      collegeTeam('150', 'Duke Blue Devils', 'Duke', 'Duke', 'DUKE', 'Blue Devils'),
      collegeTeam('228', 'Clemson Tigers', 'Clemson', 'Clemson', 'CLEM', 'Tigers'),
      collegeTeam('130', 'Michigan Wolverines', 'Michigan', 'Michigan', 'MICH', 'Wolverines'),
      collegeTeam('127', 'Michigan State Spartans', 'Michigan St', 'Michigan State', 'MSU', 'Spartans'),
      collegeTeam('251', 'Texas Longhorns', 'Texas', 'Texas', 'TEX', 'Longhorns'),
      collegeTeam('245', 'Texas A&M Aggies', 'Texas A&M', 'Texas A&M', 'TA&M', 'Aggies'),
      collegeTeam('61', 'Georgia Bulldogs', 'Georgia', 'Georgia', 'UGA', 'Bulldogs'),
      collegeTeam('2247', 'Georgia State Panthers', 'Georgia St', 'Georgia State', 'GAST', 'Panthers'),
      collegeTeam('2294', 'Iowa Hawkeyes', 'Iowa', 'Iowa', 'IOWA', 'Hawkeyes'),
      collegeTeam('66', 'Iowa State Cyclones', 'Iowa State', 'Iowa State', 'ISU', 'Cyclones'),
      collegeTeam('99', 'LSU Tigers', 'LSU', 'LSU', 'LSU', 'Tigers'),
      collegeTeam('30', 'USC Trojans', 'USC', 'USC', 'USC', 'Trojans'),
      collegeTeam('252', 'BYU Cougars', 'BYU', 'BYU', 'BYU', 'Cougars'),
      collegeTeam('145', 'Ole Miss Rebels', 'Ole Miss', 'Ole Miss', 'MISS', 'Rebels'),
      collegeTeam('152', 'NC State Wolfpack', 'NC State', 'NC State', 'NCSU', 'Wolfpack'),
      collegeTeam('2534', 'Sam Houston Bearkats', 'Sam Houston', 'Sam Houston', 'SHSU', 'Bearkats'),
      collegeTeam('2026', 'App State Mountaineers', 'App State', 'App State', 'APP', 'Mountaineers'),
      collegeTeam('41', 'UConn Huskies', 'UConn', 'UConn', 'CONN', 'Huskies'),
      collegeTeam('62', "Hawai'i Rainbow Warriors", "Hawai'i", "Hawai'i", 'HAW', 'Rainbow Warriors'),
      collegeTeam('2390', 'Miami Hurricanes', 'Miami', 'Miami', 'MIA', 'Hurricanes'),
      collegeTeam('193', 'Miami (OH) RedHawks', 'Miami OH', 'Miami (OH)', 'M-OH', 'RedHawks'),
      collegeTeam('2433', 'UL Monroe Warhawks', 'UL Monroe', 'UL Monroe', 'ULM', 'Warhawks'),
      collegeTeam('194', 'Ohio State Buckeyes', 'Ohio State', 'Ohio State', 'OSU', 'Buckeyes'),
      collegeTeam('3161', 'Ohio State Newark Titans', 'Osunewark', 'Ohio State Newark', 'OSU', 'Titans'),
      collegeTeam('2429', 'Charlotte 49ers', 'Charlotte', 'Charlotte', 'CLT', '49ers'),
      collegeTeam('3253', 'Charlotte Saints', 'Faith NC', 'Charlotte', 'COLLE', 'Saints'),
      collegeTeam('2653', 'Troy Trojans', 'Troy', 'Troy', 'TROY', 'Trojans'),
      collegeTeam('3237', 'Troy Vikings', 'Hudson', 'Troy', 'HVCC', 'Vikings'),
      collegeTeam('12', 'LA Clippers', 'Clippers', 'LA', 'LAC', 'Clippers'),
    ],
    'football',
  );
  const name = (team: string) => resolveTeamName(team, index, 'football');
  assert.equal(name('Duke'), 'Duke Blue Devils');
  assert.equal(name('Clemson'), 'Clemson Tigers');
  assert.equal(name('Ohio State'), 'Ohio State Buckeyes');
  assert.equal(name('Michigan'), 'Michigan Wolverines');
  assert.equal(name('Michigan State'), 'Michigan State Spartans');
  assert.equal(name('Texas'), 'Texas Longhorns');
  assert.equal(name('Texas A&M'), 'Texas A&M Aggies');
  assert.equal(name('Georgia'), 'Georgia Bulldogs');
  assert.equal(name('Georgia State'), 'Georgia State Panthers');
  assert.equal(name('Iowa'), 'Iowa Hawkeyes');
  assert.equal(name('Iowa State'), 'Iowa State Cyclones');
  assert.equal(name('LSU'), 'LSU Tigers');
  assert.equal(name('USC'), 'USC Trojans');
  assert.equal(name('BYU'), 'BYU Cougars');
  assert.equal(name('Ole Miss'), 'Ole Miss Rebels');
  assert.equal(name('NC State'), 'NC State Wolfpack');
  assert.equal(name('Sam Houston State'), 'Sam Houston Bearkats');
  assert.equal(name('Appalachian State'), 'App State Mountaineers');
  assert.equal(name('Connecticut'), 'UConn Huskies');
  assert.equal(name('Hawaii'), "Hawai'i Rainbow Warriors");
  assert.equal(name('Miami'), 'Miami Hurricanes');
  assert.equal(name('Miami Florida'), 'Miami Hurricanes');
  assert.equal(name('Miami (OH)'), 'Miami (OH) RedHawks');
  assert.equal(name('UL Monroe'), 'UL Monroe Warhawks');
  assert.equal(name('Charlotte'), 'Charlotte 49ers');
  assert.equal(name('Troy'), 'Troy Trojans');
  assert.equal(name('OSU'), 'OSU');
  assert.equal(name('Los Angeles Clippers'), 'LA Clippers');
});

test('mls names resolve to the espn club, and inter stays internazionale', () => {
  const rows: [string, string][] = [
    ['LAFC', 'LAFC'],
    ['LA Galaxy', 'LA Galaxy'],
    ['Inter Miami CF', 'Miami'],
    ['Philadelphia Union', 'Philadelphia'],
    ['New England Revolution', 'New England'],
    ['Chicago Fire FC', 'Chicago'],
    ['D.C. United', 'D.C. United'],
    ['Red Bull New York', 'Red Bull NY'],
    ['New York City FC', 'NYCFC'],
    ['St. Louis CITY SC', 'St. Louis'],
    ['Columbus Crew', 'Columbus'],
    ['Sporting Kansas City', 'Kansas City'],
    ['Houston Dynamo FC', 'Houston'],
    ['San Jose Earthquakes', 'San Jose'],
    ['Portland Timbers', 'Portland'],
  ];
  const index = buildTeamIndex(
    rows.map(([displayName, shortDisplayName], id) => ({
      id: String(id),
      displayName,
      shortDisplayName,
      name: displayName,
    })),
    'club',
  );
  const name = (posted: string) => resolvePostedName(posted, index, 'club');
  assert.equal(name('Los Angeles FC'), 'LAFC');
  assert.equal(name('Los Angeles Galaxy'), 'LA Galaxy');
  assert.equal(name('LA Galaxy'), 'LA Galaxy');
  assert.equal(name('Inter Miami'), 'Inter Miami CF');
  assert.equal(name('Inter'), 'Inter');
  assert.equal(name('Philadelphia'), 'Philadelphia Union');
  assert.equal(name('NE Revolution'), 'New England Revolution');
  assert.equal(name('CHI Fire'), 'Chicago Fire FC');
  assert.equal(name('DC United'), 'D.C. United');
  assert.equal(name('New York Red Bulls'), 'Red Bull New York');
  assert.equal(name('NY Red Bulls'), 'Red Bull New York');
  assert.equal(name('NYC FC'), 'New York City FC');
  assert.equal(name('NYCFC'), 'New York City FC');
  assert.equal(name('St Louis City SC'), 'St. Louis CITY SC');
  assert.equal(name('St. Louis City'), 'St. Louis CITY SC');
  assert.equal(name('Columbus'), 'Columbus Crew');
  assert.equal(name('Sporting KC'), 'Sporting Kansas City');
  assert.equal(name('SKC'), 'Sporting Kansas City');
  assert.equal(name('HOU Dynamo'), 'Houston Dynamo FC');
  assert.equal(name('SJ Earthquakes'), 'San Jose Earthquakes');
  assert.equal(name('POR Timbers'), 'Portland Timbers');
  assert.equal(clubKey('Los Angeles Clippers'), 'la clippers');
  assert.equal(clubKey('Inter'), 'internazionale');
});

test('a repeated soccer club name still resolves an alias', () => {
  const index = buildTeamIndex(
    [
      {
        id: '160',
        displayName: 'Paris Saint-Germain',
        shortDisplayName: 'PSG',
        name: 'Paris Saint-Germain',
      },
      { id: '121', displayName: 'AS Roma', shortDisplayName: 'Roma', name: 'AS Roma' },
      { id: '89', displayName: 'Sunderland', shortDisplayName: 'Sunderland', name: 'Sunderland' },
    ],
    'club',
  );
  assert.equal(resolveTeamName('Paris St-G', index, 'club'), 'Paris Saint-Germain');
  assert.equal(resolveTeamName('AS Roma', index, 'club'), 'AS Roma');
  assert.equal(index.get('paris saint germain')?.length, 1);
});

test('FanDuel totals keep Over and Under, and soccer v is home first', () => {
  const totals = marketOutcomes(
    {
      runners: [
        { selectionId: 1, runnerName: 'Over' },
        { selectionId: 2, runnerName: 'Under' },
        { selectionId: 3, runnerName: 'Over', runnerStatus: 'SUSPENDED' },
      ],
    },
    {
      runnerDetails: [
        {
          selectionId: 1,
          runnerStatus: 'ACTIVE',
          handicap: 2.5,
          winRunnerOdds: { americanDisplayOdds: { americanOdds: -115.4 } },
        },
        {
          selectionId: 2,
          runnerStatus: 'ACTIVE',
          handicap: 2.5,
          winRunnerOdds: { americanDisplayOdds: { americanOdds: -105 } },
        },
        {
          selectionId: 3,
          runnerStatus: 'SUSPENDED',
          handicap: 2.5,
          winRunnerOdds: { americanDisplayOdds: { americanOdds: 100 } },
        },
      ],
    },
  );
  assert.deepEqual(
    totals.map((row) => ({ name: row.name, price: row.price, point: row.point })),
    [
      { name: 'Over', price: -115, point: 2.5 },
      { name: 'Under', price: -105, point: 2.5 },
    ],
  );
  assert.deepEqual(sidesFromName('Buffalo Bills @ Kansas City Chiefs'), {
    away: 'Buffalo Bills',
    home: 'Kansas City Chiefs',
  });
  assert.deepEqual(sidesFromName('Liverpool v Manchester United'), {
    home: 'Liverpool',
    away: 'Manchester United',
  });
  assert.deepEqual(sidesFromName('No separator'), { away: 'Away', home: 'Home' });
  const index = buildTeamIndex(
    [
      collegeTeam('145', 'Ole Miss Rebels', 'Ole Miss', 'Ole Miss', 'MISS', 'Rebels'),
      collegeTeam('2695', 'Wofford Terriers', 'Wofford', 'Wofford', 'WOF', 'Terriers'),
    ],
    'football',
  );
  const resolve = (name: string) => resolveTeamName(name, index, 'football');
  assert.deepEqual(eventSides('Wofford @ Ole Miss', [{ name: 'Wofford Terriers', kind: 'AWAY' }], resolve), {
    home: 'Ole Miss Rebels',
    away: 'Wofford Terriers',
  });
});

test('a FanDuel read ignores an Odds API cache record', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const url = 'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h';
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_SOURCE = 'fanduel';
  setOddsReplay(null);
  try {
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: 10,
        body: [{ id: 'odds-api' }],
        request,
      })}\n`,
    );
    const result = await oddsGet(url, undefined, { cacheOnly: true });
    assert.equal(result.skipped, true);
    assert.equal(result.cached, false);
  } finally {
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('FanDuel cache files do not replace Odds API files', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const url =
    'https://api.the-odds-api.com/v4/sports/soccer_uefa_champs_league/odds?regions=us&markets=h2h,spreads,totals';
  const savedAt = new Date().toISOString();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  setOddsReplay(null);
  try {
    const { hash, request } = oddsRequestKey(url);
    assert.equal(oddsCacheName(hash, 'the-odds-api'), `${hash}.json`);
    assert.equal(oddsCacheName(hash, 'fanduel'), `fanduel-${hash}.json`);
    assert.notEqual(oddsCacheName(hash, 'fanduel'), oddsCacheName(hash, 'the-odds-api'));
    const event = (id: string) => ({
      id,
      commence_time: '2026-11-18T20:00:00Z',
      home_team: 'Home',
      away_team: 'Away',
      bookmakers: [],
    });
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt,
        remaining: 10,
        body: [event('odds-api')],
        request,
      })}\n`,
    );
    await writeFile(
      `${dir}/fanduel-${hash}.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: [event('fanduel-game')],
        request,
        source: 'fanduel',
      })}\n`,
    );
    await writeFile(
      `${dir}/fanduel-prop.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: event('prop'),
        request: '/v4/sports/soccer_uefa_champs_league/events/99/odds?markets=player_goal_scorer_anytime',
        source: 'fanduel',
      })}\n`,
    );
    process.env.ODDS_SOURCE = 'fanduel';
    const hit = await oddsGet(url);
    assert.equal(hit.cached, true);
    assert.ok(Array.isArray(hit.body));
    assert.equal(hit.body[0]?.id, 'fanduel-game');
    const legacy = JSON.parse(await readFile(`${dir}/${hash}.json`, 'utf8')) as {
      body: { id: string }[];
    };
    assert.equal(legacy.body[0]?.id, 'odds-api');
    delete process.env.ODDS_SOURCE;
    const days = await listSavedOdds();
    const champs = days.filter((day) => day.day === easternDay(savedAt));
    assert.deepEqual(
      champs.map((day) => day.source),
      ['the-odds-api', 'fanduel'],
    );
    assert.equal(champs[0]?.props, 0);
    assert.equal(champs[1]?.props, 1);
    assert.equal(champs[0]?.slates[0]?.sport, 'soccer_uefa_champs_league');
    assert.equal(champs[1]?.slates[0]?.games, 1);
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

test('direct books normalize the Illinois shapes the boards already read', async () => {
  const draftkings = await fixture('draftkings.json');
  const slate = normalizeDraftKings(draftkings, { from: '', to: '', resolve: same });
  const nfl = slate.find((event) => event.id === '34118011');
  const soccer = slate.find((event) => event.id === 'soccer1');
  assert.ok(nfl && soccer);
  assert.deepEqual(outcomes(nfl, 'h2h'), [
    { name: 'IND Colts', price: 500 },
    { name: 'HOU Texans', price: -690 },
  ]);
  assert.deepEqual(
    outcomes(soccer, 'h2h').map((row) => row.name),
    ['Man City', 'Draw', 'Fulham'],
  );
  assert.deepEqual(
    outcomes(soccer, 'spreads').map((row) => row.point),
    [0.5, -0.5],
  );
  assert.deepEqual(
    outcomes(soccer, 'totals').map((row) => row.point),
    [2.5, 2.5],
  );
  const props = normalizeDraftKings(draftkings, {
    from: '',
    to: '',
    resolve: same,
    props: true,
    eventId: '34118011',
  });
  const propEvent = props.find((event) => event.id === '34118011');
  assert.ok(propEvent);
  assert.deepEqual(outcomes(propEvent, 'player_pass_yds'), [
    { name: 'Over', price: -112, point: 303.5, description: 'Joe Burrow' },
    { name: 'Under', price: -112, point: 303.5, description: 'Joe Burrow' },
  ]);
  assert.deepEqual(outcomes(propEvent, 'player_anytime_td'), [
    { name: 'Yes', price: -140, description: 'Chase Brown' },
  ]);
  assert.equal(
    propEvent.bookmakers[0]?.markets.some(
      (market) => market.key === 'player_pass_yds' && market.outcomes.some((row) => row.description === '220+'),
    ),
    false,
  );

  const caesars = await fixture('caesars.json');
  const caesarsSlate = normalizeCaesars(caesars.events, {
    from: '',
    to: '',
    resolve: same,
    mode: 'slate',
  });
  const texans = caesarsSlate.find((event) => event.home_team === 'Houston Texans');
  const bodo = caesarsSlate.find((event) => event.home_team === 'Bodo/Glimt');
  assert.ok(texans && bodo);
  const caesarsSpread = outcomes(texans, 'spreads');
  assert.deepEqual(
    caesarsSpread.find((row) => row.name === 'Houston Texans'),
    { name: 'Houston Texans', price: -110, point: -12.5 },
  );
  assert.deepEqual(
    caesarsSpread.find((row) => row.name === 'Indianapolis Colts'),
    { name: 'Indianapolis Colts', price: -110, point: 12.5 },
  );
  assert.deepEqual(
    outcomes(bodo, 'h2h').map((row) => row.name),
    ['Bodo/Glimt', 'Draw', 'Fulham'],
  );
  const caesarsProps = normalizeCaesars(caesars.events, {
    from: '',
    to: '',
    resolve: same,
    mode: 'props',
  });
  const passing = caesarsProps.find((event) => outcomes(event, 'player_pass_yds').length);
  assert.ok(passing);
  assert.deepEqual(outcomes(passing, 'player_pass_yds'), [
    { name: 'Over', price: -115, point: 253.5, description: 'C.J. Stroud' },
    { name: 'Under', price: -105, point: 253.5, description: 'C.J. Stroud' },
  ]);
  assert.equal(
    passing.bookmakers[0]?.markets.some((market) => market.outcomes.some((row) => row.description === 'Daniel Jones')),
    false,
  );

  const betmgm = await fixture('betmgm.json');
  const nflMgm = normalizeBetMgm([betmgm.fixtures[0]], {
    from: '',
    to: '',
    resolve: same,
    soccer: false,
    mode: 'slate',
  });
  assert.equal(nflMgm[0]?.id, '6:44037');
  assert.deepEqual(
    outcomes(nflMgm[0]!, 'h2h').map((row) => row.name),
    ['Pittsburgh Steelers', 'Philadelphia Eagles'],
  );
  assert.deepEqual(
    outcomes(nflMgm[0]!, 'spreads').map((row) => ({ name: row.name, point: row.point })),
    [
      { name: 'Pittsburgh Steelers', point: -4 },
      { name: 'Philadelphia Eagles', point: 4 },
    ],
  );
  const soccerMgm = normalizeBetMgm([betmgm.fixtures[1]], {
    from: '',
    to: '',
    resolve: same,
    soccer: true,
    mode: 'slate',
  });
  assert.equal(outcomes(soccerMgm[0]!, 'h2h').length, 0);
  assert.deepEqual(
    outcomes(soccerMgm[0]!, 'spreads').map((row) => ({ name: row.name, point: row.point })),
    [
      { name: 'Newcastle United', point: 0.5 },
      { name: 'Arsenal', point: -0.5 },
    ],
  );
  assert.deepEqual(
    outcomes(soccerMgm[0]!, 'totals').map((row) => row.point),
    [2.5, 2.5],
  );
  const mgmProps = normalizeBetMgm(betmgm.fixtures, {
    from: '',
    to: '',
    resolve: same,
    soccer: false,
    mode: 'props',
  });
  const steelers = mgmProps.find((event) => event.id === '6:44037');
  assert.ok(steelers);
  assert.deepEqual(outcomes(steelers, 'player_pass_yds'), [
    { name: 'Over', price: -115, point: 205.5, description: 'Aaron Rodgers' },
    { name: 'Under', price: -105, point: 205.5, description: 'Aaron Rodgers' },
  ]);
  assert.deepEqual(outcomes(steelers, 'player_anytime_td'), [
    { name: 'Yes', price: 120, description: 'DeVonta Smith' },
  ]);
});

test('BetMGM spread copy leaves the cached fixture alone', () => {
  const fixture = { id: '1', optionMarkets: [{ name: { value: 'Moneyline' } }] };
  const next = attachSpreads(fixture, [{ name: { value: 'Spread' } }]);
  assert.notEqual(next, fixture);
  assert.equal(fixture.optionMarkets?.length, 1);
  assert.equal(next.optionMarkets?.length, 2);
  assert.notEqual(next.optionMarkets, fixture.optionMarkets);
});

test('bookEventId reads one book from a merged prop id', async () => {
  const combined = 'fd=10,dk=20,mgm=6:44037,czr=';
  assert.equal(bookEventId(combined, 'fd'), '10');
  assert.equal(bookEventId(combined, 'dk'), '20');
  assert.equal(bookEventId(combined, 'mgm'), '6:44037');
  assert.equal(bookEventId(combined, 'czr'), '');
  assert.equal(bookEventId('fd=,dk=20,mgm=6:44037,czr=9', 'fd'), '');
  assert.equal(bookEventId('34118011', 'fd'), '34118011');
  assert.equal(bookEventId('fd%3D10%2Cdk%3D20%2Cmgm%3D6%3A44037%2Cczr%3D', 'dk'), '20');
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const url =
      'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/fd=,dk=20,mgm=6:1,czr=/odds?markets=player_pass_yds';
    assert.deepEqual(await fanduelFetch(url), []);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('a merged props read keeps every book even when the team names differ', () => {
  const priced = (key: string, player: string) => ({
    key,
    markets: [
      {
        key: 'player_goal_scorer_anytime',
        outcomes: [{ name: 'Yes', price: -110, description: player }],
      },
    ],
  });
  const merged = mergePropEvent('fd=10,dk=20,mgm=,czr=', [
    {
      source: 'fanduel',
      events: [
        {
          id: '10',
          commence_time: '2026-11-21T15:00:00Z',
          home_team: 'Man City',
          away_team: 'Arsenal',
          bookmakers: [priced('fanduel', 'Haaland')],
        },
      ],
    },
    {
      source: 'draftkings',
      events: [
        {
          id: '20',
          commence_time: '2026-11-21T15:00:00Z',
          home_team: 'Manchester City',
          away_team: 'Arsenal',
          bookmakers: [priced('draftkings', 'Haaland')],
        },
      ],
    },
    {
      source: 'betmgm',
      events: [
        {
          id: '30',
          commence_time: '2026-11-21T15:00:00Z',
          home_team: 'Home',
          away_team: 'Away',
          bookmakers: [],
        },
      ],
    },
  ]);
  assert.equal(merged.home_team, 'Man City');
  assert.equal(merged.id, 'fd=10,dk=20,mgm=,czr=');
  assert.deepEqual(
    merged.bookmakers.map((book) => book.key),
    ['fanduel', 'draftkings'],
  );
  const empty = mergePropEvent('fd=,dk=,mgm=,czr=', [{ source: 'fanduel', events: [] }]);
  assert.equal(empty.home_team, 'Home');
  assert.deepEqual(empty.bookmakers, []);
});

test('BetMGM baseball keeps MLB and drops the other league', () => {
  const game = (id: string, competition: string, home: string, away: string) => ({
    id,
    startDate: '2026-11-21T18:00:00Z',
    fixtureType: 'PairGame',
    stage: 'PreMatch',
    isOpenForBetting: true,
    competition: { name: { value: competition } },
    participants: [
      { name: { value: home }, properties: { type: 'HomeTeam' } },
      { name: { value: away }, properties: { type: 'AwayTeam' } },
    ],
    optionMarkets: [
      {
        name: { value: 'Moneyline' },
        parameters: [
          { key: 'MarketType', value: '2way' },
          { key: 'Period', value: 'FullTime' },
        ],
        options: [
          { name: { value: home }, price: { americanOdds: -150 }, status: 'Visible' },
          { name: { value: away }, price: { americanOdds: 130 }, status: 'Visible' },
        ],
      },
    ],
  });
  const events = normalizeBetMgm(
    [game('mlb', 'MLB', 'New York Yankees', 'Boston Red Sox'), game('winter', 'LIDOM', 'Tigres', 'Leones')],
    {
      from: '',
      to: '',
      resolve: (name) => name,
      soccer: false,
      mode: 'slate',
      sportKey: 'baseball_mlb',
    },
  );
  assert.deepEqual(
    events.map((event) => event.id),
    ['mlb'],
  );
});

test('BetMGM college grid without team types reads away then home', () => {
  const events = normalizeBetMgm(
    [
      {
        id: 'college',
        startDate: '2026-12-02T00:00:00Z',
        fixtureType: 'Standard',
        stage: 'PreMatch',
        isOpenForBetting: true,
        name: { value: 'Bemidji State at Augustana South Dakota' },
        competition: { id: 12500, name: { value: 'College Ice Hockey' } },
        participants: [{ name: { value: 'Bemidji State' } }, { name: { value: 'Augustana South Dakota' } }],
        optionMarkets: [
          {
            name: { value: 'Moneyline' },
            parameters: [
              { key: 'MarketType', value: '2way' },
              { key: 'Period', value: 'FullTime' },
            ],
            options: [
              { name: { value: 'Bemidji State' }, price: { americanOdds: 140 }, status: 'Visible' },
              {
                name: { value: 'Augustana South Dakota' },
                price: { americanOdds: -160 },
                status: 'Visible',
              },
            ],
          },
        ],
      },
    ],
    {
      from: '',
      to: '',
      resolve: (name: string) => name,
      soccer: false,
      mode: 'slate',
      sportKey: 'icehockey_ncaah',
    },
  );
  assert.equal(events[0]?.away_team, 'Bemidji State');
  assert.equal(events[0]?.home_team, 'Augustana South Dakota');
  assert.equal(events[0]?.bookmakers[0]?.markets[0]?.outcomes.length, 2);
});

test('an extra prop prefers 0.60 and can use a lower featured price', () => {
  const row = (player: string, impliedPrice: number) => ({
    implied: impliedPrice,
    market: 'player_steals',
    player,
  });
  assert.equal(pickLayeredExtra('Lakers', [[row('Star', 0.55)]])?.player, 'Star');
  assert.equal(pickLayeredExtra('Lakers', [[row('Star', 0.65)], [row('Other', 0.8)]])?.player, 'Star');
  assert.equal(pickLayeredExtra('Lakers', [[], [row('Backup', 0.55)]])?.player, 'Backup');
});

test('rare stat unders are not extra props', () => {
  const option = (market: string, side: 'Over' | 'Under', point: number) => ({
    market,
    side,
    posted: { point },
    ref: { name: 'Player', pos: 'G' },
  });
  assert.equal(nbaRealExtra(option('player_steals', 'Under', 1.5)), false);
  assert.equal(nbaRealExtra(option('player_blocks', 'Under', 1.5)), false);
  assert.equal(nbaRealExtra(option('player_steals', 'Over', 0.5)), true);
  assert.equal(mlbRealExtra(option('batter_stolen_bases', 'Under', 1.5)), false);
  assert.equal(mlbRealExtra(option('batter_stolen_bases', 'Over', 0.5)), true);
  assert.equal(mlbRealExtra(option('batter_total_bases', 'Under', 1.5)), true);
  assert.equal(nhlRealExtra(option('player_power_play_points', 'Under', 1.5)), false);
  assert.equal(nhlRealExtra(option('player_power_play_points', 'Over', 0.5)), true);
  assert.equal(nhlRealExtra(option('player_total_saves', 'Over', 18.5)), true);
  assert.equal(footballRealExtra(option('player_pass_tds', 'Under', 0.5)), false);
  assert.equal(footballRealExtra(option('player_pass_tds', 'Over', 1.5)), true);
  assert.equal(footballRealExtra(option('player_field_goals', 'Under', 1.5)), false);
  assert.equal(footballRealExtra(option('player_field_goals', 'Over', 1.5)), true);
});

test('the main line beats an alternate that is closer on one side', () => {
  const main = pickBalanced([
    [
      { label: 'Over', price: -110, point: 45.5 },
      { label: 'Under', price: -110, point: 45.5 },
    ],
    [
      { label: 'Over', price: 100, point: 47.5 },
      { label: 'Under', price: -125, point: 47.5 },
    ],
  ]);
  assert.equal(main[0]?.point, 45.5);
});

test('spread pairing keeps pickem and does not pair a team with itself', () => {
  const pickem = balancedSpreads([
    { name: 'Chiefs', price: -110, point: 0 },
    { name: 'Raiders', price: -110, point: 0 },
  ]);
  assert.deepEqual(
    pickem.map((side) => side.label),
    ['Chiefs', 'Raiders'],
  );
  const line = balancedSpreads([
    { name: 'Bills', price: -110, point: -3.5 },
    { name: 'Dolphins', price: -110, point: 3.5 },
  ]);
  assert.deepEqual(
    line.map((side) => side.point),
    [3.5, -3.5],
  );
  const doubled = balancedSpreads([
    { name: 'Bills', price: -110, point: -3.5 },
    { name: 'Bills', price: -105, point: -3.5 },
    { name: 'Dolphins', price: -110, point: 3.5 },
  ]);
  assert.equal(doubled.length, 2);
  assert.equal(new Set(doubled.map((side) => side.label)).size, 2);
  const alone = balancedSpreads([
    { name: 'Bills', price: -110, point: -3.5 },
    { name: 'Bills', price: -105, point: 3.5 },
  ]);
  assert.equal(alone.length, 0);
});

test('a unicode minus is an American price', () => {
  const rows = marketOutcomes(
    { runners: [{ selectionId: 1, runnerName: 'Chiefs', runnerStatus: 'ACTIVE' }] },
    {
      runnerDetails: [
        {
          selectionId: 1,
          runnerStatus: 'ACTIVE',
          winRunnerOdds: { americanDisplayOdds: { americanOdds: '\u2212110' } },
        },
      ],
    },
  );
  assert.equal(rows[0]?.price, -110);
  const props = propOutcomes({ key: 'player_anytime_td', kind: 'yes' }, [
    { runnerName: 'Player', odds: '\u2212110', runnerStatus: 'ACTIVE' },
  ]);
  assert.equal(props[0]?.price, -110);
});

test('a FanDuel error names the status and leaves the body out', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>blocked</html>', { status: 403 });
  try {
    await assert.rejects(
      fanduelFetch('https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h'),
      (error: Error) => {
        assert.match(error.message, /403/);
        assert.equal(error.message.includes('<html'), false);
        return true;
      },
    );
  } finally {
    globalThis.fetch = original;
  }
});

test('a Caesars data path stays on the Illinois host', () => {
  const url = caesarsDataUrl('/v4/events/abc-1');
  assert.match(url, /americanwagering\.com/);
  assert.match(url, /\/sb\/v4\/events\/abc-1$/);
  const encoded = caesarsDataUrl('/v4/events/x/tabs/Total%20Goals');
  assert.match(encoded, /americanwagering\.com/);
  assert.match(encoded, /Total%20Goals/);
  const queried = caesarsDataUrl('/v4/events/x?tab=1');
  assert.match(queried, /\/sb\/v4\/events\/x\?tab=1$/);
  assert.throws(() => caesarsDataUrl('https://evil.test/x'), /Caesars/);
  assert.throws(() => caesarsDataUrl('/v4/../admin'), /Caesars/);
  assert.throws(() => caesarsDataUrl('/../x'), /Caesars/);
  assert.throws(() => caesarsDataUrl('%2e%2e/x'), /Caesars/);
  assert.throws(() => caesarsDataUrl('//evil.example/x'), /Caesars/);
});

test('a placeholder event is Home at Away with no prices', () => {
  const row = placeholderEvent('e1', 'draftkings', '2026-12-01T18:00:00Z');
  assert.equal(row.home_team, 'Home');
  assert.equal(row.away_team, 'Away');
  assert.equal(row.id, 'e1');
  assert.equal(row.bookmakers[0]?.key, 'draftkings');
  assert.equal(row.bookmakers[0]?.markets.length, 0);
});

test('a doubleheader stays two games and each game keeps both books', () => {
  const game = (id: string, time: string, book: string) => ({
    id,
    commence_time: time,
    home_team: 'New York Yankees',
    away_team: 'Boston Red Sox',
    bookmakers: [
      {
        key: book,
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'Boston Red Sox', price: -150 },
              { name: 'New York Yankees', price: 130 },
            ],
          },
        ],
      },
    ],
  });
  const early = '2026-06-01T17:05:00Z';
  const near = '2026-06-01T18:00:00Z';
  const late = '2026-06-01T23:10:00Z';
  const merged = mergeBookEvents([
    {
      source: 'fanduel',
      events: [game('fd-early', early, 'fanduel'), game('fd-late', late, 'fanduel')],
    },
    {
      source: 'draftkings',
      events: [
        game('dk-early', early, 'draftkings'),
        game('dk-near', near, 'draftkings'),
        game('dk-late', late, 'draftkings'),
      ],
    },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(
    merged.every(
      (event) =>
        event.bookmakers
          .map((book) => book.key)
          .sort()
          .join() === 'draftkings,fanduel',
    ),
    true,
  );
  const ids = merged.map((event) => event.id).join(' ');
  assert.match(ids, /fd-early/);
  assert.match(ids, /dk-early/);
  assert.match(ids, /fd-late/);
  assert.match(ids, /dk-late/);
  assert.equal(ids.includes('dk-near'), false);
});

test('a book error note hides a key', async () => {
  const previous = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = 'typesafe-secret-value';
  try {
    const result = await booksFetch(
      'https://api.the-odds-api.com/v4/sports/typesafe-secret-value/odds?regions=us&markets=h2h',
    );
    const text = result.omitted.join(' ');
    assert.equal(text.includes('typesafe-secret-value'), false);
    assert.match(text, /TYPESAFE_API_KEY/);
    assert.equal(result.failed.length, 4);
  } finally {
    if (previous == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previous;
  }
});

test('one listing on a different kickoff stays one game', () => {
  const game = (id: string, time: string, book: string) => ({
    id,
    commence_time: time,
    home_team: 'New York Yankees',
    away_team: 'Boston Red Sox',
    bookmakers: [
      {
        key: book,
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: 'Boston Red Sox', price: -150 },
              { name: 'New York Yankees', price: 130 },
            ],
          },
        ],
      },
    ],
  });
  const merged = mergeBookEvents([
    { source: 'fanduel', events: [game('fd', '2026-06-01T17:05:00Z', 'fanduel')] },
    { source: 'draftkings', events: [game('dk', '2026-06-01T20:30:00Z', 'draftkings')] },
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0]?.bookmakers.map((book) => book.key).sort(), ['draftkings', 'fanduel']);
});

test('college book names resolve, and a pro city still wins a direct hit', () => {
  const college = buildTeamIndex(
    [
      {
        displayName: 'Duke Blue Devils',
        shortDisplayName: 'Duke',
        location: 'Duke',
        abbreviation: 'DUKE',
        name: 'Blue Devils',
      },
      {
        displayName: 'Iowa Hawkeyes',
        shortDisplayName: 'Iowa',
        location: 'Iowa',
        abbreviation: 'IOWA',
        name: 'Hawkeyes',
      },
      {
        displayName: 'UAlbany Great Danes',
        shortDisplayName: 'UAlbany',
        location: 'UAlbany',
        abbreviation: 'ALB',
        name: 'Great Danes',
      },
      {
        displayName: "St. John's Red Storm",
        shortDisplayName: "St John's",
        location: "St. John's",
        abbreviation: 'SJU',
        name: 'Red Storm',
      },
      {
        displayName: 'Seattle U Redhawks',
        shortDisplayName: 'Seattle U',
        location: 'Seattle U',
        abbreviation: 'SEA',
        name: 'Redhawks',
      },
      {
        displayName: 'Augustana (SD) Vikings',
        shortDisplayName: 'Augustana (SD)',
        location: 'Augustana (SD)',
        abbreviation: 'AUG',
        name: 'Vikings',
      },
      {
        displayName: 'Alcorn State Braves',
        shortDisplayName: 'Alcorn St',
        location: 'Alcorn State',
        abbreviation: 'ALCN',
        name: 'Braves',
      },
    ],
    'football',
  );
  const posted = (name: string, aliases?: Record<string, string>) =>
    resolvePostedName(name, college, 'football', aliases);
  assert.equal(posted('Duke'), 'Duke Blue Devils');
  assert.equal(posted('Iowa (W)'), 'Iowa Hawkeyes');
  assert.equal(posted('Iowa [W]'), 'Iowa Hawkeyes');
  assert.equal(posted('Albany'), 'UAlbany Great Danes');
  assert.equal(posted('St. Johns'), "St. John's Red Storm");
  assert.equal(posted('Seattle'), 'Seattle U Redhawks');
  assert.equal(posted('Alcorn'), 'Alcorn State Braves');
  assert.equal(posted('Augustana', { augustana: 'augustana (sd) vikings' }), 'Augustana (SD) Vikings');
  const both = buildTeamIndex(
    [
      {
        displayName: 'Seattle Mariners',
        shortDisplayName: 'Seattle',
        location: 'Seattle',
        abbreviation: 'SEA',
        name: 'Mariners',
      },
      {
        displayName: 'Seattle U Redhawks',
        shortDisplayName: 'Seattle U',
        location: 'Seattle U',
        abbreviation: 'SEAU',
        name: 'Redhawks',
      },
    ],
    'football',
  );
  assert.equal(resolvePostedName('Seattle', both, 'football'), 'Seattle Mariners');
});

test('americanPrice drops prices below the American floor (R08)', async () => {
  const { americanPrice } = await import('../../odds/http.js');
  assert.equal(americanPrice(0), null);
  assert.equal(americanPrice(50), null);
  assert.equal(americanPrice(-30), null);
  assert.equal(americanPrice('EVEN'), null);
  assert.equal(americanPrice(-110), -110);
  assert.equal(americanPrice(100), 100);
  assert.equal(americanPrice('+105'), 105);
  assert.equal(americanPrice('\u2212150'), -150);
});
