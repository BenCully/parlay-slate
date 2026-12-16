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
