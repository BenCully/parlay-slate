import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  readStartArgs,
  requireRunKeys,
  resetDecisionBreaker,
  rerank,
  selectDecisionModel,
  verify,
} from '../decisions/judge.js';
import { configureRun, resetRun, type RunNote } from '../core/progress.js';
import { resolveDataPaths } from '../core/paths.js';
import { executeSlate } from '../core/run.js';
import { JobSupervisor, type JobRecord } from '../server/jobs.js';
import { ProgressSchema } from '../shared/contracts.js';
import { Value } from '@sinclair/typebox/value';
import { espnCacheFresh, ESPN_DAY_HOURS, ESPN_INJURY_HOURS, readEspnCache, writeEspnCache } from '../espn/cache.js';
import {
  aliasTarget,
  clubKey,
  createEvidence,
  matchKey,
  nameKey,
  NFL_EVIDENCE,
  type GameBrief,
} from '../espn/evidence.js';
import { bookLabel, postedMarket } from '../odds/books.js';
import { createPlayers } from '../espn/players.js';
import { resetEvidenceCaches } from '../espn/runtime.js';
import {
  listSavedOdds,
  buildCoverage,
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
  type BookRead,
} from '../odds/cache.js';
import { attachSpreads, betMgmCacheSize, betMgmSessionOpen, holdBetMgmSport, normalizeBetMgm } from '../odds/betmgm.js';
import { caesarsDataUrl, caesarsFetch, hardEmptyCaesars, normalizeCaesars } from '../odds/caesars.js';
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
} from '../odds/direct.js';
import { draftKingsCacheSize, draftkingsFetch, hardEmptyDraftKings, normalizeDraftKings } from '../odds/draftkings.js';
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
} from '../odds/fanduel.js';
import { balancedSpreads } from '../odds/lines.js';
import { appendQuota, easternClock, quotaEntry, quotaLogFile } from '../odds/quota.js';
import { acquireRunLock, releaseOwnedLock } from '../scripts/lock.js';
import { scrubError, scrubText } from '../scripts/scrub.js';
import { mapPool } from '../slate/pool.js';
import { archiveStamp, saveDecisionSnapshot } from '../scripts/snapshot.js';
import { readSavedSlateFile } from '../scripts/view.js';
import { loadPropBoard, pickLayeredExtra, type PropProfile } from '../props/board.js';
import { realExtra as mlbRealExtra } from '../sports/baseball/index.js';
import { basketball, realExtra as nbaRealExtra } from '../sports/basketball/index.js';
import { realExtra as footballRealExtra } from '../sports/football/props.js';
import { nflLeague } from '../sports/football/nfl.js';
import { ncaaLeague } from '../sports/football/ncaa.js';
import { soccer } from '../sports/soccer/index.js';
import { describeDriver, driverLine, driverLines, matchDriver, standingsSeason } from '../sports/formula1/brief.js';
import { hockey, realExtra as nhlRealExtra } from '../sports/hockey/index.js';
import {
  absenceText,
  applyFotmob,
  createFotmob,
  matchClub,
  openAbsences,
  parseLeague,
  pickFixture,
  type FotmobLeague,
} from '../sports/soccer/fotmob.js';
import { headerText, type ScreenPage } from '../ui/table.js';

process.env.QUOTA_LOG ??= '0';
import {
  droppedCall,
  implied,
  moneylineSlip,
  spreadSlip,
  toDecimal,
  totalSlip,
  type Judgment,
} from '../slate/board.js';
import { decisionRecord } from '../slate/records.js';
import { DECISION_PROMPT_VERSION } from '../decisions/judge.js';
import { loadSavedSlate, slateDto } from '../shared/legacy.js';
import { compareSlates } from '../shared/compare-rows.js';
import type { RowDto, SlateDto } from '../shared/contracts.js';
import type { SavedBoard, SavedDecision } from '../shared/saved-slate.js';
import { comparisonPages } from '../ui/compare.js';
import { easternDay, easternRange, kickoffCell, oddsStamp, scoreboardEvents, upcomingWindow } from '../slate/window.js';
import {
  oddsDayOf,
  renderBoard,
  savedOddsLabel,
  slateHeaders,
  slatePages,
  statusLines,
  type SavedSlate,
} from '../ui/screen.js';

function withEnv(values: Record<string, string | undefined>, run: () => void) {
  const previous = new Map<string, string | undefined>();
  for (const key of Object.keys(values)) previous.set(key, process.env[key]);
  try {
    for (const [key, value] of Object.entries(values)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('implied price and decimal payout', () => {
  assert.equal(implied(-150), 0.6);
  assert.equal(implied(150), 0.4);
  assert.ok(Math.abs((implied(-110) ?? 0) - 110 / 210) < 1e-12);
  assert.equal(toDecimal(-150), 1 + 100 / 150);
  assert.equal(toDecimal(150), 2.5);
});

test('eastern day keeps Sunday night and drops Monday night', () => {
  assert.deepEqual(easternRange('2026-11-15'), {
    from: '2026-11-15T05:00:00Z',
    to: '2026-11-16T05:00:00Z',
  });
  assert.deepEqual(easternRange('2026-07-15'), {
    from: '2026-07-15T04:00:00Z',
    to: '2026-07-16T04:00:00Z',
  });
  assert.equal(oddsStamp('2026-11-15T05:00:00.123Z'), '2026-11-15T05:00:00Z');
  assert.equal(oddsStamp('2026-11-15T05:00:00.000Z'), '2026-11-15T05:00:00Z');
  assert.throws(() => easternRange('11/15/2026'), /YYYY-MM-DD/);
});

test('name keys and team aliases', () => {
  assert.equal(nameKey('José Ramírez Jr.'), 'joseramirez');
  assert.equal(nameKey('Patrick Mahomes II'), 'patrickmahomes');
  assert.equal(aliasTarget('Los Angeles Clippers'), 'la clippers');
  assert.equal(aliasTarget('Köln'), 'cologne');
  assert.equal(aliasTarget('Inter Milan'), 'internazionale');
  assert.equal(aliasTarget('Las Vegas Athletics'), 'athletics');
  assert.equal(aliasTarget('Kansas City Chiefs'), undefined);
  assert.equal(aliasTarget('St. Johns'), 'st john s red storm');
  assert.equal(aliasTarget('Miami Ohio'), 'miami oh redhawks');
  assert.equal(aliasTarget('Alcorn'), 'alcorn state braves');
  assert.equal(matchKey('Iowa (W)'), 'iowa');
  assert.equal(matchKey('Maryland [W]'), 'maryland');
});

function sampleLeague(): FotmobLeague {
  const league = parseLeague({
    table: [
      {
        data: {
          table: {
            all: [
              {
                name: 'Paris Saint-Germain',
                shortName: 'PSG',
                id: 9847,
                played: 10,
                wins: 7,
                draws: 2,
                losses: 1,
                goalConDiff: 12,
                pts: 23,
                idx: 1,
              },
              {
                name: 'Paris FC',
                shortName: 'Paris FC',
                id: 6379,
                played: 10,
                wins: 6,
                draws: 2,
                losses: 2,
                goalConDiff: 4,
                pts: 20,
                idx: 3,
              },
              {
                name: 'Lens',
                shortName: 'Lens',
                id: 8588,
                played: 10,
                wins: 3,
                draws: 4,
                losses: 3,
                goalConDiff: -1,
                pts: 13,
                idx: 11,
              },
              {
                name: 'Nice',
                shortName: 'Nice',
                id: 9831,
                played: 10,
                wins: 5,
                draws: 2,
                losses: 3,
                goalConDiff: 2,
                pts: 17,
                idx: 6,
              },
            ],
            home: [
              { id: 9847, wins: 3, draws: 0, losses: 1, idx: 7 },
              { id: 9831, wins: 3, draws: 1, losses: 1, idx: 4 },
            ],
            away: [{ id: 9847, wins: 4, draws: 2, losses: 0, idx: 1 }],
            xg: [{ id: 9847, xg: 26, xgConceded: 12 }],
          },
        },
      },
    ],
    fixtures: {
      allMatches: [
        {
          id: '2',
          home: { id: '9831', name: 'Nice' },
          away: { id: '9847', name: 'Paris Saint-Germain' },
          status: { utcTime: '2026-11-21T16:15:00.000Z' },
        },
        {
          id: '3',
          home: { id: '9847', name: 'Paris Saint-Germain' },
          away: { id: '9831', name: 'Nice' },
          status: { utcTime: '2027-02-01T20:00:00.000Z' },
        },
      ],
    },
  });
  if (!league) throw new Error('sample league');
  return league;
}

test('fotmob keeps the overall table when a league is split', () => {
  const row = (id: number, name: string, place: number) => ({
    name,
    shortName: name,
    id,
    played: 34,
    wins: 20,
    draws: 8,
    losses: 6,
    goalConDiff: 18,
    idx: place,
  });
  const league = parseLeague({
    table: [
      {
        data: {
          tables: [
            {
              leagueName: 'Eastern',
              table: { all: [row(1, 'Nashville SC', 1), row(9, 'Eastern Only', 2)] },
            },
            {
              leagueName: 'Supporters Shield',
              table: {
                all: [row(1, 'Nashville SC', 1), row(2, 'Vancouver Whitecaps', 2), row(3, 'Inter Miami CF', 3)],
              },
            },
          ],
        },
      },
    ],
    fixtures: { allMatches: [] },
  });
  assert.equal(league?.teams.length, 3);
  assert.equal(
    league?.teams.find((team) => team.id === '9'),
    undefined,
  );
  assert.equal(matchClub(league?.teams ?? [], 'Vancouver Whitecaps')?.place, 2);
});

test('fotmob table matches clubs and keeps the nearer fixture', () => {
  assert.equal(clubKey('AS Monaco'), 'monaco');
  assert.equal(clubKey('FC Köln'), 'cologne');
  assert.equal(clubKey('Bayern München'), 'bayern munich');
  const league = sampleLeague();
  assert.equal(matchClub(league.teams, 'Paris FC')?.id, '6379');
  assert.equal(matchClub(league.teams, 'Paris Saint Germain')?.id, '9847');
  assert.equal(matchClub(league.teams, 'RC Lens')?.id, '8588');
  assert.equal(pickFixture(league, 'Paris Saint Germain', 'Nice', '2026-11-21T16:15:00Z')?.id, '2');
  const brief: GameBrief = {
    text: 'Paris Saint Germain to win. Paris Saint-Germain injury report: nobody listed Out, Doubtful, Questionable, or on injured reserve. Nice are fine.',
    pick: {
      name: 'Paris Saint-Germain',
      short: 'PSG',
      record: '7-1-2',
      rest: '6 days rest',
      injury: 'no significant injuries listed',
      margin: 1,
      scored: 2,
      allowed: 1,
    },
    opponent: {
      name: 'Nice',
      short: 'Nice',
      record: '5-3-2',
      rest: '6 days rest',
      injury: 'no significant injuries listed',
      margin: 0,
      scored: 1,
      allowed: 1,
    },
  };
  const next = applyFotmob(
    brief,
    {
      team: 'Paris Saint Germain',
      opponent: 'Nice',
      home: false,
      commence: '2026-11-21T16:15:00Z',
    },
    league,
    {
      homeId: '9831',
      awayId: '9847',
      home: [],
      away: [
        {
          name: 'Michel Diaz',
          kind: 'suspended',
          back: 'Mid November 2026',
          until: Date.parse('2026-11-21T18:00:00Z'),
        },
        {
          name: 'Back Already',
          kind: 'injured',
          back: 'Early November 2026',
          until: Date.parse('2026-11-20T12:00:00Z'),
        },
      ],
    },
  );
  assert.match(
    next.pick.table ?? '',
    /1st of 4, 7-2-1 W-D-L, \+12 GD, 2\.6 xG and 1\.2 xGA per game, 1st away \(4-2-0 W-D-L\)/,
  );
  assert.match(next.opponent.table ?? '', /4th at home \(3-1-1 W-D-L\)/);
  assert.equal(next.pick.injury, 'Michel Diaz suspended, back Mid November 2026');
  assert.match(next.text, /FotMob table:/);
  assert.match(next.text, /Paris Saint-Germain unavailable: Michel Diaz suspended/);
  assert.equal(next.text.includes('nobody listed'), false);
  const closed = openAbsences(
    [
      {
        name: 'Back Already',
        kind: 'injured',
        back: '',
        until: Date.parse('2026-11-20T12:00:00Z'),
      },
    ],
    Date.parse('2026-11-21T16:15:00Z'),
  );
  assert.equal(absenceText(closed), '');
  assert.equal(closed.length, 0);
});

test('fotmob parseLeague drops malformed array shapes instead of throwing (E12)', () => {
  const row = {
    name: 'Paris Saint-Germain',
    shortName: 'PSG',
    id: 9847,
    played: 10,
    wins: 7,
    draws: 2,
    losses: 1,
    goalConDiff: 12,
    idx: 1,
  };
  const validTable = { all: [row], home: [], away: [], xg: [] };
  assert.equal(parseLeague(null), null);
  assert.equal(parseLeague('nope'), null);
  assert.equal(parseLeague({ table: {} }), null);
  assert.equal(parseLeague({ table: [{ data: { table: { ...validTable, all: {} } } }] }), null);
  assert.equal(parseLeague({ table: [{ data: { table: { ...validTable, xg: {} } } }] }), null);
  assert.equal(parseLeague({ table: [{ data: { table: { ...validTable, home: {} } } }] }), null);
  assert.equal(parseLeague({ table: [{ data: { table: validTable } }], fixtures: { allMatches: {} } }), null);
  // A missing fixtures field keeps the older degradation (E12): the table
  // still parses and only the fixture read is empty.
  const noFixtures = parseLeague({ table: [{ data: { table: validTable } }] });
  assert.equal(noFixtures?.teams.length, 1);
  assert.deepEqual(noFixtures?.fixtures, []);
});

test('fotmob enrich falls back to the ESPN brief on a malformed league shape (E12)', async () => {
  const original = globalThis.fetch;
  const originalError = console.error;
  const errors: string[] = [];
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  };
  const espnBrief = (): GameBrief => ({
    text: 'Paris Saint Germain to win. Paris Saint-Germain injury report: nobody listed Out, Doubtful, Questionable, or on injured reserve. Nice are fine.',
    pick: {
      name: 'Paris Saint-Germain',
      short: 'PSG',
      record: '7-1-2',
      rest: '6 days rest',
      injury: 'no significant injuries listed',
      margin: 1,
      scored: 2,
      allowed: 1,
    },
    opponent: {
      name: 'Nice',
      short: 'Nice',
      record: '5-3-2',
      rest: '6 days rest',
      injury: 'no significant injuries listed',
      margin: 0,
      scored: 1,
      allowed: 1,
    },
  });
  const leg = {
    team: 'Paris Saint Germain',
    opponent: 'Nice',
    home: false,
    commence: '2026-11-21T16:15:00Z',
  };
  const fixtures = [
    {
      id: '2',
      home: { id: '9831', name: 'Nice' },
      away: { id: '9847', name: 'Paris Saint-Germain' },
      status: { utcTime: '2026-11-21T16:15:00.000Z' },
    },
  ];
  const row = (id: number, name: string, idx: number) => ({
    name,
    shortName: name,
    id,
    played: 10,
    wins: 7,
    draws: 2,
    losses: 1,
    goalConDiff: 12,
    idx,
  });
  const rows = [row(9847, 'Paris Saint-Germain', 1), row(9831, 'Nice', 4)];
  // Standings rows, the xG split, the fixtures, and the standings block
  // itself each arrive in the wrong shape in one case below (E12).
  const malformed: unknown[] = [
    {
      table: [{ data: { table: { all: { id: 9847 }, home: [], away: [], xg: [] } } }],
      fixtures: { allMatches: fixtures },
    },
    {
      table: [{ data: { table: { all: rows, home: [], away: [], xg: { id: 9847, xg: 26 } } } }],
      fixtures: { allMatches: fixtures },
    },
    {
      table: [{ data: { table: { all: rows, home: [], away: [], xg: [] } } }],
      fixtures: { allMatches: { id: '2' } },
    },
    { table: { data: { table: { all: rows } } }, fixtures: { allMatches: fixtures } },
  ];
  let payload: unknown;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/api/data/leagues')) return Response.json(payload);
    if (url.includes('/api/data/matchDetails')) return Response.json({});
    throw new Error(`unexpected ${url}`);
  };
  try {
    for (const body of malformed) {
      payload = body;
      const brief = espnBrief();
      const next = await createFotmob(47).enrich(leg, async () => brief);
      assert.deepEqual(next, brief);
      assert.equal(next.text.includes('FotMob table:'), false);
    }
    // No fixtures field at all keeps the older degradation (E12): the table
    // line applies, no absence is read, and nothing throws.
    payload = { table: [{ data: { table: { all: rows, home: [], away: [], xg: [] } } }] };
    const withTable = await createFotmob(47).enrich(leg, async () => espnBrief());
    assert.match(withTable.text, /FotMob table:/);
    assert.equal(withTable.pick.injury, 'no significant injuries listed');
  } finally {
    globalThis.fetch = original;
    console.error = originalError;
  }
  assert.match(errors.join('\n'), /FotMob league 47 had no table/);
});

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

test('slip text follows the verdict', () => {
  const supported: Judgment = {
    kind: 'checked',
    verdict: 'supported',
    confidence: 0.91,
    status: 'ready',
  };
  const unsupported: Judgment = {
    kind: 'checked',
    verdict: 'unsupported',
    confidence: 0.91,
    status: 'ready',
  };
  const team = { team: 'Kansas City Chiefs', price: -150 };
  assert.equal(moneylineSlip(team, supported), 'Take Chiefs -150');
  assert.equal(moneylineSlip({ ...team, price: 130 }, supported), 'Take Chiefs +130');
  assert.equal(
    moneylineSlip({ team: 'Max Verstappen', price: -195, phrase: 'to finish top 2' }, supported),
    'Take Verstappen to finish top 2 -195',
  );
  const review: Judgment = {
    kind: 'checked',
    verdict: 'supported',
    confidence: 0.55,
    status: 'review',
  };
  assert.equal(moneylineSlip(team, review), 'Lean Chiefs -150');
  assert.equal(moneylineSlip(team, unsupported), 'Pass');
  assert.equal(moneylineSlip(team, { kind: 'dropped', relevance: 0.71, reason: 'cap' }), 'Pass');
  assert.equal(moneylineSlip(team, { kind: 'missed', stage: 'verify' }), 'Pass');

  const spread = { team: 'Kansas City Chiefs', opponent: 'Buffalo Bills', spread: { point: -3.5 } };
  const line = { verdict: 'supported' as const, confidence: 0.9, status: 'ready' as const };
  assert.equal(spreadSlip(spread, line), 'Take Chiefs -3.5');
  assert.equal(spreadSlip(spread, { ...line, verdict: 'contradicted' }), 'Take Bills +3.5');
  assert.equal(spreadSlip(spread, { ...line, status: 'review' }), 'Lean Chiefs -3.5');
  assert.equal(spreadSlip(spread, { ...line, verdict: 'contradicted', status: 'review' }), 'Lean Bills +3.5');
  assert.equal(spreadSlip(spread, { ...line, verdict: 'unsupported' }), 'Pass');
  assert.equal(totalSlip('Over', 45.5, line), 'Take the over 45.5');
  assert.equal(totalSlip('Over', 45.5, { ...line, status: 'review' }), 'Lean the over 45.5');
  assert.equal(totalSlip('Under', 45.5, { ...line, verdict: 'unsupported' }), 'Pass');
});

test('a top-8 cut is not described as a failed 0.60 gate', () => {
  assert.match(droppedCall(0.71, 'cap'), /at 0\.71/);
  assert.match(droppedCall(0.71, 'cap'), /clears 0\.60/);
  assert.match(droppedCall(0.71, 'cap'), /top 8/);
  assert.match(droppedCall(0.42, 'gate'), /at 0\.42, under 0\.60/);
  assert.match(droppedCall(0.599, 'gate'), /at 0\.599, under 0\.60/);
  assert.match(droppedCall(null, 'gate'), /under 0\.60/);
  assert.doesNotMatch(droppedCall(null, 'gate'), /clears 0\.60/);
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

test('a failed ESPN read degrades the brief instead of throwing', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/schedule')) return new Response('no', { status: 500 });
    if (url.includes('/injuries')) return new Response('no', { status: 500 });
    if (url.includes('/teams')) {
      const body = {
        sports: [
          {
            leagues: [
              {
                teams: [
                  {
                    team: {
                      displayName: 'Kansas City Chiefs',
                      abbreviation: 'KC',
                      id: '1',
                      shortDisplayName: 'Chiefs',
                    },
                  },
                ],
              },
            ],
          },
        ],
      };
      return new Response(JSON.stringify(body));
    }
    throw new Error(`unexpected ${url}`);
  };
  try {
    const evidence = createEvidence('https://example.test/degrade', NFL_EVIDENCE);
    const brief = await evidence.getBrief({
      team: 'Kansas City Chiefs',
      opponent: 'Buffalo Bills',
      home: true,
      commence: '2026-11-15T18:00:00Z',
    });
    assert.match(brief.text, /No recent games/);
    // The kickoff is in the past, so the brief cannot claim injury evidence
    // for that day, and a failed current report is named, not read clean (R03).
    assert.match(brief.text, /Historical injury evidence was not captured/);
    assert.match(brief.text, /the current report is unavailable \(ESPN \/injuries returned 500\)/);
    assert.equal(brief.text.includes('No significant injuries listed'), false);
    assert.equal(brief.pick.margin, null);
    assert.equal(brief.pick.injury, 'historical injury report unavailable');
    assert.equal(brief.pick.record, 'record unavailable');
    // Buffalo is not in the stub team list, so its report cannot even be matched.
    assert.equal(brief.opponent.injury, 'injury report unavailable (no ESPN team match)');
    assert.match(brief.text, /could not be matched to Buffalo Bills, so injury status is unknown/);
    // A player lookup without a kickoff still reports the live failure (R02).
    const reading = await evidence.injuryFor('Kansas City Chiefs', 'Patrick Mahomes');
    assert.equal(reading.state, 'unavailable');
    assert.match(reading.reason ?? '', /returned 500/);
    // With a historical kickoff the lookup refuses to read the current report (R03).
    const historicalReading = await evidence.injuryFor(
      'Kansas City Chiefs',
      'Patrick Mahomes',
      Date.parse('2026-11-15T18:00:00Z'),
    );
    assert.equal(historicalReading.state, 'unavailable');
    assert.match(historicalReading.reason ?? '', /historical report was not captured/);
  } finally {
    globalThis.fetch = original;
  }
});

test('an unmatched team and a real report keep their injury states apart (R02)', async () => {
  const original = globalThis.fetch;
  const playerRow = (name: string, status: string) => ({
    athlete: { displayName: name, position: { abbreviation: 'QB' } },
    status,
    details: { type: 'Ankle' },
  });
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/schedule')) {
      return new Response(JSON.stringify({ events: [] }));
    }
    if (url.includes('/injuries')) {
      return new Response(
        JSON.stringify({
          injuries: [
            {
              displayName: 'Kansas City Chiefs',
              injuries: [playerRow('Patrick Mahomes', 'Questionable')],
            },
          ],
        }),
      );
    }
    if (url.includes('/teams')) {
      const body = {
        sports: [
          {
            leagues: [
              {
                teams: [
                  {
                    team: {
                      displayName: 'Kansas City Chiefs',
                      abbreviation: 'KC',
                      id: '1',
                      shortDisplayName: 'Chiefs',
                    },
                  },
                ],
              },
            ],
          },
        ],
      };
      return new Response(JSON.stringify(body));
    }
    throw new Error(`unexpected ${url}`);
  };
  try {
    const evidence = createEvidence('https://example.test/states', NFL_EVIDENCE);
    // A team with no ESPN match cannot borrow a clean report.
    const unmatched = await evidence.injuryFor('Nowhere United', 'Patrick Mahomes');
    assert.equal(unmatched.state, 'unmatched');
    const matched = await evidence.injuryFor('Kansas City Chiefs', 'Patrick Mahomes');
    assert.equal(matched.state, 'ok');
    assert.equal(matched.text, 'Questionable (Ankle)');
    // A successful report that does not list the player is the only clean state.
    const notListed = await evidence.injuryFor('Kansas City Chiefs', 'Other Player');
    assert.equal(notListed.state, 'notListed');
    const brief = await evidence.getBrief({
      team: 'Kansas City Chiefs',
      opponent: 'Nowhere United',
      home: true,
      commence: '2026-11-15T18:00:00Z',
    });
    assert.match(brief.text, /Patrick Mahomes \(QB\) Questionable, Ankle/);
    assert.match(brief.text, /could not be matched to Nowhere United, so injury status is unknown/);
    assert.equal(brief.opponent.injury, 'injury report unavailable (no ESPN team match)');
  } finally {
    globalThis.fetch = original;
  }
});

