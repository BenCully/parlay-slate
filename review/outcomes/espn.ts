import { scrubError } from '../../scripts/scrub.js';
import { mapPool } from '../../slate/pool.js';
import { SPORTS } from '../../sports/index.js';
import { parseBoxScore, parseScoreboard } from './parse.js';
import type { OutcomeProvider } from './provider.js';

// Recorded boards: groups=80 returned FBS games (response league id 23, not the group).
// groups=50 returned Division I men's games (response league id 41).
const SCOREBOARD_QUERY: Record<string, string> = {
  americanfootball_ncaaf: 'groups=80&limit=400',
  basketball_ncaab: 'groups=50&limit=400',
  basketball_wncaab: 'groups=50&limit=400',
};

export function scoreboardFor(oddsKey: string) {
  for (const sport of SPORTS) {
    const sources = sport.kind === 'board' ? [sport.source] : sport.leagues.map((league) => league.source);
    for (const source of sources) {
      if (source.oddsKey === oddsKey && source.scoreboard) return source.scoreboard;
    }
  }
  return null;
}

export function createEspnProvider(): OutcomeProvider {
  return {
    id: 'espn',
    async scoreboard(oddsKey, day, signal) {
      const base = scoreboardFor(oddsKey);
      if (!base) return [];
      const extra = SCOREBOARD_QUERY[oddsKey];
      const url = `${base}?dates=${day}${extra ? `&${extra}` : ''}`;
      const body = await espnGet(url, signal);
      return parseScoreboard(body, oddsKey);
    },
    async boxScore(oddsKey, espnEventId, signal) {
      const base = scoreboardFor(oddsKey);
      if (!base) return null;
      const url = `${base.replace(/\/scoreboard$/, '')}/summary?event=${encodeURIComponent(espnEventId)}`;
      const body = await espnGet(url, signal);
      return parseBoxScore(body);
    },
  };
}

export async function espnGet(url: string, signal: AbortSignal) {
  let last = 'ESPN did not answer.';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const timeout = AbortSignal.timeout(10_000);
    const linked = AbortSignal.any([signal, timeout]);
    try {
      const response = await fetch(url, { signal: linked });
      if (response.status >= 500 && attempt < 2) {
        await delay(attempt);
        continue;
      }
      if (!response.ok) throw new Error(`ESPN returned ${response.status}`);
      return (await response.json()) as unknown;
    } catch (error) {
      last = scrubError(error, 'ESPN did not answer.');
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      const server = /returned 5\d\d/.test(last);
      if (attempt >= 2 || (!timedOut && !server)) throw new Error(statusMessage(last));
      await delay(attempt);
    }
  }
  throw new Error(statusMessage(last));
}

function statusMessage(message: string) {
  return (
    message
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/apiKey=\S+/gi, '')
      .trim() || 'ESPN did not answer.'
  );
}

function delay(attempt: number) {
  const wait = 200 * (attempt + 1) + Math.floor(Math.random() * 150);
  return new Promise((resolve) => setTimeout(resolve, wait));
}

export async function boxScores(
  provider: OutcomeProvider,
  jobs: { oddsKey: string; espnEventId: string }[],
  signal: AbortSignal,
) {
  return mapPool(jobs, 3, (job) => provider.boxScore(job.oddsKey, job.espnEventId, signal));
}
