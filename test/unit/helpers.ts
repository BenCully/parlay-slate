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

export function withEnv(values: Record<string, string | undefined>, run: () => void) {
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

export function sampleLeague(): FotmobLeague {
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

export async function progressRun(body: unknown) {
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

export async function writeOdds(dir: string, url: string, savedAt: string, body: unknown) {
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({ savedAt, remaining: 40, body, request: key.request })}\n`,
  );
}

export function oddsGame(id: string, bookmakers: unknown[] = []) {
  return {
    id,
    commence_time: '2026-11-15T18:00:00Z',
    home_team: 'Home',
    away_team: 'Away',
    sport_key: 'icehockey_nhl',
    bookmakers,
  };
}

export function collegeTeam(
  id: string,
  displayName: string,
  short: string,
  location: string,
  abbreviation: string,
  name: string,
) {
  return { id, displayName, shortDisplayName: short, location, abbreviation, name };
}

export async function fixture(name: string) {
  return JSON.parse(await readFile(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')) as any;
}

export function same(name: string) {
  return name;
}

export function outcomes(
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