test('a non-array ESPN injuries report reads as unavailable, not clean (E12)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-e12-`);
  const previousCache = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  const teamsBody = {
    sports: [
      {
        leagues: [
          {
            teams: [
              {
                team: {
                  displayName: 'Kansas City Chiefs',
                  abbreviation: 'KC',
                  id: '1',
                  shortDisplayName: 'Chiefs',
                },
              },
              {
                team: {
                  displayName: 'Buffalo Bills',
                  abbreviation: 'BUF',
                  id: '2',
                  shortDisplayName: 'Bills',
                },
              },
            ],
          },
        ],
      },
    ],
  };
  let injuriesBody: unknown;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/schedule')) return new Response(JSON.stringify({ events: [] }));
    if (url.includes('/injuries')) return new Response(JSON.stringify(injuriesBody));
    if (url.includes('/teams')) return new Response(JSON.stringify(teamsBody));
    throw new Error(`unexpected ${url}`);
  };
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const leg = {
    team: 'Kansas City Chiefs',
    opponent: 'Buffalo Bills',
    home: true,
    commence: kickoff,
  };
  try {
    const variants: Array<[string, unknown]> = [
      ['object', { injuries: {} }],
      ['string', { injuries: 'nope' }],
      ['null', { injuries: null }],
      ['missing', { items: [] }],
    ];
    for (const [label, body] of variants) {
      injuriesBody = body;
      const evidence = createEvidence(`https://example.test/e12-${label}`, NFL_EVIDENCE);
      const reading = await evidence.injuryFor('Kansas City Chiefs', 'Patrick Mahomes');
      assert.equal(reading.state, 'unavailable', label);
      assert.match(
        reading.reason ?? '',
        /ESPN \/injuries returned a malformed report: injuries is not an array/,
        label,
      );
      const brief = await evidence.getBrief(leg);
      assert.match(
        brief.pick.injury,
        /injury report unavailable \(ESPN \/injuries returned a malformed report: injuries is not an array\)/,
        label,
      );
      assert.match(
        brief.text,
        /The injury report is unavailable \(ESPN \/injuries returned a malformed report: injuries is not an array\)\./,
        label,
      );
      assert.equal(brief.text.includes('no significant injuries listed'), false, label);
      assert.equal(brief.text.includes('nobody listed'), false, label);
      assert.equal(brief.pick.injury.includes('no significant injuries listed'), false, label);
    }
    // A team list in the wrong shape is unavailable for the whole report (E12).
    injuriesBody = {
      injuries: [{ displayName: 'Kansas City Chiefs', injuries: { Patrick: 'Mahomes' } }],
    };
    const badList = createEvidence('https://example.test/e12-badlist', NFL_EVIDENCE);
    const badReading = await badList.injuryFor('Kansas City Chiefs', 'Patrick Mahomes');
    assert.equal(badReading.state, 'unavailable');
    assert.match(badReading.reason ?? '', /a team injuries list is not an array/);
    // An empty list is a real report: it still reads clean.
    injuriesBody = { injuries: [] };
    const clean = createEvidence('https://example.test/e12-clean', NFL_EVIDENCE);
    const cleanBrief = await clean.getBrief(leg);
    assert.equal(cleanBrief.pick.injury, 'no significant injuries listed');
    assert.equal((await clean.injuryFor('Kansas City Chiefs', 'Patrick Mahomes')).state, 'notListed');
  } finally {
    globalThis.fetch = original;
    if (previousCache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('the game evidence states the fixture, never the proposed outcome (R01)', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/injuries')) return new Response(JSON.stringify({ items: [] }));
    if (url.includes('/teams')) {
      const body = {
        sports: [
          {
            leagues: [
              {
                teams: [
                  {
                    team: {
                      displayName: 'Kansas City Chiefs',
                      abbreviation: 'KC',
                      id: '1',
                      shortDisplayName: 'Chiefs',
                    },
                  },
                  {
                    team: {
                      displayName: 'Buffalo Bills',
                      abbreviation: 'BUF',
                      id: '2',
                      shortDisplayName: 'Bills',
                    },
                  },
                ],
              },
            ],
          },
        ],
      };
      return new Response(JSON.stringify(body));
    }
    if (url.includes('/schedule')) return new Response(JSON.stringify({ items: [] }));
    throw new Error(`unexpected ${url}`);
  };
  try {
    const evidence = createEvidence('https://example.test/factual', NFL_EVIDENCE);
    const brief = await evidence.getBrief({
      team: 'Kansas City Chiefs',
      opponent: 'Buffalo Bills',
      home: true,
      commence: '2026-11-15T18:00:00Z',
    });
    assert.match(brief.text, /Kansas City Chiefs hosting Buffalo Bills\. Kickoff/);
    assert.doesNotMatch(brief.text, /to win|to cover|will win/);
  } finally {
    globalThis.fetch = original;
  }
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

async function progressRun(body: unknown) {
  const root = await mkdtemp(`${tmpdir()}/parlay-progress-`);
  const oddsDir = `${root}/odds-cache`;
  await mkdir(oddsDir, { recursive: true });
  const day = '2026-11-15';
  const { from, to } = easternRange(day);
  const url = `https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  const key = oddsRequestKey(url);
  await writeFile(
    `${oddsDir}/${oddsCacheName(key.hash, 'books')}`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      body,
      request: key.request,
      source: 'books',
    })}\n`,
  );
  const keys = ['TYPESAFE_API_KEY', 'ODDS_CACHE_DIR', 'ODDS_CACHE', 'ODDS_CACHE_HOURS', 'PARLAY_REVIEW_DB'] as const;
  const previous = new Map(keys.map((name) => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  process.env.TYPESAFE_API_KEY = 'test-key';
  process.env.ODDS_CACHE_DIR = oddsDir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_CACHE_HOURS = '168';
  process.env.PARLAY_REVIEW_DB = '0';
  setOddsReplay(null);
  globalThis.fetch = async () => {
    throw new Error('network must not run');
  };
  const notes: RunNote[] = [];
  try {
    const outcome = await executeSlate(
      {
        mode: 'day',
        day,
        model: 'jev',
        source: 'books',
        scope: { type: 'leagues', leagues: [{ sport: 'Baseball', league: 'MLB' }] },
        includeProps: false,
        fresh: false,
        risk: 50,
      },
      {
        paths: resolveDataPaths(root),
        runId: 'run_0123456789abcdef0123456789abcdef',
        signal: new AbortController().signal,
        onProgress: (note) => notes.push(note),
      },
    );
    return { outcome, notes };
  } finally {
    globalThis.fetch = originalFetch;
    selectDecisionModel('jev');
    setOddsReplay(null);
    for (const name of keys) {
      const value = previous.get(name);
      if (value == null) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
}

test('a saved league emits a league-saved note and its checkpoint carries the sport', async () => {
  const { outcome, notes } = await progressRun([]);
  assert.equal(outcome.status, 'succeeded');
  const saved = notes.filter((note) => note.stage === 'league-saved');
  assert.equal(saved.length, 1);
  assert.deepEqual(
    { level: saved[0]?.level, sport: saved[0]?.sport, league: saved[0]?.league },
    { level: 'info', sport: 'Baseball', league: 'MLB' },
  );
  const checkpoints = notes.filter((note) => note.stage === 'checkpoint');
  assert.ok(checkpoints.length >= 2);
  assert.equal(checkpoints[0]?.sport, 'Baseball');
  // The final save after the loop is global and stays untagged.
  assert.equal(checkpoints.at(-1)?.sport, undefined);
});

test('a failed league emits an error problem note with sport and league tags', async () => {
  const { outcome, notes } = await progressRun({ unexpected: true });
  assert.equal(outcome.status, 'failed');
  assert.equal(
    notes.some((note) => note.stage === 'league-saved'),
    false,
  );
  const problems = notes.filter((note) => note.level === 'error' && note.stage === 'league');
  assert.equal(problems.length, 1);
  assert.deepEqual(
    { level: problems[0]?.level, sport: problems[0]?.sport, league: problems[0]?.league },
    { level: 'error', sport: 'Baseball', league: 'MLB' },
  );
  assert.match(problems[0]?.message ?? '', /^MLB: /);
});

test('pushProgress maps the note level onto the progress DTO', async () => {
  const root = await mkdtemp(`${tmpdir()}/parlay-progress-dto-`);
  try {
    const supervisor = new JobSupervisor(resolveDataPaths(root), 'fake');
    const job = {
      id: 'run_0123456789abcdef0123456789abcdef',
      status: 'running',
      sequence: 0,
      revision: 0,
    } as unknown as JobRecord;
    const push = (
      supervisor as unknown as { pushProgress: (job: JobRecord, note: RunNote) => Promise<void> }
    ).pushProgress.bind(supervisor);
    await push(job, {
      level: 'error',
      message: 'MLB failed.',
      stage: 'league',
      sport: 'Baseball',
      league: 'MLB',
    });
    await push(job, {
      level: 'info',
      message: 'Checkpoint saved.',
      stage: 'checkpoint',
      sport: 'Baseball',
    });
    const { events } = await supervisor.eventsAfter(job.id, 0);
    assert.equal(events.length, 2);
    assert.equal(events[0]?.level, 'error');
    assert.equal(events[0]?.league, 'MLB');
    assert.equal(events[1]?.level, 'info');
    assert.equal(events[1]?.sport, 'Baseball');
    assert.equal(events[1]?.revision, 1);
    assert.equal(Value.Check(ProgressSchema, events[0]), true);
    assert.equal(Value.Check(ProgressSchema, events[1]), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a reopened partial save names the status and the leagues with no board (R21)', () => {
  const board = { title: 'NFL', groups: [] as string[][][] };
  const saved: SavedSlate = {
    savedAt: '2026-11-19T02:00:24.234Z',
    schemaVersion: 1,
    status: 'partial',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          { label: 'NFL', short: 'NFL', games: board, props: { title: 'Props', groups: [] } },
          // A league whose board failed is named beside the never-processed ones.
          {
            label: 'NCAA',
            short: 'NCAA',
            games: { title: 'NCAA', groups: [], availability: 'failed' },
            props: { title: 'Props', groups: [], availability: 'failed' },
          },
        ],
      },
    ],
  };
  const text = statusLines(saved, 100).join(' ');
  assert.match(text, /Run status: the run is partial/);
  assert.match(text, /No board in this save: NCAA/);
  assert.match(text, /Premier League/);
  // A league that answered empty is present, not missing.
  assert.equal(text.includes('no board in this save: NFL'), false);
  // A succeeded or pre-version save shows nothing.
  assert.deepEqual(statusLines({ ...saved, status: 'succeeded' }, 100), []);
  assert.deepEqual(statusLines({ ...saved, status: undefined }, 100), []);
  // Every banner line stays inside the width.
  for (const width of [40, 60, 100]) {
    for (const line of statusLines(saved, width)) {
      assert.equal(line.length <= width, true, `${line.length} > ${width}`);
    }
  }
  // The screen renders Games and Props, never the parent page, so the banner
  // has to be on those leaves.
  const football = slatePages(saved).find((page) => page.label === 'Football');
  const nfl = football?.children?.find((page) => page.label === 'NFL');
  const games = nfl?.children?.find((page) => page.label === 'Games');
  const props = nfl?.children?.find((page) => page.label === 'Props');
  assert.equal(football?.render, undefined);
  assert.match(games?.render?.(100).join('\n') ?? '', /Run status: the run is partial/);
  assert.match(games?.render?.(100).join('\n') ?? '', /No board in this save: NCAA/);
  assert.match(props?.render?.(100).join('\n') ?? '', /Run status: the run is partial/);
  const quiet = slatePages({ ...saved, status: 'succeeded' }).find((page) => page.label === 'Football');
  const quietGames = quiet?.children
    ?.find((page) => page.label === 'NFL')
    ?.children?.find((page) => page.label === 'Games');
  assert.equal((quietGames?.render?.(100).join('\n') ?? '').includes('Run status'), false);
});

test('the terminal compare joins on shared decision keys, shows both prices, and matches tickets by leg event ids (R14)', () => {
  const decision = (eventId: string, team: string, price: number, hash: string): SavedDecision => ({
    id: `${eventId}:moneyline::${team}`,
    eventId,
    market: 'moneyline',
    matchup: `${team} @ Raiders`,
    team,
    opponent: 'Raiders',
    player: null,
    side: team,
    point: null,
    kickoff: '2026-11-21T23:00:00Z',
    book: 'fanduel',
    americanPrice: price,
    implied: 0.6,
    action: 'take',
    actionLabel: 'Ready 0.82',
    slip: `Take ${team} ${price}`,
    comment: 'supported at 0.82',
    relevance: null,
    verdict: 'supported',
    confidence: 0.82,
    eligibility: '',
    evidenceHash: hash,
    warning: null,
  });
  const board = (price: number, hash: string, legOrder: [string, string][]): SavedBoard => ({
    title: 'NFL',
    groups: [[['Chiefs', 'Sat Nov 21, 6:00 PM', `${price}`, '60.0%', 'Ready 0.82', `Take Chiefs ${price}`, 'note']]],
    decisions: [decision('ev1', 'Chiefs', price, hash)],
    ticketGroups: [legOrder.map(([eventId, team]) => `${team} -110`).join(' + ')].map((text) => [
      ['55.0%', '2.20x', text, 'note'],
    ]),
    tickets: [
      {
        id: 'ticket-1',
        legs: legOrder.map(([eventId, team]) => ({
          decisionId: `${eventId}:moneyline::${team}`,
          eventId,
          team,
          book: 'fanduel',
          americanPrice: -110,
          kickoff: '2026-11-21T23:00:00Z',
        })),
        marketProduct: 0.55,
        decimalProduct: 2.2,
        assumptions: [],
        comment: 'note',
      },
    ],
  });
  const slate = (board: SavedBoard): SavedSlate => ({
    savedAt: '2026-11-21T06:00:00Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{ label: 'Football', games: board, props: { title: 'Props', groups: [] } }],
  });
  // The same game at a moved price, and two tickets with the same legs in a
  // different printed order.
  const left = slate(
    board(-150, 'hash-1', [
      ['ev1', 'Chiefs'],
      ['ev2', 'Bills'],
    ]),
  );
  const right = slate(
    board(-135, 'hash-1', [
      ['ev2', 'Bills'],
      ['ev1', 'Chiefs'],
    ]),
  );
  const games = comparisonPages(left, right)[0]?.children?.[0];
  assert.ok(games?.render);
  const text = games.render(140).join('\n');
  // The moved price shows both values instead of taking one side's.
  assert.match(text, /-150 \/ -135/);
  // The ticket joins by its leg event-id set despite the reordered legs.
  assert.match(text, /both/);
  const rows = games.render(140).join('\n');
  assert.match(rows, /🤝|agreed/);
});

test('the terminal compare matches swapped tickets by event-id set, not by position', () => {
  const ticket = (id: string, legs: [string, string][]) => ({
    id,
    legs: legs.map(([eventId, team]) => ({
      decisionId: `${eventId}:moneyline::${team}`,
      eventId,
      team,
      book: 'fanduel',
      americanPrice: -110,
      kickoff: '2026-11-21T23:00:00Z',
    })),
    marketProduct: 0.55,
    decimalProduct: 2.2,
    assumptions: [] as string[],
    comment: 'note',
  });
  const group = (hit: string, text: string) => [[hit, '2.20x', text, 'note']];
  const board = (tickets: ReturnType<typeof ticket>[], groups: string[][][]): SavedBoard => ({
    title: 'NFL',
    groups: [],
    tickets,
    ticketGroups: groups,
  });
  const slate = (board: SavedBoard): SavedSlate => ({
    savedAt: '2026-11-21T06:00:00Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{ label: 'Football', games: board, props: { title: 'Props', groups: [] } }],
  });
  const shared = ticket('shared', [['ev3', 'Eagles']]);
  const leftOnly = ticket('left', [
    ['ev1', 'Chiefs'],
    ['ev2', 'Bills'],
  ]);
  const rightOnly = ticket('right', [['ev4', 'Ravens']]);
  // The shared parlay is first on one save and second on the other.
  const left = slate(board([leftOnly, shared], [group('40.0%', 'Chiefs + Bills'), group('55.0%', 'Eagles')]));
  const right = slate(board([shared, rightOnly], [group('55.0%', 'Eagles'), group('30.0%', 'Ravens')]));
  const games = comparisonPages(left, right)[0]?.children?.[0];
  assert.ok(games?.render);
  const text = games.render(160).join('\n');
  const models = [...text.matchAll(/\b(both|jev only|tail-jev only)\b/g)].map((match) => match[1]).sort();
  assert.deepEqual(models, ['both', 'jev only', 'tail-jev only']);
});

test('the terminal compare shows both total sides, scores the flip, and leaves excluded rows out of the totals', () => {
  const totalDecision = (side: 'Over' | 'Under', hash: string | null): SavedDecision => ({
    id: 'ev1:total',
    eventId: 'ev1',
    market: 'total',
    matchup: 'Chiefs @ Raiders',
    team: 'Chiefs',
    opponent: 'Raiders',
    player: null,
    side,
    point: 44.5,
    kickoff: '2026-11-21T23:00:00Z',
    book: 'fanduel',
    americanPrice: -110,
    implied: 0.524,
    action: 'take',
    actionLabel: 'Ready 0.82',
    slip: `Take ${side} 44.5`,
    comment: 'supported at 0.82',
    relevance: null,
    verdict: 'supported',
    confidence: 0.82,
    eligibility: '',
    evidenceHash: hash,
    warning: null,
  });
  const board = (side: 'Over' | 'Under', hash: string | null): SavedBoard => ({
    title: 'NFL',
    groups: [[[`  ${side}`, 'Sat Nov 21, 6:00 PM', '44.5', '-110', 'Ready 0.82', `Take ${side} 44.5`, 'note']]],
    decisions: [totalDecision(side, hash)],
  });
  const slate = (board: SavedBoard): SavedSlate => ({
    savedAt: '2026-11-21T06:00:00Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{ label: 'Football', games: board, props: { title: 'Props', groups: [] } }],
  });
  // One save took the Over, the other the Under, at the same number and price.
  const flipped = comparisonPages(slate(board('Over', 'hash-1')), slate(board('Under', 'hash-1')))[0]?.children?.[0];
  assert.ok(flipped?.render);
  const flippedText = flipped.render(140).join('\n');
  // Both sides stay visible instead of the left row hiding the right one.
  assert.match(flippedText, /Over \/ Under/);
  assert.match(flippedText, /Take Over 44\.5/);
  assert.match(flippedText, /Take Under/);
  // Two matching Ready labels on opposite sides are a disagreement.
  assert.match(flippedText, /❌ Disagreed/);
  assert.match(flippedText, /0 🤝 agreed, 1 ❌ disagreed\./);
  // Two stored hashes that differ leave the pair out of the agree/disagree totals.
  const evidence = comparisonPages(slate(board('Over', 'hash-a')), slate(board('Under', 'hash-b')))[0]?.children?.[0];
  assert.ok(evidence?.render);
  const evidenceText = evidence.render(140).join('\n');
  assert.match(evidenceText, /0 🤝 agreed, 0 ❌ disagreed\./);
  // A row only one save has also stays out of the totals.
  const oneSided = comparisonPages(
    slate(board('Over', 'hash-1')),
    slate({ title: 'NFL', groups: [], decisions: [] }),
  )[0]?.children?.[0];
  assert.ok(oneSided?.render);
  const oneSidedText = oneSided.render(140).join('\n');
  assert.match(oneSidedText, /0 🤝 agreed, 0 ❌ disagreed\./);
});

test('a flip in derivedDecisions keeps terminal compare keyed by event and web rows aligned (M-6)', () => {
  const decision = (
    id: string,
    eventId: string,
    team: string,
    market: 'moneyline' | 'spread',
    action: 'take' | 'pass',
    slip: string,
    hash: string,
    derivedFrom?: string,
  ): SavedDecision => ({
    id,
    eventId,
    market,
    matchup: 'Chiefs @ Bills',
    team,
    opponent: team === 'Chiefs' ? 'Bills' : 'Chiefs',
    player: null,
    side: null,
    point: market === 'spread' ? -3.5 : null,
    kickoff: '2026-11-21T23:00:00Z',
    book: 'fanduel',
    americanPrice: market === 'spread' ? -110 : -150,
    implied: market === 'spread' ? 0.524 : 0.6,
    action,
    actionLabel: action === 'take' ? 'Take 0.85' : 'Pass 0.85',
    slip,
    comment: 'note',
    relevance: null,
    verdict: market === 'spread' ? 'contradicted' : 'supported',
    confidence: 0.85,
    eligibility: '',
    evidenceHash: hash,
    warning: null,
    ...(derivedFrom ? { derivedFrom } : {}),
  });
  const leftBoard: SavedBoard = {
    title: 'NFL',
    groups: [
      [
        ['Chiefs', 'Sat Nov 21, 6:00 PM', '-150', '60.0%', 'Take 0.85', 'Take Chiefs -150', 'note'],
        ['  Spread', 'Sat Nov 21, 6:00 PM', '-3.5', '-110', 'Pass 0.85', 'Take Bills +3.5', 'note'],
      ],
    ],
    decisions: [
      decision('ev1:Chiefs', 'ev1', 'Chiefs', 'moneyline', 'take', 'Take Chiefs -150', 'hash-1'),
      decision('ev1:Chiefs:spread', 'ev1', 'Chiefs', 'spread', 'pass', 'Take Bills +3.5', 'hash-1'),
    ],
    derivedDecisions: [
      decision('ev1:Chiefs:spread-flip', 'ev1', 'Bills', 'spread', 'take', 'Take Bills +3.5', 'hash-1', 'spread-flip'),
    ],
  };
  const rightBoard: SavedBoard = {
    title: 'NFL',
    groups: [[['Chiefs', 'Sat Nov 21, 6:00 PM', '-150', '60.0%', 'Take 0.85', 'Take Chiefs -150', 'note']]],
    decisions: [decision('ev2:Chiefs', 'ev2', 'Chiefs', 'moneyline', 'take', 'Take Chiefs -150', 'hash-1')],
  };
  const slate = (board: SavedBoard): SavedSlate => ({
    savedAt: '2026-11-21T06:00:00Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{ label: 'Football', games: board, props: { title: 'Props', groups: [] } }],
  });
  const page = comparisonPages(slate(leftBoard), slate(rightBoard))[0]?.children?.[0];
  assert.ok(page?.render);
  const text = page.render(160).join('\n');
  // Keyed by event, the two different events stay one-missing; text-key alignment would join them as agreed.
  assert.match(text, /0 🤝 agreed, 0 ❌ disagreed\./);
  assert.equal(leftBoard.decisions?.length, leftBoard.groups.flat().length);
  assert.equal(
    leftBoard.decisions?.some((row) => row.derivedFrom != null),
    false,
  );
  const dto = slateDto(slate(leftBoard), {
    runId: 'file_0123456789abcdef01234567',
    timeZone: 'America/New_York',
    now: Date.parse('2026-11-21T06:00:00Z'),
  });
  const rows = dto.sports[0]?.leagues[0]?.games.rows ?? [];
  assert.equal(rows.length, 2);
  assert.equal(
    rows.some((row) => row.id === 'ev1:Chiefs:spread-flip'),
    false,
  );
  assert.equal(rows[1]?.legacy, false);
  if (!rows[1]?.legacy) assert.equal(rows[1]?.slip, 'Take Bills +3.5');
});

test('compare header shows both risk levels (L-15)', () => {
  const saved = (level: number | null): SavedSlate => ({
    savedAt: '2026-11-21T06:00:00Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    ...(level == null
      ? {}
      : {
          risk: {
            level,
            policyVersion: '1',
            gates: {
              minImplied: level === 75 ? 0.55 : 0.6,
              rerankMin: level === 75 ? 0.55 : 0.6,
              rerankTopK: level === 75 ? 10 : 8,
              verifyMin: level === 75 ? 0.75 : 0.8,
              ticketSizes: level === 75 ? [2, 3, 4] : [2, 3],
              maxTickets: level === 75 ? 15 : 10,
              propMinSampleGames: 3,
            },
          },
        }),
    sports: [
      {
        label: 'Football',
        games: { title: 'NFL', groups: [], decisions: [] },
        props: { title: 'Props', groups: [] },
      },
    ],
  });
  const page = comparisonPages(saved(75), saved(50))[0]?.children?.[0];
  assert.ok(page?.render);
  const text = page.render(160).join('\n');
  assert.match(text, /risk 75/);
  assert.match(text, /risk 50/);
  const legacy = comparisonPages(saved(null), saved(null))[0]?.children?.[0];
  assert.ok(legacy?.render);
  assert.match(legacy.render(160).join('\n'), /pre-risk/);
});

test('a different evidence hash keeps a DTO compare row out of agreement (R14)', () => {
  const row = (hash: string): RowDto => ({
    legacy: false,
    id: 'event-1:moneyline::chiefs',
    eventId: 'event-1',
    market: 'moneyline',
    matchup: 'Chiefs @ Raiders',
    team: 'Chiefs',
    opponent: 'Raiders',
    player: null,
    side: 'Chiefs',
    point: null,
    kickoff: '2026-12-06T18:00:00Z',
    kickoffLabel: 'Sun Dec 6, 1:00 PM',
    book: 'fanduel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'take',
    actionLabel: 'Ready 0.82',
    slip: 'Take Chiefs -150',
    comment: 'supported',
    relevance: null,
    verdict: 'supported',
    confidence: 0.82,
    confidenceMeaning: 'verification-confidence',
    eligibility: '',
    evidenceHash: hash,
    warning: null,
  });
  const slateWith = (rows: RowDto[], runId: string): SlateDto => ({
    runId,
    revision: 1,
    savedAt: '2026-12-03T12:00:00Z',
    status: 'succeeded',
    model: 'jev',
    modelLabel: 'Jev',
    oddsSource: 'books',
    oddsSourceLabel: 'All books',
    oddsDay: '2026-12-06',
    oddsAt: '2026-12-03T12:00:00Z',
    provenance: 'structured',
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: {
              title: 'NFL',
              note: null,
              kind: 'games',
              rows,
              tickets: [],
              quoteAt: null,
              quoteAge: null,
              cached: null,
              sourceHealth: 'not-recorded',
              booksAnswered: null,
            },
            props: {
              title: 'Props',
              note: null,
              kind: 'props',
              rows: [],
              tickets: [],
              quoteAt: null,
              quoteAge: null,
              cached: null,
              sourceHealth: 'not-recorded',
              booksAnswered: null,
            },
          },
        ],
      },
    ],
    counts: { favorites: 0, take: 0, lean: 0, pass: 0, noCall: 0, tickets: 0, legacy: false },
    warnings: [],
  });
  // Same event, market, side, and price, but the models read different
  // evidence: the row is named, not counted as agreement or disagreement.
  const compared = compareSlates(
    slateWith([row('hash-1')], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
    slateWith([row('hash-2')], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'),
    { left: 'a', right: 'b' },
  );
  assert.equal(compared.rows.length, 1);
  assert.equal(compared.rows[0]?.state, 'different-evidence');
  assert.equal(compared.agreement.rate, null);
  assert.match(compared.agreement.reason ?? '', /different evidence/);
});

test('a failed scoreboard returns no events', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('no', { status: 503 });
  try {
    const result = await scoreboardEvents(
      'https://example.test/apis/site/v2/sports/football/nfl/scoreboard',
      (status) => `ESPN scoreboard returned ${status}`,
    );
    assert.deepEqual(result.stamps, []);
  } finally {
    globalThis.fetch = original;
  }
});

