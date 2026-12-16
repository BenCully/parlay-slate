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
