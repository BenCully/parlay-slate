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