test('an unreadable scoreboard returns no events', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
  try {
    const result = await scoreboardEvents(
      'https://example.test/apis/site/v2/sports/football/nfl/scoreboard',
      (status) => `ESPN scoreboard returned ${status}`,
    );
    assert.deepEqual(result.stamps, []);
  } finally {
    globalThis.fetch = original;
  }
});

test('a printed error hides the odds api key', () => {
  const error = new Error(
    'Odds API 401 from https://api.the-odds-api.com/v4/sports/x/odds?apiKey=super-secret&regions=us',
  );
  const safe = scrubError(error, 'The slate failed.');
  assert.equal(safe.includes('super-secret'), false);
  assert.match(safe, /apiKey=\*\*\*/);
  assert.equal(scrubError('not an error', 'The slate failed.'), 'The slate failed.');
});

test('the first book that posted the market is named on the row', () => {
  const books = [
    {
      key: 'draftkings',
      markets: [
        {
          key: 'h2h',
          outcomes: [
            { name: 'Chiefs', price: -180 },
            { name: 'Raiders', price: 155 },
          ],
        },
      ],
    },
    {
      key: 'fanduel',
      markets: [
        {
          key: 'spreads',
          outcomes: [
            { name: 'Chiefs', price: -110, point: -3.5 },
            { name: 'Raiders', price: -110, point: 3.5 },
          ],
        },
      ],
    },
    {
      key: 'somebook',
      title: 'Some Book',
      markets: [
        {
          key: 'totals',
          outcomes: [
            { name: 'Over', price: -105, point: 45 },
            { name: 'Under', price: -115, point: 45 },
          ],
        },
      ],
    },
  ];
  assert.equal(postedMarket(books, 'h2h')?.book, 'DraftKings');
  assert.equal(postedMarket(books, 'spreads')?.book, 'FanDuel');
  assert.equal(postedMarket(books, 'totals')?.book, 'Some Book');
  assert.equal(postedMarket(books, 'player_points'), null);
  assert.equal(bookLabel({ key: 'williamhill_us' }), 'Caesars');
  assert.equal(bookLabel({ key: 'betonlineag' }), 'betonlineag');
  assert.equal(
    postedMarket(
      [
        {
          key: 'williamhill_us',
          markets: [
            {
              key: 'h2h',
              outcomes: [
                { name: 'A', price: -150 },
                { name: 'B', price: 130 },
              ],
            },
          ],
        },
      ],
      'h2h',
    )?.book,
    'Caesars',
  );
  const oneSided = [
    { key: 'fanduel', markets: [{ key: 'h2h', outcomes: [{ name: 'Chiefs', price: -180 }] }] },
    {
      key: 'draftkings',
      markets: [
        {
          key: 'h2h',
          outcomes: [
            { name: 'Chiefs', price: -170 },
            { name: 'Raiders', price: 150 },
          ],
        },
      ],
    },
  ];
  assert.equal(postedMarket(oneSided, 'h2h')?.book, 'DraftKings');
  const driver = [{ key: 'fanduel', markets: [{ key: 'h2h', outcomes: [{ name: 'Verstappen', price: -150 }] }] }];
  assert.equal(postedMarket(driver, 'h2h'), null);
  assert.equal(postedMarket(driver, 'h2h', { outright: true })?.book, 'FanDuel');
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

async function writeOdds(dir: string, url: string, savedAt: string, body: unknown) {
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({ savedAt, remaining: 40, body, request: key.request })}\n`,
  );
}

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

function oddsGame(id: string, bookmakers: unknown[] = []) {
  return {
    id,
    commence_time: '2026-11-15T18:00:00Z',
    home_team: 'Home',
    away_team: 'Away',
    sport_key: 'icehockey_nhl',
    bookmakers,
  };
}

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

test('a second start exits while the lock is held, and a dead lock is taken over', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-lock-`);
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  try {
    const release = await acquireRunLock(dir);
    await assert.rejects(acquireRunLock(dir), new RegExp(`pid ${process.pid}`));
    await release();
    const dead = await new Promise<number>((resolve, reject) => {
      const finished = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
      finished.once('exit', () => (finished.pid == null ? reject(new Error('no pid')) : resolve(finished.pid)));
    });
    await writeFile(`${dir}/slate.lock`, `${dead}\n`);
    const taken = await acquireRunLock(dir);
    assert.match(await readFile(`${dir}/slate.lock`, 'utf8'), new RegExp(`^${process.pid}\\n`));
    await taken();
    assert.equal(child.pid == null, false);
    await writeFile(`${dir}/slate.lock`, `${child.pid}\n`);
    await assert.rejects(acquireRunLock(dir), new RegExp(`pid ${child.pid}`));
    assert.match(await readFile(`${dir}/slate.lock`, 'utf8'), new RegExp(`^${child.pid}\\n`));
    await writeFile(`${dir}/slate.lock`, 'nope\n');
    await assert.rejects(acquireRunLock(dir), /runs\/slate\.lock/);
    assert.equal(await readFile(`${dir}/slate.lock`, 'utf8'), 'nope\n');
  } finally {
    child.kill();
    await rm(dir, { recursive: true, force: true });
  }
});

