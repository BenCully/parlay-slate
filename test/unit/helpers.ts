import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolveDataPaths } from '../../core/paths.js';
import type { RunNote } from '../../core/progress.js';
import { executeSlate } from '../../core/run.js';
import { selectDecisionModel } from '../../decisions/judge.js';
import { oddsCacheName, oddsRequestKey, setOddsReplay } from '../../odds/cache.js';
import { type FotmobLeague, parseLeague } from '../../sports/soccer/fotmob.js';

process.env.QUOTA_LOG ??= '0';

import { easternRange } from '../../slate/window.js';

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

export async function fixture<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')) as T;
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
