// One cached scoreboard per Eastern day for NBA, NHL, and MLB. Those
// scoreboards reject a hyphenated dates range. Other leagues use a scoreboard
// this run already loaded. A missed day is left out. A miss of every day
// returns null and does not fail the run.
import { assertNetworkAllowed, OfflineError } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import { eventsFromScoreboard, type ScheduleEvent } from '../shared/schedule.js';
import { mapPool } from '../slate/pool.js';
import { addDays, easternDay } from '../slate/window.js';
import { readEspnCache, writeEspnCache } from './cache.js';
import { readLoadedScoreboard } from './loaded-board.js';

const DENSE = new Set(['basketball_nba', 'icehockey_nhl', 'baseball_mlb']);
/** Four at a time, so one slow day does not add its timeout once per day. */
const DAY_FETCHES = 4;

export type ScheduleRead = {
  events: ScheduleEvent[];
  /** True only when every Eastern day in the window was read. */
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

function daysFrom(from: string, to: string) {
  const days: string[] = [];
  let day = from;
  while (day <= to) {
    days.push(day);
    const next = addDays(day, 1);
    if (next <= day) break;
    day = next;
  }
  return days;
}

/** `dates=YYYYMMDD`, the single-day form these scoreboards accept. */
function dayUrl(base: string, day: string) {
  const url = new URL(base);
  url.searchParams.set('dates', day.replaceAll('-', ''));
  return url.toString();
}

function fromLoaded(url: string): ScheduleRead | null {
  const body = readLoadedScoreboard(url);
  if (body == null) return null;
  return { events: eventsFromScoreboard(body), covered: false };
}

type DayBody = { body: unknown; network: false } | { body: null; network: boolean };

async function readDay(base: string, day: string): Promise<DayBody> {
  const url = dayUrl(base, day);
  const cached = await readEspnCache(url, 'day');
  if (cached !== undefined) return { body: cached, network: false };
  let response: Response;
  try {
    assertNetworkAllowed('espn');
    response = await fetch(url, {
      signal: linkedTimeout(10_000),
      headers: { accept: 'application/json' },
    });
  } catch (error) {
    rethrowIfStopped(error);
    return { body: null, network: !(error instanceof OfflineError) };
  }
  if (!response.ok) return { body: null, network: false };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { body: null, network: false };
  }
  await writeEspnCache(url, body);
  return { body, network: false };
}

/** Every day that was read, merged. A failed day is omitted and the window is not covered. */
async function readWindow(base: string, from: string, to: string): Promise<ScheduleRead | null> {
  const days = daysFrom(from, to);
  if (!days.length) return null;
  const reads = await mapPool(days, DAY_FETCHES, (day) => readDay(base, day));
  const events: ScheduleEvent[] = [];
  let missed = false;
  let network = false;
  for (const read of reads) {
    if (read.body == null) {
      missed = true;
      network = network || read.network;
      continue;
    }
    events.push(...eventsFromScoreboard(read.body));
  }
  if (network) console.error('ESPN schedule day was not read.');
  if (missed && events.length === 0) return null;
  return { events, covered: !missed };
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
    const read = await readWindow(base, range.from, range.to);
    if (read == null) return loaded;
    return read;
  } catch (error) {
    rethrowIfStopped(error);
    return loaded;
  }
}
