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