test('racing acquisitions, non-owner cleanup, write failure, and restart stay safe (R21)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-lock-race-`);
  try {
    // Two acquisitions at once: exactly one owner wins, and the loser leaves
    // the winner's lock untouched.
    const race = await Promise.allSettled([acquireRunLock(dir), acquireRunLock(dir)]);
    const winners = race.filter((entry) => entry.status === 'fulfilled');
    const losers = race.filter((entry) => entry.status === 'rejected');
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    for (const entry of winners as PromiseFulfilledResult<Awaited<ReturnType<typeof acquireRunLock>>>[]) {
      await entry.value();
    }
    // Restart after release: the same directory acquires again.
    const restart = await acquireRunLock(dir);
    // An owned release with a matching token removes the file.
    releaseOwnedLock(dir);
    await assert.rejects(readFile(`${dir}/slate.lock`, 'utf8'), /ENOENT/);
    // Non-owner cleanup: a lock whose token is not ours is left in place by
    // releaseOwnedLock, and a missing ownership entry is a no-op.
    await writeFile(`${dir}/slate.lock`, `${process.pid}\n${new Date().toISOString()}\nforeign-token\n\n`);
    releaseOwnedLock(dir);
    assert.equal(await readFile(`${dir}/slate.lock`, 'utf8').then((text) => text.includes('foreign-token')), true);
    // The restart's own release no longer matches the overwritten file, so it
    // leaves the foreign bytes alone too.
    await restart();
    assert.equal(await readFile(`${dir}/slate.lock`, 'utf8').then((text) => text.includes('foreign-token')), true);
    await rm(`${dir}/slate.lock`, { force: true });
    // A write failure into a read-only directory rejects with the filesystem
    // error and leaves no partial lock behind.
    await chmod(dir, 0o555);
    try {
      await assert.rejects(acquireRunLock(dir), /EACCES|EACCES: permission denied/);
    } finally {
      await chmod(dir, 0o755);
    }
    assert.equal(await readdir(dir).then((names) => names.includes('slate.lock')), false);
  } finally {
    releaseOwnedLock(dir);
    await chmod(dir, 0o755).catch(() => {});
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

function collegeTeam(
  id: string,
  displayName: string,
  short: string,
  location: string,
  abbreviation: string,
  name: string,
) {
  return { id, displayName, shortDisplayName: short, location, abbreviation, name };
}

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

test('replay commands override a different active source', () => {
  withEnv({ ODDS_SOURCE: 'fanduel' }, () => {
    assert.equal(
      oddsReplayCommand('2026-11-17', 'the-odds-api', 'jev'),
      'ODDS_SOURCE=the-odds-api npm start -- odds=2026-11-17 model=jev',
    );
    assert.equal(oddsReplayCommand('2026-11-17', 'fanduel', 'tail-jev'), 'npm start -- odds=2026-11-17 model=tail-jev');
  });
  withEnv({ ODDS_SOURCE: undefined }, () => {
    assert.equal(
      oddsReplayCommand('2026-11-17', 'the-odds-api', 'jev'),
      'ODDS_SOURCE=the-odds-api npm start -- odds=2026-11-17 model=jev',
    );
    assert.equal(oddsReplayCommand('2026-11-17', 'books', 'jev'), 'npm start -- odds=2026-11-17 model=jev');
    assert.equal(
      oddsReplayCommand('2026-11-17', 'fanduel', 'jev'),
      'ODDS_SOURCE=fanduel npm start -- odds=2026-11-17 model=jev',
    );
  });
});

test('a replay miss names the source, and a live save updates the day list', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const original = globalThis.fetch;
  const savedUrl = 'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h';
  const missingUrl = 'https://api.the-odds-api.com/v4/sports/basketball_nba/odds?regions=us&markets=h2h';
  const liveUrl = 'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?regions=us&markets=h2h';
  const savedAt = new Date().toISOString();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  delete process.env.ODDS_SOURCE;
  setOddsReplay(null);
  globalThis.fetch = async () =>
    new Response(JSON.stringify([oddsGame('fresh')]), {
      status: 200,
      headers: { 'x-requests-remaining': '10' },
    });
  try {
    const { hash, request } = oddsRequestKey(savedUrl);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt,
        remaining: 10,
        body: [oddsGame('odds-api')],
        request,
      })}\n`,
    );
    process.env.ODDS_SOURCE = 'fanduel';
    setOddsReplay(easternDay(savedAt));
    await assert.rejects(
      oddsGet(savedUrl),
      /No FanDuel odds saved on .+ by The Odds API[\s\S]*ODDS_SOURCE=the-odds-api/,
    );
    await assert.rejects(oddsGet(missingUrl), (error: Error) => {
      assert.match(error.message, /No FanDuel odds saved/);
      assert.doesNotMatch(error.message, /ODDS_SOURCE=/);
      return true;
    });
    process.env.ODDS_SOURCE = 'the-odds-api';
    const replay = await oddsGet(savedUrl);
    assert.equal(replay.cached, true);
    assert.ok(Array.isArray(replay.body));
    assert.equal(replay.body[0]?.id, 'odds-api');
    setOddsReplay(null);
    await assert.rejects(oddsGet(liveUrl), /no longer called/);
    const days = await listSavedOdds();
    const nhl = days.flatMap((day) => day.slates).find((slate) => slate.sport === 'icehockey_nhl');
    assert.equal(nhl, undefined);
  } finally {
    globalThis.fetch = original;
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

test('espn pages last for the eastern day, and injuries are shorter', () => {
  const saved = '2026-11-18T15:00:00Z';
  const threeHours = Date.parse('2026-11-18T18:00:00Z');
  assert.equal(ESPN_INJURY_HOURS < ESPN_DAY_HOURS, true);
  assert.equal(espnCacheFresh(saved, 'injury', threeHours - 1), true);
  assert.equal(espnCacheFresh(saved, 'injury', threeHours), false);
  assert.equal(espnCacheFresh(saved, 'day', Date.parse('2026-11-18T19:00:01Z')), true);
  assert.equal(espnCacheFresh('2026-11-18T04:00:00Z', 'day', Date.parse('2026-11-18T06:00:00Z')), false);
  assert.equal(espnCacheFresh('2026-11-18T06:00:00Z', 'day', Date.parse('2026-11-19T02:00:00Z')), false);
});

test('a same-day espn page is reused and a stale page is not', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-espn-`);
  const previous = process.env.ESPN_CACHE_DIR;
  process.env.ESPN_CACHE_DIR = dir;
  const teams = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=32';
  const injury = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries';
  const gamelog = 'https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/1/gamelog';
  try {
    assert.equal(await readEspnCache(teams, 'day'), undefined);
    await writeEspnCache(teams, { teams: 32 });
    assert.deepEqual(await readEspnCache(teams, 'day'), { teams: 32 });
    await writeEspnCache(gamelog, { names: ['rush'] });
    assert.deepEqual(await readEspnCache(gamelog, 'day'), { names: ['rush'] });
    await writeEspnCache(injury, { injuries: 1 }, '2020-01-01T00:00:00.000Z');
    assert.equal(await readEspnCache(injury, 'injury'), undefined);
    await writeEspnCache('https://example.test/teams', { no: true });
    assert.equal(await readEspnCache('https://example.test/teams', 'day'), undefined);
  } finally {
    if (previous == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous;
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

test('a game table shows the kickoff, and an old save keeps its columns', () => {
  assert.equal(kickoffCell('2026-11-21T23:00:00Z'), 'Sat Nov 21, 6:00 PM');
  assert.equal(kickoffCell('not-a-date'), '');
  const dated = renderBoard(
    {
      title: 'NFL',
      groups: [[['Chiefs', 'Sat Nov 21, 6:00 PM', '-150', '60.0%', 'Ready 0.82', 'Take Chiefs -150', 'note']]],
    },
    140,
  );
  assert.ok(dated.some((line) => line.includes('Date')));
  assert.ok(dated.some((line) => line.includes('Sat Nov 21, 6:00 PM')));
  const old = renderBoard(
    {
      title: 'NFL',
      groups: [[['Chiefs', '-150', '60.0%', 'Ready 0.82', 'Take Chiefs -150', 'note']]],
    },
    120,
  );
  assert.equal(
    old.some((line) => /\bDate\b/.test(line)),
    false,
  );
  assert.ok(old.some((line) => line.includes('-150')));
});

test('the header names the odds source beside the model', () => {
  assert.equal(oddsSourceLabel('fanduel'), 'FanDuel');
  assert.equal(oddsSourceLabel('the-odds-api'), 'The Odds API');
  assert.equal(oddsSourceLabel(undefined), '');
  assert.equal(savedOddsLabel('fanduel', 'fanduel'), 'FanDuel');
  assert.equal(savedOddsLabel('fanduel', 'the-odds-api'), 'FanDuel · The Odds API');
  assert.equal(savedOddsLabel(undefined), '');

  const board = { title: 'NFL', groups: [] as string[][][] };
  const saved: SavedSlate = {
    savedAt: '2026-11-19T02:00:24.234Z',
    model: 'jev',
    oddsSource: 'fanduel',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [{ label: 'NFL', short: 'NFL', games: board, props: { title: 'Props', groups: [] } }],
      },
    ],
  };
  assert.equal(oddsDayOf(saved), '2026-11-18');
  assert.equal(oddsDayOf({ ...saved, oddsDay: '2026-11-15' }), '2026-11-15');
  assert.equal(oddsDayOf({ ...saved, oddsAt: '2026-11-20T18:00:00Z' }), '2026-11-20');
  const wide = slateHeaders(saved, 100, [0, 0, 0]);
  assert.match(wide[0] ?? '', /Model: Jev {2}Odds Source: FanDuel {2}Odds: 2026-11-18 {3}x $/);
  assert.equal((wide[0] ?? '').length, 100);
  const oddsApi = slateHeaders({ ...saved, oddsSource: 'the-odds-api' }, 120, [0, 0, 0]);
  assert.match(oddsApi[0] ?? '', /Model: Jev {2}Odds Source: The Odds API {2}Odds: 2026-11-18 {3}x $/);
  const replay = slateHeaders({ ...saved, oddsDay: '2026-11-15' }, 120, [0, 0, 0]);
  assert.match(replay[0] ?? '', /Odds: 2026-11-15 {3}x $/);
  const blank = slateHeaders({ ...saved, oddsSource: undefined }, 100, [0, 0, 0]);
  assert.equal((blank[0] ?? '').includes('Odds Source'), false);
  assert.match(blank[0] ?? '', /Model: Jev {2}Odds: 2026-11-18 {3}x $/);
  const narrow = slateHeaders(saved, 30, [0, 0, 0]);
  assert.equal((narrow[0] ?? '').includes('Odds Source'), false);
  assert.equal((narrow[0] ?? '').includes('Odds:'), false);
  assert.match(narrow[0] ?? '', /Model: Jev {3}x $/);
  const squeezed = slateHeaders(saved, 40, [0, 0, 0]);
  assert.match(squeezed[0] ?? '', /^ FB /);
  assert.match(squeezed[0] ?? '', /Odds: 2026-11-18/);
  assert.equal((squeezed[0] ?? '').includes('Odds Source'), false);
  assert.equal((squeezed[0] ?? '').includes('Football'), false);
  for (const width of [30, 40, 60, 80, 120]) {
    for (const line of slateHeaders(saved, width, [0, 0, 0])) {
      assert.equal(line.length <= width, true, `${line.length} > ${width}`);
    }
    for (const line of slateHeaders({ ...saved, model: 'tail-jev', oddsSource: 'the-odds-api' }, width, [0, 0, 0])) {
      assert.equal(line.length <= width, true, `${line.length} > ${width}`);
    }
  }
});

