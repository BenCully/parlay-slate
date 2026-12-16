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
