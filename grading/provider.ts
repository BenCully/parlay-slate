// Results providers for R25 grading: the live ESPN provider the review
// already uses, and an offline fixture provider that reads hand-written
// ESPN-shaped JSON from a directory. Tests and demos only ever use fixtures.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseBoxScore, parseScoreboard } from '../review/outcomes/parse.js';
import type { EventResult } from '../review/outcomes/provider.js';
import type { PlayerStatLine } from '../review/prop-stats.js';
import { easternDay } from '../shared/time.js';

export type ResultsProvider = {
  id: string;
  scoreboard(oddsKey: string, day: string, signal: AbortSignal): Promise<EventResult[]>;
  boxScore(oddsKey: string, espnEventId: string, signal: AbortSignal): Promise<PlayerStatLine[] | null>;
};

type FixtureManifest = {
  scoreboards: { oddsKey: string; day?: string; file: string }[];
  summaries: { eventId: string; file: string }[];
};

/**
 * Read a fixtures directory. It needs a `manifest.json`:
 *
 *   { "scoreboards": [{ "oddsKey": "americanfootball_nfl", "day": "20261220",
 *                       "file": "nfl-scoreboard.json" }],
 *     "summaries":   [{ "eventId": "401", "file": "nfl-summary.json" }] }
 *
 * Scoreboard and summary files are ordinary ESPN-shaped JSON, parsed by the
 * same parsers the live review grader uses. A summary with no manifest entry
 * reads as a missing box score (null), never as an invented line.
 */
export async function createFixtureProvider(dir: string): Promise<ResultsProvider> {
  let manifest: FixtureManifest;
  try {
    manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as FixtureManifest;
  } catch {
    throw new Error(`No fixture manifest.json in ${dir}. Fixture grading needs a manifest.json there.`);
  }
  if (!Array.isArray(manifest.scoreboards) || !Array.isArray(manifest.summaries)) {
    throw new Error(`Fixture manifest in ${dir} needs scoreboards and summaries lists.`);
  }
  const scoreboardCache = new Map<string, EventResult[]>();
  const summaryCache = new Map<string, PlayerStatLine[] | null>();

  async function parsedScoreboard(entry: FixtureManifest['scoreboards'][number]): Promise<EventResult[]> {
    const key = `${entry.oddsKey}\n${entry.file}`;
    const cached = scoreboardCache.get(key);
    if (cached) return cached;
    const body: unknown = JSON.parse(await readFile(join(dir, entry.file), 'utf8'));
    const events = parseScoreboard(body, entry.oddsKey);
    scoreboardCache.set(key, events);
    return events;
  }

  return {
    id: 'fixtures',
    async scoreboard(oddsKey, day) {
      const entries = manifest.scoreboards.filter(
        (entry) => entry.oddsKey === oddsKey && (!entry.day || entry.day === day),
      );
      const lists = await Promise.all(entries.map(parsedScoreboard));
      // A fixture file may hold several days; the requested Eastern day keeps
      // each event in exactly one pool, the way the live scoreboard does.
      const wanted = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
      return lists.flat().filter((event) => !event.startAt || easternDay(event.startAt) === wanted);
    },
    async boxScore(_oddsKey, espnEventId) {
      if (summaryCache.has(espnEventId)) return summaryCache.get(espnEventId) ?? null;
      const entry = manifest.summaries.find((row) => row.eventId === espnEventId);
      if (!entry) {
        summaryCache.set(espnEventId, null);
        return null;
      }
      const body: unknown = JSON.parse(await readFile(join(dir, entry.file), 'utf8'));
      const lines = parseBoxScore(body);
      summaryCache.set(espnEventId, lines);
      return lines;
    },
  };
}

/** Every file name in a directory, sorted. Used to discover saved models. */
export async function listJsonFiles(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return [];
  }
}