test('a Formula 1 driver keeps the hardest bet that clears 0.60', () => {
  const quotes = [
    { marketType: 'PODIUM_FINISH', name: 'Max Verstappen', price: -360, selectionId: 'podium-max' },
    {
      marketType: 'F1_ALT_DRIVER_TO_FINISH_TOP_2',
      name: 'Max Verstappen',
      price: -195,
      selectionId: 'top2-max',
    },
    { marketType: 'OUTRIGHT_BETTING', name: 'Max Verstappen', price: 145, selectionId: 'win-max' },
    {
      marketType: 'PODIUM_FINISH',
      name: 'George Russell',
      price: -195,
      selectionId: 'podium-george',
    },
    {
      marketType: 'F1_ALT_DRIVER_TO_FINISH_TOP_2',
      name: 'George Russell',
      price: 140,
      selectionId: 'top2-george',
    },
    { marketType: 'PODIUM_FINISH', name: 'Lando Norris', price: -140, selectionId: 'podium-lando' },
    {
      marketType: 'OUTRIGHT_BETTING',
      name: 'Kimi Antonelli',
      price: -150,
      selectionId: 'win-kimi',
    },
    {
      marketType: 'PODIUM_FINISH',
      name: 'Kimi Antonelli',
      price: -400,
      selectionId: 'podium-kimi',
    },
    { marketType: 'SAFETY_CAR', name: 'Yes', price: -275, selectionId: 'safety' },
  ];
  const chosen = chooseDriverBets(quotes);
  const byName = new Map(chosen.map((bet) => [bet.name, bet]));
  assert.equal(byName.get('Max Verstappen')?.phrase, 'to finish top 2');
  assert.equal(byName.get('Max Verstappen')?.selectionId, 'top2-max');
  assert.equal(byName.get('George Russell')?.phrase, 'to finish on the podium');
  assert.equal(byName.has('Lando Norris'), false);
  assert.equal(byName.get('Kimi Antonelli')?.phrase, 'to win the race');
  assert.equal(byName.get('Kimi Antonelli')?.price, -150);
  assert.equal(byName.has('Yes'), false);
});

test('Formula 1 driver selection honors a lower favorite floor', () => {
  const quotes = [
    { marketType: 'PODIUM_FINISH', name: 'Max Verstappen', price: -360, selectionId: 'podium-max' },
    {
      marketType: 'F1_ALT_DRIVER_TO_FINISH_TOP_2',
      name: 'Max Verstappen',
      price: -195,
      selectionId: 'top2-max',
    },
    { marketType: 'OUTRIGHT_BETTING', name: 'Max Verstappen', price: 145, selectionId: 'win-max' },
    {
      marketType: 'PODIUM_FINISH',
      name: 'George Russell',
      price: -195,
      selectionId: 'podium-george',
    },
    {
      marketType: 'F1_ALT_DRIVER_TO_FINISH_TOP_2',
      name: 'George Russell',
      price: 140,
      selectionId: 'top2-george',
    },
    { marketType: 'PODIUM_FINISH', name: 'Lando Norris', price: -140, selectionId: 'podium-lando' },
    {
      marketType: 'OUTRIGHT_BETTING',
      name: 'Kimi Antonelli',
      price: -150,
      selectionId: 'win-kimi',
    },
    {
      marketType: 'PODIUM_FINISH',
      name: 'Kimi Antonelli',
      price: -400,
      selectionId: 'podium-kimi',
    },
    { marketType: 'SAFETY_CAR', name: 'Yes', price: -275, selectionId: 'safety' },
  ];
  const chosen = chooseDriverBets(quotes, 0.5);
  const byName = new Map(chosen.map((bet) => [bet.name, bet]));
  assert.equal(byName.get('Max Verstappen')?.phrase, 'to finish top 2');
  assert.equal(byName.has('Lando Norris'), true);
  assert.equal(byName.get('Lando Norris')?.phrase, 'to finish on the podium');
  assert.equal(byName.get('George Russell')?.phrase, 'to finish on the podium');
  assert.equal(byName.get('Kimi Antonelli')?.phrase, 'to win the race');
  assert.equal(byName.has('Yes'), false);
});

test('Formula 1 prices stay on FanDuel when the run uses The Odds API', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousFetch = globalThis.fetch;
  const url =
    'https://api.the-odds-api.com/v4/sports/motorsport_f1/odds?regions=us&markets=h2h&commenceTimeFrom=2026-11-19T05:00:00Z&commenceTimeTo=2026-11-20T05:00:00Z';
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error('Formula 1 must not call The Odds API.');
  }) as typeof fetch;
  try {
    assert.equal(oddsRequestSource(url), 'fanduel');
    withEnv({ ODDS_SOURCE: 'fanduel' }, () => {
      assert.equal(oddsRequestSource(url), 'fanduel');
    });
    assert.equal(oddsRequestSource('https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds'), 'the-odds-api');
    withEnv({ ODDS_SOURCE: undefined }, () => {
      assert.equal(oddsRequestSource('https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds'), 'books');
      assert.equal(oddsRequestSource(url), 'fanduel');
    });
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${oddsCacheName(hash, 'fanduel')}`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        body: [
          {
            id: '36297007:82532500',
            commence_time: '2026-11-20T00:30:00Z',
            home_team: 'Max Verstappen',
            away_team: 'Las Vegas Grand Prix',
            bookmakers: [
              {
                key: 'fanduel',
                markets: [
                  {
                    key: 'h2h',
                    outcomes: [{ name: 'Max Verstappen', price: -195, description: 'to finish top 2' }],
                  },
                ],
              },
            ],
          },
        ],
        request,
        source: 'fanduel',
      })}\n`,
    );
    const result = await oddsGet(url);
    assert.equal(called, false);
    assert.equal(result.cached, true);
    assert.equal(Array.isArray(result.body) && result.body[0]?.home_team, 'Max Verstappen');
  } finally {
    globalThis.fetch = previousFetch;
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a Formula 1 brief uses championship points from the last five races', () => {
  const line = driverLine({
    athlete: { displayName: 'Max Verstappen' },
    stats: [
      { name: 'rank', displayValue: '2' },
      { name: 'championshipPts', displayValue: '279' },
      { name: 'USA', displayValue: '15', played: true },
      { name: 'MEX', displayValue: '25', played: true },
      { name: 'BRA', displayValue: '-', played: true },
      { name: 'LAS', displayValue: '-', played: false },
    ],
  });
  assert.deepEqual(line, {
    name: 'Max Verstappen',
    rank: '2',
    points: '279',
    recent: ['15', '25', 'DNF'],
  });
  const lines = driverLines({
    children: [
      {
        abbreviation: 'Driver',
        standings: {
          entries: [
            line && {
              athlete: { displayName: line.name },
              stats: [
                { name: 'rank', displayValue: '2' },
                { name: 'championshipPts', displayValue: '279' },
              ],
            },
          ],
        },
      },
    ],
  });
  assert.equal(matchDriver(lines, 'Max Verstappen')?.rank, '2');
  assert.equal(matchDriver(lines, 'George Russell'), undefined);
  // The season comes from the payload, and an absent year stays unnamed (R23).
  assert.equal(standingsSeason({ season: { year: 2026 } }), '2026');
  assert.equal(standingsSeason({ season: { year: 'oops' } }), '');
  assert.equal(standingsSeason({}), '');
  const text = describeDriver('Max Verstappen', line ?? undefined, 'to finish top 2', 'Las Vegas Grand Prix', '2026');
  assert.match(text, /P2 in the 2026 championship with 279 points/);
  // Provenance from the payload and the read, not a hardcoded year (R23).
  assert.match(text, /Last five races scored 15, 25, and DNF points/);
  // The evidence states the race, never the proposed finish (R01).
  assert.match(text, /The race is the Las Vegas Grand Prix/);
  assert.doesNotMatch(text, /to finish top 2|to win/);
  assert.match(
    describeDriver('Oscar Piastri', undefined, 'to win the race', 'Las Vegas Grand Prix'),
    /no championship line/,
  );
});

test('the sport row keeps Formula 1 inside the terminal width', () => {
  const league = (label: string, short: string) => ({
    label,
    short,
    games: { title: label, groups: [] as string[][][] },
    props: { title: 'Props', groups: [] as string[][][] },
  });
  const saved: SavedSlate = {
    savedAt: '2026-11-19T18:00:00.000Z',
    model: 'jev',
    oddsSource: 'the-odds-api',
    title: 'NFL',
    groups: [],
    sports: [
      { label: 'Football', leagues: [league('NFL', 'NFL')] },
      { label: 'Soccer', leagues: [league('Premier League', 'EPL')] },
      { label: 'Hockey', leagues: [league('NHL', 'NHL')] },
      { label: 'Basketball', leagues: [league('NBA', 'NBA')] },
      { label: 'Baseball', leagues: [league('MLB', 'MLB')] },
      { label: 'Formula 1', leagues: [league('F1', 'F1')] },
    ],
  };
  const wide = slateHeaders(saved, 160, [0, 0, 0]);
  assert.match(wide[0] ?? '', /Formula 1/);
  const shorts = slateHeaders(saved, 100, [0, 0, 0]);
  assert.match(shorts[0] ?? '', / F1 /);
  assert.equal((shorts[0] ?? '').includes('Formula 1'), false);
  for (const width of [40, 55, 70, 90, 120, 160]) {
    for (const line of slateHeaders(saved, width, [5, 0, 0])) {
      assert.equal(line.length <= width, true, `${line.length} > ${width}: ${line}`);
    }
  }
});

