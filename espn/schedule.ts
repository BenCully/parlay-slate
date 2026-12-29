// One cached scoreboard range for NBA, NHL, and MLB. Other leagues use a
// scoreboard this run already loaded. A miss returns null and does not fail the run.
import { assertNetworkAllowed, OfflineError } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import { eventsFromScoreboard, type ScheduleEvent } from '../shared/schedule.js';
import { addDays, easternDay } from '../slate/window.js';
import { readEspnCache, writeEspnCache } from './cache.js';
import { readLoadedScoreboard } from './loaded-board.js';

const DENSE = new Set(['basketball_nba', 'icehockey_nhl', 'baseball_mlb']);

export type ScheduleRead = {
  events: ScheduleEvent[];
  /** True when the events came from one range that covers the 7-day windows. */
  covered: boolean;
};

function rangeOf(kickoffs: string[]) {
  const days = kickoffs
    .map((iso) => easternDay(iso))
    .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
    .sort();
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return null;
  return { from: addDays(first, -7), to: addDays(last, 7) };
}

function rangeUrl(base: string, from: string, to: string) {
  const url = new URL(base);
  url.searchParams.set('dates', `${from.replaceAll('-', '')}-${to.replaceAll('-', '')}`);
  url.searchParams.set('limit', '1000');
  return url.toString();
}

function fromLoaded(url: string): ScheduleRead | null {
  const body = readLoadedScoreboard(url);
  if (body == null) return null;
  return { events: eventsFromScoreboard(body), covered: false };
}

async function readRange(base: string, from: string, to: string): Promise<unknown | null> {
  const url = rangeUrl(base, from, to);
  const cached = await readEspnCache(url, 'day');
  if (cached !== undefined) return cached;
  let response: Response;
  try {
    assertNetworkAllowed('espn');
    response = await fetch(url, {
      signal: linkedTimeout(10_000),
      headers: { accept: 'application/json' },
    });
  } catch (error) {
    rethrowIfStopped(error);
    if (!(error instanceof OfflineError)) console.error('ESPN schedule range was not read.');
    return null;
  }
  if (!response.ok) return null;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  await writeEspnCache(url, body);
  return body;
}

/** Events for the slate, or null when nothing usable was read. */
export async function loadScheduleEvents(input: {
  oddsKey: string;
  scoreboard?: string;
  kickoffs: string[];
}): Promise<ScheduleRead | null> {
  const base = input.scoreboard;
  if (!base) return null;
  const loaded = fromLoaded(base);
  if (!DENSE.has(input.oddsKey)) return loaded;
  const range = rangeOf(input.kickoffs);
  if (!range) return loaded;
  try {
    const body = await readRange(base, range.from, range.to);
    if (body == null) return loaded;
    return { events: eventsFromScoreboard(body), covered: true };
  } catch (error) {
    rethrowIfStopped(error);
    return loaded;
  }
}
