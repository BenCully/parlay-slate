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