async function fixture(name: string) {
  return JSON.parse(await readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as any;
}

function same(name: string) {
  return name;
}

function outcomes(
  event: {
    bookmakers: {
      markets: {
        key: string;
        outcomes: { name: string; price: number; point?: number; description?: string }[];
      }[];
    }[];
  },
  key: string,
) {
  return event.bookmakers[0]?.markets.find((market) => market.key === key)?.outcomes ?? [];
}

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

test('a replay miss names every other source that saved that day', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const url = 'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h';
  const savedAt = new Date().toISOString();
  process.env.ODDS_CACHE_DIR = dir;
  setOddsReplay(null);
  try {
    const { request } = oddsRequestKey(url);
    const event = oddsGame('saved');
    await writeFile(
      `${dir}/caesars-third.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: [event],
        request,
        source: 'caesars',
      })}\n`,
    );
    await writeFile(
      `${dir}/fanduel-third.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: [event],
        request,
        source: 'fanduel',
      })}\n`,
    );
    process.env.ODDS_SOURCE = 'draftkings';
    setOddsReplay(easternDay(savedAt));
    await assert.rejects(oddsGet(url), (error: Error) => {
      assert.match(error.message, /No DraftKings odds saved/);
      assert.match(error.message, /Caesars/);
      assert.match(error.message, /FanDuel/);
      assert.match(error.message, /ODDS_SOURCE=caesars/);
      assert.match(error.message, /ODDS_SOURCE=fanduel/);
      return true;
    });
  } finally {
    setOddsReplay(null);
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a replay narrows a multi-day save to the requested day window', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const savedUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-20T05:00:00Z';
    const askUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
    const day = (id: string, commence_time: string) => ({ ...oddsGame(id), commence_time });
    await writeOdds(dir, savedUrl, '2026-11-15T15:00:00.000Z', [
      day('nov-15', '2026-11-15T18:00:00Z'),
      day('nov-16', '2026-11-16T18:00:00Z'),
      day('nov-17', '2026-11-17T18:00:00Z'),
      day('nov-19', '2026-11-19T18:00:00Z'),
    ]);
    setOddsReplay('2026-11-15');
    const replay = await oddsGet(askUrl);
    assert.equal(replay.cached, true);
    assert.deepEqual(Array.isArray(replay.body) ? replay.body.map((event) => event.id) : [], ['nov-15']);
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

test('a replay with a null saved body is corrupt, not a miss', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const askUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
    await writeOdds(dir, askUrl, '2026-11-15T15:00:00.000Z', null);
    setOddsReplay('2026-11-15');
    await assert.rejects(oddsGet(askUrl), /saved odds cache is corrupt/);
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

test('a replay skips a newer save that filters out and uses the older in-window one', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const olderUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-20T05:00:00Z';
    const newerUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-19T05:00:00Z';
    const askUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
    await writeOdds(dir, olderUrl, '2026-11-15T14:00:00.000Z', [oddsGame('older-in')]);
    await writeOdds(dir, newerUrl, '2026-11-15T16:00:00.000Z', [
      { ...oddsGame('newer-out'), commence_time: '2026-11-17T18:00:00Z' },
    ]);
    setOddsReplay('2026-11-15');
    const replay = await oddsGet(askUrl);
    assert.equal(replay.cached, true);
    assert.equal(replay.savedAt, '2026-11-15T14:00:00.000Z');
    assert.deepEqual(Array.isArray(replay.body) ? replay.body.map((event) => event.id) : [], ['older-in']);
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

test('a replay picks the newest save that still has in-window games', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const olderUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-20T05:00:00Z';
    const newerUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-19T05:00:00Z';
    const askUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
    await writeOdds(dir, olderUrl, '2026-11-15T14:00:00.000Z', [oddsGame('older-in')]);
    await writeOdds(dir, newerUrl, '2026-11-15T16:00:00.000Z', [oddsGame('newer-in')]);
    setOddsReplay('2026-11-15');
    const replay = await oddsGet(askUrl);
    assert.equal(replay.cached, true);
    assert.equal(replay.savedAt, '2026-11-15T16:00:00.000Z');
    assert.deepEqual(Array.isArray(replay.body) ? replay.body.map((event) => event.id) : [], ['newer-in']);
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

test('a replay prefers an older save with games over a newer empty one', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const olderUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-20T05:00:00Z';
    const newerUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-19T05:00:00Z';
    const askUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
    await writeOdds(dir, olderUrl, '2026-11-15T14:00:00.000Z', [oddsGame('older-in')]);
    await writeOdds(dir, newerUrl, '2026-11-15T16:00:00.000Z', []);
    setOddsReplay('2026-11-15');
    const replay = await oddsGet(askUrl);
    assert.equal(replay.cached, true);
    assert.equal(replay.savedAt, '2026-11-15T14:00:00.000Z');
    assert.deepEqual(Array.isArray(replay.body) ? replay.body.map((event) => event.id) : [], ['older-in']);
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

test('a replay window keeps the from edge and drops the to edge', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const savedUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-14T05:00:00Z&commenceTimeTo=2026-11-20T05:00:00Z';
    const askUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
    const at = (id: string, commence_time: string) => ({ ...oddsGame(id), commence_time });
    await writeOdds(dir, savedUrl, '2026-11-15T15:00:00.000Z', [
      at('before-from', '2026-11-15T04:00:00Z'),
      at('at-from', '2026-11-15T05:00:00Z'),
      at('inside', '2026-11-15T18:00:00Z'),
      at('at-to', '2026-11-16T05:00:00Z'),
    ]);
    setOddsReplay('2026-11-15');
    const replay = await oddsGet(askUrl);
    assert.equal(replay.cached, true);
    assert.deepEqual(Array.isArray(replay.body) ? replay.body.map((event) => event.id) : [], ['at-from', 'inside']);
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

test('a replay whose slate filters out entirely is an empty hit, not a miss', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const savedUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-20T05:00:00Z';
    const askUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds?apiKey=secret&regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=2026-11-15T05:00:00Z&commenceTimeTo=2026-11-16T05:00:00Z';
    const day = (id: string, commence_time: string) => ({ ...oddsGame(id), commence_time });
    await writeOdds(dir, savedUrl, '2026-11-15T15:00:00.000Z', [
      day('nov-17', '2026-11-17T18:00:00Z'),
      day('nov-18', '2026-11-18T18:00:00Z'),
    ]);
    setOddsReplay('2026-11-15');
    const replay = await oddsGet(askUrl);
    assert.equal(replay.cached, true);
    assert.equal(replay.savedAt, '2026-11-15T15:00:00.000Z');
    assert.deepEqual(replay.body, []);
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

test('a replay leaves a prop event unchanged', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const propUrl =
      'https://api.the-odds-api.com/v4/sports/icehockey_nhl/events/evt-9/odds?apiKey=secret&regions=us&markets=player_goal_scorer_anytime';
    await writeOdds(dir, propUrl, '2026-11-15T15:00:00.000Z', {
      ...oddsGame('evt-9'),
      commence_time: '2026-11-25T18:00:00Z',
    });
    setOddsReplay('2026-11-15');
    const replay = await oddsGet(propUrl);
    assert.equal(replay.cached, true);
    assert.equal(Array.isArray(replay.body), false);
    assert.equal(replay.body && !Array.isArray(replay.body) ? replay.body.id : null, 'evt-9');
    assert.equal(replay.body && !Array.isArray(replay.body) ? replay.body.commence_time : null, '2026-11-25T18:00:00Z');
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

test('a replay and a cache hit still name the hard-empty books unsupported', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const mlbUrl = 'https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h';
  const savedAt = new Date().toISOString();
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  setOddsReplay(null);
  try {
    const { hash, request } = oddsRequestKey(mlbUrl);
    // A merged MLB save: DraftKings and Caesars do not post this league, so
    // the body carries FanDuel and BetMGM only.
    const mergedEvent = {
      id: 'fd=10,dk=,mgm=6:44037,czr=',
      commence_time: '2026-11-15T18:00:00Z',
      home_team: 'New York Yankees',
      away_team: 'Boston Red Sox',
      bookmakers: [
        {
          key: 'fanduel',
          markets: [{ key: 'h2h', outcomes: [{ name: 'New York Yankees', price: -180 }] }],
        },
        {
          key: 'betmgm',
          markets: [{ key: 'h2h', outcomes: [{ name: 'Boston Red Sox', price: 140 }] }],
        },
      ],
    };
    await writeFile(
      `${dir}/books-${hash}.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: [mergedEvent],
        request,
        source: 'books',
      })}\n`,
    );
    const readsOf = (reads: BookRead[]) =>
      Object.fromEntries(reads.map((read) => [read.book, [read.state, read.reason]]));
    const expectedHealth = (reads: BookRead[]) => {
      const entries = readsOf(reads);
      assert.deepEqual(entries.FanDuel, ['answered', null]);
      assert.deepEqual(entries.BetMGM, ['answered', null]);
      assert.match(entries.DraftKings?.[0] ?? '', /unsupported/);
      assert.equal(entries.DraftKings?.[1], 'DraftKings is not posting this league.');
      assert.match(entries.Caesars?.[0] ?? '', /unsupported/);
      assert.equal(entries.Caesars?.[1], 'Caesars is not posting this league.');
    };
    // The cache hit inside the lifetime.
    process.env.ODDS_SOURCE = 'books';
    const hit = await oddsGet(mlbUrl);
    assert.equal(hit.cached, true);
    expectedHealth(hit.reads ?? []);
    // The odds= replay of the same day.
    setOddsReplay(easternDay(savedAt));
    const replay = await oddsGet(mlbUrl);
    assert.equal(replay.cached, true);
    expectedHealth(replay.reads ?? []);

    // A failed book recovers its sentence, and a hard-empty single source
    // names itself unsupported instead of empty.
    const dkUrl = 'https://api.the-odds-api.com/v4/sports/baseball_mlb/odds?regions=us&markets=h2h,spreads,totals';
    const dkKey = oddsRequestKey(dkUrl);
    const dkSentences = ['DraftKings did not post this league (DraftKings returned 403).'];
    await writeFile(
      `${dir}/books-${dkKey.hash}.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: [],
        request: dkKey.request,
        source: 'books',
        omitted: dkSentences,
      })}\n`,
    );
    await writeFile(
      `${dir}/draftkings-${dkKey.hash}.json`,
      `${JSON.stringify({
        savedAt,
        remaining: null,
        body: [],
        request: dkKey.request,
        source: 'draftkings',
      })}\n`,
    );
    const failedReplay = await oddsGet(dkUrl);
    const failedReads = readsOf(failedReplay.reads ?? []);
    assert.deepEqual(failedReads.DraftKings, [
      'failed',
      'DraftKings did not post this league (DraftKings returned 403).',
    ]);
    assert.deepEqual(failedReads.FanDuel, ['empty', null]);
    process.env.ODDS_SOURCE = 'draftkings';
    const singleReplay = await oddsGet(dkUrl);
    assert.deepEqual(singleReplay.reads ?? [], [
      {
        book: 'DraftKings',
        state: 'unsupported',
        reason: 'DraftKings is not posting this league.',
      },
    ]);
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

test('scrubText replaces a key, a bearer token, and a tailnet address', () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.TYPESAFE_API_KEY;
  process.env.AUTOJEV_URL = 'http://tailnet.example.test/v1';
  process.env.TYPESAFE_API_KEY = 'typesafe-secret-value';
  try {
    const text = scrubText(
      'failed http://tailnet.example.test/v1 key typesafe-secret-value Bearer other-token-value and apiKey=abcd1234 x-bwin-accessid=access-secret client_secret=cognito-secret',
    );
    assert.equal(text.includes('tailnet.example'), false);
    assert.equal(text.includes('typesafe-secret'), false);
    assert.equal(text.includes('other-token-value'), false);
    assert.equal(text.includes('abcd1234'), false);
    assert.equal(text.includes('access-secret'), false);
    assert.equal(text.includes('cognito-secret'), false);
    assert.match(text, /AUTOJEV_URL/);
    assert.match(text, /TYPESAFE_API_KEY/);
    assert.match(text, /Bearer \*\*\*/);
    assert.match(text, /apiKey=\*\*\*/);
    assert.match(text, /x-bwin-accessid=\*\*\*/);
    assert.match(text, /client_secret=\*\*\*/);
  } finally {
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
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

test('mapPool keeps order and limits how many run at once', async () => {
  let active = 0;
  let max = 0;
  const result = await mapPool([1, 2, 3, 4, 5], 2, async (item) => {
    active += 1;
    max = Math.max(max, active);
    await new Promise((resolve) => setTimeout(resolve, 15));
    active -= 1;
    return item * 10;
  });
  assert.deepEqual(result, [10, 20, 30, 40, 50]);
  assert.equal(max, 2);
});

test('upcomingWindow starts at the first game still ahead', async () => {
  const original = globalThis.fetch;
  const now = Date.now();
  const old = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const soon = new Date(now + 2 * 60 * 60 * 1000).toISOString();
  const later = new Date(now + 26 * 60 * 60 * 1000).toISOString();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        week: { number: 12 },
        events: [{ date: old }, { date: soon }, { date: later }],
      }),
      { status: 200 },
    );
  try {
    const window = await upcomingWindow(
      'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
      'NFL',
      undefined,
      (status) => `scoreboard ${status}`,
      {
        tailMs: 4 * 60 * 60 * 1000,
        label: (board) => `NFL week ${board.week?.number}`,
      },
    );
    assert.equal(window.label, 'NFL week 12');
    assert.ok(Math.abs(Date.parse(window.from) - (Date.parse(soon) - 60 * 60 * 1000)) < 2000);
    assert.ok(Math.abs(Date.parse(window.to) - (Date.parse(later) + 4 * 60 * 60 * 1000)) < 2000);
  } finally {
    globalThis.fetch = original;
  }
});

test('a lock older than 12 hours is taken over', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-lock-stale-`);
  try {
    const old = new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString();
    await writeFile(`${dir}/slate.lock`, `${process.pid}\n${old}\n`);
    const release = await acquireRunLock(dir);
    assert.match(await readFile(`${dir}/slate.lock`, 'utf8'), new RegExp(`^${process.pid}\\n`));
    await release();
    const fresh = new Date().toISOString();
    await writeFile(`${dir}/slate.lock`, `${process.pid}\n${fresh}\n`);
    await assert.rejects(acquireRunLock(dir), new RegExp(`pid ${process.pid}`));
  } finally {
    await rm(dir, { recursive: true, force: true });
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

test('mapPool stops starting work after a failure', async () => {
  let started = 0;
  const run = mapPool([0, 1, 2, 3, 4, 5], 2, async (item) => {
    started += 1;
    if (item === 1) throw new Error('fail');
    await new Promise((resolve) => setTimeout(resolve, 40));
    return item;
  });
  await assert.rejects(run, /fail/);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.ok(started <= 3);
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

test('basketball and hockey include the college leagues', () => {
  assert.equal(basketball.kind, 'leagues');
  assert.equal(hockey.kind, 'leagues');
  if (basketball.kind !== 'leagues' || hockey.kind !== 'leagues') return;
  assert.deepEqual(
    basketball.leagues.map((league) => league.label),
    ['NBA', 'NCAA Men', 'NCAA Women'],
  );
  assert.deepEqual(
    hockey.leagues.map((league) => league.label),
    ['NHL', 'NCAA Men', 'NCAA Women'],
  );
  const men = basketball.leagues[1]?.source;
  const women = basketball.leagues[2]?.source;
  assert.equal(men?.oddsKey, 'basketball_ncaab');
  assert.equal(women?.oddsKey, 'basketball_wncaab');
  assert.equal(men?.shortNames, true);
  assert.equal(women?.shortNames, true);
  assert.equal(men?.threeWay, false);
  assert.equal(men?.unit, 'points');
  assert.equal(men?.query, "Which NCAA men's basketball team is very likely to win this game?");
  assert.equal(women?.query, "Which NCAA women's basketball team is very likely to win this game?");
  assert.deepEqual(men?.profile?.markets, women?.profile?.markets);
  assert.equal(men?.profile?.logLabel, 'NCAA Men');
  assert.equal(basketball.leagues[2]?.short, 'Women');
  const hockeyMen = hockey.leagues[1]?.source;
  const hockeyWomen = hockey.leagues[2]?.source;
  assert.equal(hockeyMen?.oddsKey, 'icehockey_ncaah');
  assert.equal(hockeyWomen?.oddsKey, 'icehockey_wncaah');
  assert.equal(hockeyMen?.profile, null);
  assert.equal(hockeyWomen?.profile, null);
  assert.match(hockeyMen?.propsNote ?? '', /college hockey player props/);
  assert.equal(hockeyMen?.unit, 'goals');
  assert.equal(hockeyMen?.shortNames, true);
  assert.equal(hockeyMen?.threeWay, false);
  assert.equal(hockey.leagues[1]?.short, 'Men');
  assert.equal(hockeyMen?.query, "Which NCAA men's hockey team is very likely to win this game?");
});

test('mls is the last soccer league and uses the domestic prop list', () => {
  assert.equal(soccer.kind, 'leagues');
  if (soccer.kind !== 'leagues') return;
  const mls = soccer.leagues.at(-1);
  assert.equal(mls?.label, 'MLS');
  assert.equal(mls?.short, 'MLS');
  assert.equal(mls?.source.oddsKey, 'soccer_usa_mls');
  assert.equal(mls?.source.threeWay, true);
  assert.equal(mls?.source.unit, 'goals');
  assert.equal(mls?.source.shortNames, true);
  assert.equal(mls?.source.query, 'Which team is very likely to win this match?');
  assert.equal(mls?.source.propsNote, '');
  assert.deepEqual(mls?.source.profile?.markets, [
    'player_goal_scorer_anytime',
    'player_shots',
    'player_shots_on_target',
    'player_assists',
    'player_to_receive_card',
  ]);
  assert.equal(mls?.source.profile?.logLabel, 'MLS');
});

test('the soccer league row keeps mls inside the width', () => {
  const labels = ['Premier League', 'Champions League', 'La Liga', 'Serie A', 'Bundesliga', 'Ligue 1', 'MLS'];
  const shorts = ['EPL', 'UCL', 'La Liga', 'Serie A', 'Bund', 'Ligue 1', 'MLS'];
  const pages: ScreenPage[] = [
    {
      label: 'Soccer',
      short: 'Soc',
      children: labels.map((label, index) => ({
        label,
        short: shorts[index],
        children: [
          { label: 'Games', render: () => [''] },
          { label: 'Props', render: () => [''] },
        ],
      })),
    },
  ];
  for (const width of [100, 80, 70]) {
    const lines = headerText(pages, width, [0, labels.length - 1, 0], 'jev', 'FanDuel · DraftKings · BetMGM · Caesars');
    for (const line of lines) assert.ok(line.length <= width, `${width} ${line.length}`);
    assert.match(lines[1] ?? '', /\bMLS\b/);
  }
});

test('nfl, ncaa, and soccer windows start at the first game still ahead', async () => {
  const original = globalThis.fetch;
  const now = Date.now();
  const old = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const soon = new Date(now + 2 * 60 * 60 * 1000).toISOString();
  const later = new Date(now + 26 * 60 * 60 * 1000).toISOString();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        events: [{ date: old }, { date: soon }, { date: later }],
      }),
      { status: 200 },
    );
  try {
    const premier = soccer.kind === 'leagues' ? soccer.leagues[0]?.source : undefined;
    const sources = [nflLeague.source, ncaaLeague.source, premier];
    for (const source of sources) {
      assert.ok(source);
      const window = await source.window(undefined);
      assert.ok(Math.abs(Date.parse(window.from) - (Date.parse(soon) - 60 * 60 * 1000)) < 2000);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test('an unreadable ESPN team list stays empty', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-teams-`);
  const previous = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  globalThis.fetch = async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
  try {
    const resolve = await teamResolver('americanfootball_nfl');
    assert.equal(resolve('Kansas City Chiefs'), 'Kansas City Chiefs');
  } finally {
    globalThis.fetch = original;
    if (previous == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous;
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

test('a bad slate date prints one line', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/parlays.ts', '11/20'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (chunk: Buffer) => {
    err += chunk.toString('utf8');
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('slate date check hung'));
    }, 10_000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (status) => {
      clearTimeout(timer);
      resolve(status);
    });
  });
  assert.equal(code, 1);
  assert.match(err, /Date must be a real YYYY-MM-DD day\./);
  assert.equal(err.includes('at readStartArgs'), false);
});

test('a featured hockey extra can be priced under 0.60', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-extra-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const markets = ['player_goal_scorer_anytime', 'player_total_saves', 'player_power_play_points'];
  const yes = {
    slip: (who: string, price: string) => `Take ${who} anytime goal ${price}`,
    thing: 'anytime goal',
    claim: (player: string, opponent: string, when: string) => `${player} scores against ${opponent} on ${when}.`,
  };
  const profile: PropProfile = {
    sport: 'icehockey_nhl',
    markets,
    core: [
      {
        market: 'player_goal_scorer_anytime',
        label: 'Anytime goal',
        phrase: 'goals',
        stat: 'goals',
        yes,
      },
    ],
    extra: [
      { market: 'player_total_saves', label: 'Saves', phrase: 'saves', stat: 'saves' },
      {
        market: 'player_power_play_points',
        label: 'PP points',
        phrase: 'power-play points',
        stat: 'powerPlayPoints',
      },
    ],
    title: 'NHL props',
    note: 'NHL props.',
    loadRosters: async () => ({
      match: (team, player) => ({
        id: player,
        name: player,
        pos: player.includes('Swayman') ? 'G' : 'C',
        team,
      }),
      failed: [],
    }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({ text: 'no recent games', games: null }),
    realExtra: nhlRealExtra,
    featureExtra: (option, featured) =>
      featured.has(nameKey(option.ref.name)) || (option.ref.pos === 'G' && option.market === 'player_total_saves'),
  };
  const event = (id: string, home: string, away: string, bookmakers: unknown[]) => ({
    id,
    commence_time: '2026-11-21T23:00:00Z',
    home_team: home,
    away_team: away,
    bookmakers,
  });
  const save = async (id: string, body: unknown) => {
    const url = `https://api.the-odds-api.com/v4/sports/icehockey_nhl/events/${id}/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({ savedAt: new Date().toISOString(), remaining: null, body, request })}\n`,
    );
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    await save(
      'bos',
      event('bos', 'Bruins', 'Rangers', [
        {
          key: 'fanduel',
          markets: [
            {
              key: 'player_goal_scorer_anytime',
              outcomes: [{ name: 'Yes', description: 'David Pastrnak', price: -120 }],
            },
            {
              key: 'player_total_saves',
              outcomes: [{ name: 'Over', description: 'Jeremy Swayman', price: 105, point: 24.5 }],
            },
            {
              key: 'player_power_play_points',
              outcomes: [{ name: 'Under', description: 'David Pastrnak', price: -300, point: 0.5 }],
            },
          ],
        },
      ]),
    );
    await save(
      'nyi',
      event('nyi', 'Islanders', 'Rangers', [
        {
          key: 'fanduel',
          markets: [
            {
              key: 'player_power_play_points',
              outcomes: [{ name: 'Under', description: 'Chris Kreider', price: -300, point: 0.5 }],
            },
          ],
        },
      ]),
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: 'bos',
          home: 'Bruins',
          away: 'Rangers',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.6,
          awayImplied: 0.4,
        },
        {
          eventId: 'nyi',
          home: 'Islanders',
          away: 'Rangers',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.55,
          awayImplied: 0.45,
        },
      ],
      profile,
    );
    const board = await loaded.finish([]);
    const rows = board.groups.flat();
    const saves = rows.find((row) => row[3]?.includes('Saves'));
    assert.equal(saves?.[1], 'Sat Nov 21, 6:00 PM');
    assert.equal(saves?.[2], 'Jeremy Swayman');
    assert.match(saves?.[3] ?? '', /over 24\.5/);
    assert.ok(rows.some((row) => row[6]?.includes('No featured player had a usable extra for the Rangers.')));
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

test('a supported prop under 0.80 says Lean', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-lean-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const markets = ['player_anytime_td'];
  const profile: PropProfile = {
    sport: 'americanfootball_nfl',
    markets,
    core: [
      {
        market: 'player_anytime_td',
        label: 'Anytime TD',
        phrase: 'rushing or receiving touchdowns',
        stat: 'touchdowns',
        yes: {
          slip: (who, price) => `Take ${who} anytime TD ${price}`,
          thing: 'anytime touchdown',
          claim: (player, opponent, when) => `${player} scores a touchdown against ${opponent} on ${when}.`,
        },
      },
    ],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({
      match: (team, player) => ({ id: player, name: player, pos: 'QB', team }),
      failed: [],
    }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({ text: 'no recent games', games: null }),
    realExtra: () => false,
    featureExtra: () => false,
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/kc/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request,
        body: {
          id: 'kc',
          commence_time: '2026-11-21T23:00:00Z',
          home_team: 'Chiefs',
          away_team: 'Bills',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Patrick Mahomes', price: -150 }],
                },
              ],
            },
          ],
        },
      })}\n`,
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: 'kc',
          home: 'Chiefs',
          away: 'Bills',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.7,
          awayImplied: 0.3,
        },
      ],
      profile,
    );
    const id = loaded.claims[0]?.id ?? '';
    const board = await loaded.finish([{ id, verdict: 'supported', confidence: 0.7, status: 'review' }]);
    const slip = board.groups.flat().find((row) => row[2] === 'Patrick Mahomes')?.[5] ?? '';
    assert.match(slip, /^Lean /);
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

test('priced prop decisions keep the full composite event id (E1)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-e1-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const composite = 'fd=10,dk=20,mgm=6:44037,czr=';
  const markets = ['player_anytime_td', 'player_passing_yards'];
  const profile: PropProfile = {
    sport: 'americanfootball_nfl',
    markets,
    core: [
      {
        market: 'player_anytime_td',
        label: 'Anytime TD',
        phrase: 'rushing or receiving touchdowns',
        stat: 'touchdowns',
        yes: {
          slip: (who, price) => `Take ${who} anytime TD ${price}`,
          thing: 'anytime touchdown',
          claim: (player, opponent, when) => `${player} scores a touchdown against ${opponent} on ${when}.`,
        },
      },
      {
        market: 'player_passing_yards',
        label: 'Passing yards',
        phrase: 'passing yards',
        stat: 'passingYards',
      },
    ],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({
      match: (team, player) =>
        team === 'Chiefs' && player === 'Patrick Mahomes' ? { id: player, name: player, pos: 'QB', team } : null,
      failed: [],
    }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({ text: 'no recent games', games: null }),
    realExtra: () => false,
    featureExtra: () => false,
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/${composite}/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request,
        body: {
          id: composite,
          commence_time: '2026-11-21T23:00:00Z',
          home_team: 'Chiefs',
          away_team: 'Bills',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Patrick Mahomes', price: -150 }],
                },
                {
                  key: 'player_passing_yards',
                  outcomes: [
                    { name: 'Over', description: 'Patrick Mahomes', price: -110, point: 250.5 },
                    { name: 'Under', description: 'Patrick Mahomes', price: -110, point: 250.5 },
                  ],
                },
              ],
            },
          ],
        },
      })}\n`,
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: composite,
          home: 'Chiefs',
          away: 'Bills',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.7,
          awayImplied: 0.3,
        },
      ],
      profile,
    );
    const checks = loaded.claims.map((claim) => {
      if (claim.id.endsWith(':under'))
        return {
          id: claim.id,
          verdict: 'supported' as const,
          confidence: 0.9,
          status: 'ready' as const,
          probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
        };
      if (claim.id.endsWith(':over'))
        return {
          id: claim.id,
          verdict: 'supported' as const,
          confidence: 0.5,
          status: 'review' as const,
          probabilities: { supported: 0.5, contradicted: 0.3, unsupported: 0.2 },
        };
      return {
        id: claim.id,
        verdict: 'supported' as const,
        confidence: 0.9,
        status: 'ready' as const,
        probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
      };
    });
    const board = await loaded.finish(checks);
    const decisions = board.decisions ?? [];
    const single = decisions.find((row) => row.player === 'Patrick Mahomes' && row.side === 'Yes');
    const yardUnder = decisions.find((row) => row.player === 'Patrick Mahomes' && row.side === 'Under');
    assert.ok(single);
    assert.ok(yardUnder);
    assert.equal(single?.eventId, composite);
    assert.equal(yardUnder?.eventId, composite);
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

