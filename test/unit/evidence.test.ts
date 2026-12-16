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