test('a prop decision chosen probability follows the verdict (E2)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-e2-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const markets = ['player_anytime_td'];
  const profile: PropProfile = {
    sport: 'americanfootball_nfl',
    markets,
    core: [
      {
        market: 'player_anytime_td',
        label: 'Anytime TD',
        phrase: 'rushing or receiving touchdowns',
        stat: 'touchdowns',
        yes: {
          slip: (who, price) => `Take ${who} anytime TD ${price}`,
          thing: 'anytime touchdown',
          claim: (player, opponent, when) => `${player} scores a touchdown against ${opponent} on ${when}.`,
        },
      },
    ],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({
      match: (team, player) => ({ id: player, name: player, pos: 'QB', team }),
      failed: [],
    }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({ text: 'no recent games', games: null }),
    realExtra: () => false,
    featureExtra: () => false,
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/e2kc/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request,
        body: {
          id: 'e2kc',
          commence_time: '2026-11-21T23:00:00Z',
          home_team: 'Chiefs',
          away_team: 'Bills',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Patrick Mahomes', price: -150 }],
                },
              ],
            },
          ],
        },
      })}\n`,
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: 'e2kc',
          home: 'Chiefs',
          away: 'Bills',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.7,
          awayImplied: 0.3,
        },
      ],
      profile,
    );
    const id = loaded.claims[0]?.id ?? '';
    const contradicted = await loaded.finish([
      {
        id,
        verdict: 'contradicted',
        confidence: 0.55,
        status: 'review',
        probabilities: { supported: 0.05, contradicted: 0.85, unsupported: 0.1 },
      },
    ]);
    const contradictedRow = (contradicted.decisions ?? []).find((row) => row.player === 'Patrick Mahomes');
    assert.equal(contradictedRow?.verdict, 'contradicted');
    assert.equal(contradictedRow?.chosenProbability, 0.85);
    assert.deepEqual(contradictedRow?.probabilities, {
      supported: 0.05,
      contradicted: 0.85,
      unsupported: 0.1,
    });
    const unsupported = await loaded.finish([
      {
        id,
        verdict: 'unsupported',
        confidence: 0.55,
        status: 'review',
        probabilities: { supported: 0.05, contradicted: 0.1, unsupported: 0.71 },
      },
    ]);
    const unsupportedRow = (unsupported.decisions ?? []).find((row) => row.player === 'Patrick Mahomes');
    assert.equal(unsupportedRow?.verdict, 'unsupported');
    assert.equal(unsupportedRow?.chosenProbability, 0.71);
    const fallback = await loaded.finish([{ id, verdict: 'supported', confidence: 0.77, status: 'review' }]);
    const fallbackRow = (fallback.decisions ?? []).find((row) => row.player === 'Patrick Mahomes');
    assert.equal(fallbackRow?.chosenProbability, 0.77);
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

test('a prop take with fewer than 3 logged games becomes a lean and keeps the verify confidence', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-sample-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const markets = ['player_anytime_td'];
  const profile = (games: number): PropProfile => ({
    sport: 'americanfootball_nfl',
    markets,
    core: [
      {
        market: 'player_anytime_td',
        label: 'Anytime TD',
        phrase: 'rushing or receiving touchdowns',
        stat: 'touchdowns',
        yes: {
          slip: (who, price) => `Take ${who} anytime TD ${price}`,
          thing: 'anytime touchdown',
          claim: (player, opponent, when) => `${player} scores a touchdown against ${opponent} on ${when}.`,
        },
      },
    ],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({
      match: (team, player) => ({ id: player, name: player, pos: 'QB', team }),
      failed: [],
    }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({ text: `Last ${games} games.`, games }),
    realExtra: () => false,
    featureExtra: () => false,
  });
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  const load = async (games: number) => {
    const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/kc/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request,
        body: {
          id: 'kc',
          commence_time: '2026-11-21T23:00:00Z',
          home_team: 'Chiefs',
          away_team: 'Bills',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Patrick Mahomes', price: -150 }],
                },
              ],
            },
          ],
        },
      })}\n`,
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: 'kc',
          home: 'Chiefs',
          away: 'Bills',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.7,
          awayImplied: 0.3,
        },
      ],
      profile(games),
    );
    const id = loaded.claims[0]?.id ?? '';
    return loaded.finish([{ id, verdict: 'supported', confidence: 0.97, status: 'ready' }]);
  };
  try {
    const thin = await load(1);
    const thinRow = thin.decisions?.[0];
    assert.equal(thinRow?.action, 'lean');
    assert.equal(thinRow?.confidence, 0.97);
    assert.equal(thinRow?.verdict, 'supported');
    assert.match(thinRow?.actionLabel ?? '', /^Lean /);
    assert.match(thinRow?.slip ?? '', /^Lean /);
    assert.match(thinRow?.eligibility ?? '', /Only 1 prior game in the ESPN log/);
    assert.match(thinRow?.eligibility ?? '', /at least 3/);
    const full = await load(5);
    const fullRow = full.decisions?.[0];
    assert.equal(fullRow?.action, 'take');
    assert.equal(fullRow?.confidence, 0.97);
    assert.match(fullRow?.actionLabel ?? '', /^Take /);
    assert.equal((fullRow?.eligibility ?? '').includes('prior game'), false);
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

test('a prop row falls through the books when the first book has no usable line (R06)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r06-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const markets = ['player_anytime_td'];
  const profile: PropProfile = {
    sport: 'americanfootball_nfl',
    markets,
    core: [
      {
        market: 'player_anytime_td',
        label: 'Anytime TD',
        phrase: 'rushing or receiving touchdowns',
        stat: 'touchdowns',
        yes: {
          slip: (who, price) => `Take ${who} anytime TD ${price}`,
          thing: 'anytime touchdown',
          claim: (player, opponent, when) => `${player} scores a touchdown against ${opponent} on ${when}.`,
        },
      },
    ],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({
      match: (_team, player) =>
        player === 'Patrick Mahomes' ? { id: player, name: player, pos: 'QB', team: _team } : null,
      failed: [],
    }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({ text: 'no recent games', games: null }),
    realExtra: () => false,
    featureExtra: () => false,
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/r06/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const { hash, request } = oddsRequestKey(url);
    const fixtureSavedAt = new Date().toISOString();
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt: fixtureSavedAt,
        remaining: null,
        request,
        body: {
          id: 'r06',
          commence_time: '2026-11-21T23:00:00Z',
          home_team: 'Chiefs',
          away_team: 'Bills',
          bookmakers: [
            // FanDuel posted the market, but its player is not on this roster.
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Travis Kelce', price: -120 }],
                },
              ],
            },
            // DraftKings is the first book whose line matches, so it wins (R06).
            {
              key: 'draftkings',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Patrick Mahomes', price: -150 }],
                },
              ],
            },
          ],
        },
      })}\n`,
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: 'r06',
          home: 'Chiefs',
          away: 'Bills',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.7,
          awayImplied: 0.3,
        },
      ],
      profile,
    );
    const id = loaded.claims[0]?.id ?? '';
    const board = await loaded.finish([{ id, verdict: 'supported', confidence: 0.9, status: 'ready' }]);
    const decision = board.decisions?.find((row) => row.player === 'Patrick Mahomes');
    assert.ok(decision);
    // The matched book is DraftKings, not the first book that posted anything.
    assert.equal(decision.book, 'DraftKings');
    assert.match(decision.slip, /^Take Mahomes anytime TD -150$/);
    // The tab keeps its own coverage: both books answered with prices (R15).
    assert.ok(board.sourceCoverage?.answered.includes('FanDuel'));
    assert.ok(board.sourceCoverage?.answered.includes('DraftKings'));
    // The fixture is a cache save, so the tab carries its savedAt and cached (E7).
    assert.equal(board.oddsAt, fixtureSavedAt);
    assert.equal(board.cached, true);

    // A market posted by every book that matched nobody is a player-unmatched
    // row, not a nothing-posted row (R06).
    const urlB = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/r06b/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const keyB = oddsRequestKey(urlB);
    await writeFile(
      `${dir}/${keyB.hash}.json`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request: keyB.request,
        body: {
          id: 'r06b',
          commence_time: '2026-11-21T23:00:00Z',
          home_team: 'Chiefs',
          away_team: 'Bills',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Travis Kelce', price: -120 }],
                },
              ],
            },
          ],
        },
      })}\n`,
    );
    const unmatched = await loadPropBoard(
      [
        {
          eventId: 'r06b',
          home: 'Chiefs',
          away: 'Bills',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.7,
          awayImplied: 0.3,
        },
      ],
      { ...profile, loadRosters: async () => ({ match: () => null, failed: [] }) },
    );
    const missed = await unmatched.finish([]);
    const text = missed.groups.flat().flat().join(' ');
    assert.match(text, /A .*line was posted, but no posted player matched/);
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

test('a saved file with an unreadable decision row fails with a clear invalid-saved-slate error (R13)', () => {
  const decision = {
    id: 'a:Team',
    eventId: 'a',
    market: 'moneyline',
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
    action: 'take',
    actionLabel: 'Ready 0.90',
    slip: 'Take Team -200',
    comment: 'c',
    relevance: 0.9,
    verdict: 'supported',
    confidence: 0.9,
    eligibility: 'e',
    evidenceHash: 'aaaa1111',
    warning: null,
  };
  const good = loadSavedSlate({
    savedAt: '2026-12-03T20:00:00.000Z',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: [decision] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  });
  assert.equal(good.ok, true);
  const bad = loadSavedSlate({
    savedAt: '2026-12-03T20:00:00.000Z',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: [{ ...decision, confidence: 'high' }] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.match(bad.message, /Invalid saved slate/);
  const badProbability = loadSavedSlate({
    savedAt: '2026-12-03T20:00:00.000Z',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: {
              title: 'NFL',
              groups: [],
              decisions: [{ ...decision, probabilities: { supported: 'x' } }],
            },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  });
  assert.equal(badProbability.ok, false);
});

test('npm run view fails with a clear invalid-saved-slate error, not No saved slate (R13)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-view-`);
  try {
    const bad = `${dir}/bad.json`;
    await writeFile(bad, '{"savedAt":"2026-12-03T20:00:00.000Z","groups":"broken"}');
    await assert.rejects(
      readSavedSlateFile(bad),
      /Invalid saved slate at .*: Invalid saved slate: the game rows are unreadable/,
    );
    const junk = `${dir}/junk.json`;
    await writeFile(junk, '{not json');
    await assert.rejects(readSavedSlateFile(junk), /Invalid saved slate at .*: the file is not valid JSON/);
    await assert.rejects(readSavedSlateFile(`${dir}/absent.json`), /No saved slate at/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a failed roster or injury read never reads clean in the props rows (R02)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r02-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousCache = process.env.ODDS_CACHE;
  const markets = ['player_anytime_td'];
  const yes = {
    slip: (who: string, price: string) => `Take ${who} anytime TD ${price}`,
    thing: 'anytime touchdown',
    claim: (player: string, opponent: string, when: string) =>
      `${player} scores a touchdown against ${opponent} on ${when}.`,
  };
  const profile: PropProfile = {
    sport: 'americanfootball_nfl',
    markets,
    core: [
      {
        market: 'player_anytime_td',
        label: 'Anytime TD',
        phrase: 'touchdowns',
        stat: 'touchdowns',
        yes,
      },
    ],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({
      match: (team, player) => (team === 'Broken Club' ? { id: player, name: player, pos: 'QB', team } : null),
      failed: ['Away Club'],
    }),
    injuryFor: async () => ({
      state: 'unavailable',
      text: null,
      reason: 'ESPN /injuries returned 503',
    }),
    recentStat: async () => () => ({ text: 'no recent games', games: null }),
    realExtra: () => false,
    featureExtra: () => false,
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  try {
    const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/r02/odds?regions=us&oddsFormat=american&markets=${markets.join(',')}`;
    const { hash, request } = oddsRequestKey(url);
    await writeFile(
      `${dir}/${hash}.json`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request,
        body: {
          id: 'r02',
          commence_time: '2026-11-21T23:00:00Z',
          home_team: 'Broken Club',
          away_team: 'Away Club',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'player_anytime_td',
                  outcomes: [{ name: 'Yes', description: 'Patrick Mahomes', price: -150 }],
                },
              ],
            },
          ],
        },
      })}\n`,
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: 'r02',
          home: 'Broken Club',
          away: 'Away Club',
          commence: '2026-11-21T23:00:00Z',
          homeImplied: 0.6,
          awayImplied: 0.4,
        },
      ],
      profile,
    );
    const board = await loaded.finish([]);
    const rows = board.groups.flat();
    // The failed roster read is not a claim that the book posted no player.
    assert.ok(rows.some((row) => row[6]?.includes('roster was unavailable on ESPN')));
    assert.equal(
      rows.some((row) => row[6]?.includes('No line was posted')),
      false,
    );
    // The prop decision carries the injury warning instead of a clean bill of health.
    const decisions = board.decisions ?? [];
    for (const decision of decisions) {
      if (decision.action !== 'no-line') {
        assert.equal(decision.slip.includes('is not listed Out, Doubtful'), false);
      }
    }
    assert.ok(
      decisions.some((decision) =>
        decision.warning?.includes('Injury report unavailable (ESPN /injuries returned 503)'),
      ),
    );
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

test('historical evidence stops at the kickoff: a Nov 21 result never reaches a Nov 15 event (R03)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r03-`);
  const previousCache = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  try {
    const kickoff = Date.parse('2026-11-15T18:00:00Z');
    const gamelog = 'https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/r03/gamelog';
    const body = {
      names: ['rushingYards'],
      seasonTypes: [
        {
          displayName: '2026 Regular Season',
          categories: [
            {
              events: [
                { eventId: '1', stats: ['80'] },
                { eventId: '2', stats: ['150'] },
                { eventId: '3', stats: ['99'] },
              ],
            },
          ],
        },
      ],
      events: {
        1: { gameDate: '2026-11-08T18:00:00Z' },
        2: { gameDate: '2026-11-21T18:00:00Z' },
        3: { gameDate: '2026-11-15T18:00:00Z' },
      },
    };
    await writeEspnCache(gamelog, body);
    const players = createPlayers({
      rosterBase: 'https://stub/r03',
      gamelogBase: 'https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes',
      teamPath: async () => 'r03',
      seasonLabel: '2026 regular-season',
    });
    const player = { id: 'r03', name: 'Test Player', pos: 'RB', team: 'Test Club' };
    const line = await players.recentStat(player, 'rushingYards', 'rushing yards', kickoff);
    // The Nov 8 row is the only history: Nov 15 (the kickoff itself) and Nov 21 are out.
    assert.match(line('over', 50).text, /1 of 1 over 50/);
    assert.equal(line('over', 50).games, 1);
    assert.match(line('over', 50).text, /oldest first: 80 rushing yards \(average 80\.0/);
    // No cutoff keeps the old whole-season read.
    const uncapped = await players.recentStat(player, 'rushingYards', 'rushing yards');
    assert.match(uncapped('over', 50).text, /3 of 3 over 50/);

    // A schedule game after the kickoff does not count toward the record either.
    const scheduleUrl = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/kc/schedule';
    const game = (id: string, date: string, ours: number, theirs: number) => ({
      date,
      seasonType: { type: 2 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            {
              homeAway: 'home',
              team: { abbreviation: 'KC', id: '1' },
              score: String(ours),
              winner: ours > theirs,
            },
            {
              homeAway: 'away',
              team: { abbreviation: 'OPP', id: '9' },
              score: String(theirs),
              winner: theirs > ours,
            },
          ],
        },
      ],
    });
    const schedule = {
      events: [
        game('1', '2026-11-08T18:00:00Z', 30, 10),
        game('2', '2026-11-21T18:00:00Z', 3, 45),
        game('3', '2026-11-15T18:00:00Z', 0, 0),
      ],
    };
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/schedule')) return new Response(JSON.stringify(schedule));
      if (url.includes('/teams')) {
        return new Response(
          JSON.stringify({
            sports: [
              {
                leagues: [
                  {
                    teams: [
                      {
                        team: {
                          displayName: 'Kansas City Chiefs',
                          abbreviation: 'KC',
                          id: '1',
                          shortDisplayName: 'Chiefs',
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          }),
        );
      }
      if (url.includes('/injuries')) return new Response(JSON.stringify({ injuries: [] }));
      throw new Error(`unexpected ${url}`);
    };
    const evidence = createEvidence('https://example.test/r03', NFL_EVIDENCE);
    const brief = await evidence.getBrief({
      team: 'Kansas City Chiefs',
      opponent: 'Buffalo Bills',
      home: true,
      commence: '2026-11-15T18:00:00Z',
    });
    // Only the Nov 8 win counts: 1-0, not 1-1-1, and the tied kickoff game is out.
    assert.match(brief.text, /1-0/);
    assert.equal(brief.text.includes('1-1-1'), false);
    // The kickoff is in the past, so injury evidence is labeled as not captured.
    assert.match(brief.text, /Historical injury evidence was not captured/);
  } finally {
    globalThis.fetch = original;
    if (previousCache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('gamelogs combine categories by game, keep derived stats honest, and name the payload season (R23)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r23-`);
  const previousCache = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  try {
    const gamelog = 'https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/r23/gamelog';
    // Stat header order: rush TD, receiving TD, passing TD, yellow, red,
    // power-play goals, power-play assists, hits, doubles, triples, home runs,
    // saves. Two categories hold the same game: the first is a short split,
    // and the second carries the full stat count.
    const stats = (values: string[]) => ({ eventId: '10', stats: values });
    const full = ['1', '-', '3', '0', '0', '1', '1', '2', '1', '0', '1', '28'];
    const body = {
      names: [
        'rushingTouchdowns',
        'receivingTouchdowns',
        'passingTouchdowns',
        'yellowCards',
        'redCards',
        'powerPlayGoals',
        'powerPlayAssists',
        'hits',
        'doubles',
        'triples',
        'homeRuns',
        'saves',
      ],
      seasonTypes: [
        {
          displayName: '2026 Regular Season',
          categories: [
            { events: [stats(['9'])] },
            {
              events: [
                stats(full),
                {
                  eventId: '11',
                  stats: ['0', '0', '0', '1', '0', '0', '0', '0', '0', '0', '0', '0'],
                },
                {
                  eventId: '12',
                  stats: ['0', '0', '0', '0', '0', '1', '1', '0', '0', '0', '0', '0'],
                },
                // A passer's three passing touchdowns are not game scores here:
                // both rush and receiving are absent, so the row has no value.
                {
                  eventId: '13',
                  stats: ['-', '-', '3', '0', '0', '0', '0', '0', '0', '0', '0', '0'],
                },
              ],
            },
          ],
        },
      ],
      events: {
        10: { gameDate: '2026-11-08T18:00:00Z' },
        11: { gameDate: '2026-11-10T18:00:00Z' },
        12: { gameDate: '2026-11-12T18:00:00Z' },
        13: { gameDate: '2026-11-13T18:00:00Z' },
      },
    };
    await writeEspnCache(gamelog, body);
    const players = createPlayers({
      rosterBase: 'https://stub/r23',
      gamelogBase: 'https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes',
      teamPath: async () => 'r23',
      seasonLabel: '2026 regular-season',
    });
    const player = { id: 'r23', name: 'Test Player', pos: 'RB', team: 'Test Club' };
    const kickoff = Date.parse('2026-11-15T18:00:00Z');
    // The short split is dropped and the full row for the same event id wins.
    // Rush 1 plus receiving absent is one touchdown. Passing touchdowns never
    // count for the passer, so the passer-only game is absent, not zero: the
    // sample has three games, not four.
    const touchdowns = await players.recentStat(player, 'touchdowns', 'touchdowns', kickoff);
    assert.match(
      touchdowns('yes', null).text,
      /Last 3 2026 Regular Season games, oldest first: 1, 0, 0 touchdowns \(average 0\.3, 1 of 3 with a score\)/,
    );
    assert.equal(touchdowns('yes', null).text.includes('4 2026'), false);
    const bases = await players.recentStat(player, 'totalBases', 'total bases', kickoff);
    assert.match(
      bases('over', 5).text,
      /Last 4 2026 Regular Season games, oldest first: 6, 0, 0, 0 total bases \(average 1\.5, 1 of 4 over 5\)/,
    );
    const cards = await players.recentStat(player, 'cards', 'cards', kickoff);
    assert.match(
      cards('yes', null).text,
      /Last 4 2026 Regular Season games, oldest first: 0, 1, 0, 0 cards \(average 0\.3, 1 of 4 with a card\)/,
    );
    const powerPlay = await players.recentStat(player, 'powerPlayPoints', 'power-play points', kickoff);
    assert.match(
      powerPlay('over', 1).text,
      /Last 4 2026 Regular Season games, oldest first: 2, 0, 2, 0 power-play points \(average 1\.0, 2 of 4 over 1\)/,
    );
    const saves = await players.recentStat(player, 'saves', 'saves', kickoff);
    assert.match(
      saves('under', 30).text,
      /Last 4 2026 Regular Season games, oldest first: 28, 0, 0, 0 saves \(average 7\.0, 4 of 4 under 30\)/,
    );
  } finally {
    globalThis.fetch = original;
    if (previousCache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a second run in one process rechecks expired injuries and prior failures (R04)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r04-`);
  const previousCache = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  let injuriesStatus = 500;
  let injuriesCalls = 0;
  const playerRow = (name: string, status: string) => ({
    athlete: { displayName: name, position: { abbreviation: 'QB' } },
    status,
    details: { type: 'Ankle' },
  });
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/schedule')) return new Response(JSON.stringify({ events: [] }));
    if (url.includes('/injuries')) {
      injuriesCalls += 1;
      if (injuriesStatus !== 200) return new Response('no', { status: injuriesStatus });
      return new Response(
        JSON.stringify({
          injuries: [
            {
              displayName: 'Kansas City Chiefs',
              injuries: [playerRow('Patrick Mahomes', 'Questionable')],
            },
          ],
        }),
      );
    }
    if (url.includes('/teams')) {
      return new Response(
        JSON.stringify({
          sports: [
            {
              leagues: [
                {
                  teams: [
                    {
                      team: {
                        displayName: 'Kansas City Chiefs',
                        abbreviation: 'KC',
                        id: '1',
                        shortDisplayName: 'Chiefs',
                      },
                    },
                  ],
                },
              ],
            },
          ],
        }),
      );
    }
    throw new Error(`unexpected ${url}`);
  };
  const kickoff = Date.now() + 24 * 60 * 60 * 1000;
  try {
    const base = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl-r04';
    const evidence = createEvidence(base, NFL_EVIDENCE);
    const brief = {
      team: 'Kansas City Chiefs',
      opponent: 'Buffalo Bills',
      home: true,
      commence: new Date(kickoff).toISOString(),
    };
    // Run one: the injury read fails and the brief says so.
    const failed = await evidence.getBrief(brief);
    assert.match(failed.pick.injury, /injury report unavailable/);
    assert.equal(injuriesCalls, 1);
    // A second run in the same process: the memoized failed read is gone, so
    // the run rechecks and recovers.
    resetEvidenceCaches();
    injuriesStatus = 200;
    const recovered = await evidence.getBrief(brief);
    assert.match(recovered.pick.injury, /uestionable/i);
    assert.equal(injuriesCalls, 2);
    // A third run reuses the still-fresh disk entry instead of refetching.
    resetEvidenceCaches();
    const reused = await evidence.getBrief(brief);
    assert.match(reused.pick.injury, /uestionable/i);
    assert.equal(injuriesCalls, 2);
    // After the injury TTL passes, a new run rechecks the network: backdate
    // the stored entry just past the three-hour injury TTL.
    const injuriesUrl = `${base}/injuries`;
    const saved = Date.now() - ESPN_INJURY_HOURS * 3_600_000 - 1;
    await writeEspnCache(injuriesUrl, { injuries: [] }, new Date(saved).toISOString());
    resetEvidenceCaches();
    injuriesStatus = 500;
    const refetched = await evidence.getBrief(brief);
    assert.equal(injuriesCalls, 3);
    assert.match(refetched.pick.injury, /injury report unavailable/);
  } finally {
    globalThis.fetch = original;
    if (previousCache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('player, FotMob, and F1 memoization reset with the run (R04)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r04b-`);
  const previousCache = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  try {
    // Players: a failed roster memoized in run one is retried in run two.
    const players = createPlayers({
      rosterBase: 'https://stub/r04-roster',
      gamelogBase: 'https://stub/r04-log',
      teamPath: async () => 'kc',
      seasonLabel: '2026',
    });
    let rosterStatus = 500;
    let rosterCalls = 0;
    globalThis.fetch = async () => {
      rosterCalls += 1;
      if (rosterStatus !== 200) return new Response('no', { status: rosterStatus });
      return new Response(
        JSON.stringify({
          athletes: [{ items: [{ displayName: 'Test Player', id: '9', position: { abbreviation: 'QB' } }] }],
        }),
      );
    };
    const roster = await players.loadRosters(['Kansas City Chiefs']);
    assert.deepEqual(roster.failed, ['Kansas City Chiefs']);
    resetEvidenceCaches();
    rosterStatus = 200;
    const again = await players.loadRosters(['Kansas City Chiefs']);
    assert.equal(again.failed.length, 0);
    assert.equal(rosterCalls, 2);
    // The gamelog read goes through the same memoization: a first fetch here,
    // and the stub counts every ESPN call, so this is call 3.
    const line = await players.recentStat(
      { id: 'x', name: 'P', pos: 'QB', team: 'T' },
      'rushingYards',
      'rushing yards',
    );
    assert.equal(typeof line, 'function');
    assert.equal(rosterCalls, 3);
    resetEvidenceCaches();
  } finally {
    globalThis.fetch = original;
    if (previousCache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('alias spellings, swapped sides, and dates keep one canonical event identity (R07)', () => {
  const game = (id: string, home: string, away: string, time: string, book: string) => ({
    id,
    commence_time: time,
    home_team: home,
    away_team: away,
    bookmakers: [
      {
        key: book,
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: home, price: -150 },
              { name: away, price: 130 },
            ],
          },
        ],
      },
    ],
  });
  const wednesday = '2026-11-18T01:00:00Z';
  const saturday = '2026-11-21T01:00:00Z';
  // One game spelled two ways merges into one event that keeps both books.
  const aliases = mergeBookEvents([
    {
      source: 'fanduel',
      events: [game('fd1', 'LA Clippers', 'Sacramento Kings', wednesday, 'fanduel')],
    },
    {
      source: 'draftkings',
      events: [game('dk1', 'Los Angeles Clippers', 'Sacramento Kings', wednesday, 'draftkings')],
    },
  ]);
  assert.equal(aliases.length, 1);
  assert.deepEqual(aliases[0]?.bookmakers.map((book) => book.key).sort(), ['draftkings', 'fanduel']);
  // Swapped home/away ordering is still the same event.
  const swapped = mergeBookEvents([
    {
      source: 'fanduel',
      events: [game('fd2', 'Sacramento Kings', 'LA Clippers', wednesday, 'fanduel')],
    },
    {
      source: 'draftkings',
      events: [game('dk2', 'Los Angeles Clippers', 'Sacramento Kings', wednesday, 'draftkings')],
    },
  ]);
  assert.equal(swapped.length, 1);
  // The same two teams on two dates are two events, never one bucket.
  const twoDays = mergeBookEvents([
    {
      source: 'fanduel',
      events: [game('fd3', 'LA Clippers', 'Sacramento Kings', wednesday, 'fanduel')],
    },
    {
      source: 'draftkings',
      events: [game('dk3', 'Los Angeles Clippers', 'Sacramento Kings', saturday, 'draftkings')],
    },
  ]);
  assert.equal(twoDays.length, 2);
  // The identity is order-independent and alias-folded.
  assert.equal(
    eventKeyOf('basketball_nba', {
      home_team: 'LA Clippers',
      away_team: 'Sacramento Kings',
      commence_time: wednesday,
    }),
    eventKeyOf('basketball_nba', {
      home_team: 'Sacramento Kings',
      away_team: 'Los Angeles Clippers',
      commence_time: wednesday,
    }),
  );
  assert.notEqual(
    eventKeyOf('basketball_nba', {
      home_team: 'LA Clippers',
      away_team: 'Sacramento Kings',
      commence_time: wednesday,
    }),
    eventKeyOf('basketball_nhl', {
      home_team: 'LA Clippers',
      away_team: 'Sacramento Kings',
      commence_time: wednesday,
    }),
  );
});

test('domain values are validated, not only object shape (R08)', () => {
  const book = (outcomes: unknown[]) => [
    {
      key: 'fanduel',
      markets: [{ key: 'h2h', outcomes }],
    },
  ];
  // A price of 0, a magnitude under 100, or a non-finite price reads as a
  // near-certain win, so the body is corrupt.
  for (const price of [0, 1, -1, 50, -99, Number.POSITIVE_INFINITY, Number.NaN]) {
    assert.throws(() => parseOddsBody([oddsGame('bad-price', book([{ name: 'Home', price }]))]), /unexpected payload/);
  }
  // A kickoff that is not a real instant poisons every window check.
  const badTime = oddsGame('bad-time');
  (badTime as { commence_time: string }).commence_time = 'not-a-date';
  assert.throws(() => parseOddsBody([badTime]), /unexpected payload/);
  // A duplicated home outcome and a spread paired with itself are corrupt.
  assert.throws(
    () =>
      parseOddsBody([
        oddsGame(
          'dup-home',
          book([
            { name: 'Home', price: -150 },
            { name: 'Home', price: 130 },
          ]),
        ),
      ]),
    /unexpected payload/,
  );
  assert.throws(
    () =>
      parseOddsBody([
        oddsGame('self-spread', [
          {
            key: 'fanduel',
            markets: [
              {
                key: 'spreads',
                outcomes: [
                  { name: 'Home', price: -110, point: -6.5 },
                  { name: 'Home', price: -110, point: 6.5 },
                ],
              },
            ],
          },
        ]),
      ]),
    /unexpected payload/,
  );
  // Alternate lines live in separate market rows and stay valid.
  assert.doesNotThrow(() =>
    parseOddsBody([
      oddsGame('alternates', [
        {
          key: 'fanduel',
          markets: [
            {
              key: 'player_points',
              outcomes: [{ name: 'Over', description: 'A Player', price: -110, point: 20.5 }],
            },
            {
              key: 'player_points',
              outcomes: [{ name: 'Over', description: 'A Player', price: 120, point: 22.5 }],
            },
          ],
        },
      ]),
    ]),
  );
});

test('americanPrice drops prices below the American floor (R08)', async () => {
  const { americanPrice } = await import('../odds/http.js');
  assert.equal(americanPrice(0), null);
  assert.equal(americanPrice(50), null);
  assert.equal(americanPrice(-30), null);
  assert.equal(americanPrice('EVEN'), null);
  assert.equal(americanPrice(-110), -110);
  assert.equal(americanPrice(100), 100);
  assert.equal(americanPrice('+105'), 105);
  assert.equal(americanPrice('\u2212150'), -150);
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
