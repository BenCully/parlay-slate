import { assertNetworkAllowed } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import { noteLoadedScoreboard } from '../espn/loaded-board.js';

// Eastern slate windows. A sport picks the scoreboard and how far past the last kickoff to look.

export type OddsWindow = { from: string; to: string; label: string };

export function oddsStamp(iso: string) {
  return new Date(iso).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function addDays(day: string, days: number) {
  const [year, month, date] = day.split('-').map(Number);
  if (year === undefined || month === undefined || date === undefined) return day;
  const next = new Date(Date.UTC(year, month - 1, date + days));
  return next.toISOString().slice(0, 10);
}

/** America/New_York calendar day for a timestamp, as YYYY-MM-DD. */
export function easternDay(when: Date | string | number = new Date()) {
  const date = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

/** Eastern kickoff for a table cell, such as `Sat Nov 21, 6:00 PM`. */
export function kickoffCell(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('weekday')} ${part('month')} ${part('day')}, ${part('hour')}:${part('minute')} ${part('dayPeriod')}`;
}

export function todayEastern() {
  return easternDay();
}

/** A real calendar day: YYYY-MM-DD that round-trips through Date, leap years included. */
export function isCalendarDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, date] = value.split('-').map(Number);
  if (year === undefined || month === undefined || date === undefined) return false;
  if (month < 1 || month > 12 || date < 1) return false;
  const round = new Date(Date.UTC(year, month - 1, date));
  if (Number.isNaN(round.getTime())) return false;
  return round.getUTCFullYear() === year && round.getUTCMonth() === month - 1 && round.getUTCDate() === date;
}

function startOfEasternDay(day: string) {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const wallTime = (ms: number) => {
    const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
    const num = (value: string | undefined) => (value === undefined ? NaN : Number(value));
    return Date.UTC(
      num(parts.year),
      num(parts.month) - 1,
      num(parts.day),
      num(parts.hour),
      num(parts.minute),
      num(parts.second),
    );
  };
  let guess = utcMidnight;
  for (let i = 0; i < 3; i++) guess -= wallTime(guess) - utcMidnight;
  return new Date(guess);
}

/** One or more America/New_York calendar days, starting at day. */
export function easternRange(day: string, days = 1) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Date must be YYYY-MM-DD.');
  const from = startOfEasternDay(day);
  const to = startOfEasternDay(addDays(day, days));
  return { from: oddsStamp(from.toISOString()), to: oddsStamp(to.toISOString()) };
}

export type WindowOptions = {
  /** Hours after the last upcoming kickoff. The default is six hours. */
  tailMs?: number;
  /** Eastern days when nothing is still ahead. The default is one day. */
  emptyDays?: number;
  /** Replaces the plain label when the board has upcoming games. */
  label?: (board: { week?: { number?: number } }) => string;
  /** An empty board uses `${label} ${day} (Eastern)`. */
  datedEmpty?: boolean;
};

/** Games still ahead, from one hour before the first to `tailMs` after the last. Finished games are left out. A board with nothing ahead uses `emptyDays` Eastern days. */
export async function upcomingWindow(
  url: string,
  label: string,
  day: string | undefined,
  failure: (status: number) => string,
  options?: WindowOptions,
): Promise<OddsWindow> {
  if (day) {
    const range = easternRange(day);
    return { ...range, label: `${label} ${day} (Eastern)` };
  }
  const { board, stamps } = await scoreboardEvents(url, failure);
  const upcoming = stamps.filter((stamp) => stamp > Date.now() - 60 * 60 * 1000);
  const tailMs = options?.tailMs ?? 6 * 60 * 60 * 1000;
  if (!upcoming.length) {
    const today = todayEastern();
    const range = easternRange(today, options?.emptyDays ?? 1);
    const emptyLabel = options?.datedEmpty ? `${label} ${today} (Eastern)` : label;
    return { ...range, label: emptyLabel };
  }
  return {
    from: oddsStamp(new Date(Math.min(...upcoming) - 60 * 60 * 1000).toISOString()),
    to: oddsStamp(new Date(Math.max(...upcoming) + tailMs).toISOString()),
    label: options?.label?.(board) ?? label,
  };
}

function scoreboardLabel(url: string) {
  try {
    return new URL(url).pathname.replace(/^\/apis\/site\/v2\/sports\//, '');
  } catch {
    return 'scoreboard';
  }
}

/** A failed scoreboard returns no events. Callers already fall back to one Eastern day. */
export async function scoreboardEvents(url: string, failure: (status: number) => string) {
  const empty = {
    board: {} as { events?: { date?: string }[]; week?: { number?: number } },
    stamps: [] as number[],
  };
  let res: Response;
  try {
    assertNetworkAllowed('espn');
    res = await fetch(url, { signal: linkedTimeout(10_000) });
  } catch (error) {
    rethrowIfStopped(error);
    const name = error instanceof Error ? error.name : '';
    const timedOut = name === 'TimeoutError' || name === 'AbortError';
    console.error(
      timedOut ? `ESPN ${scoreboardLabel(url)} timed out.` : `ESPN ${scoreboardLabel(url)} did not answer.`,
    );
    return empty;
  }
  if (!res.ok) {
    console.error(failure(res.status));
    return empty;
  }
  let board: { events?: { date?: string }[]; week?: { number?: number } };
  try {
    board = (await res.json()) as { events?: { date?: string }[]; week?: { number?: number } };
  } catch {
    console.error(`ESPN ${scoreboardLabel(url)} returned an unreadable body.`);
    return empty;
  }
  noteLoadedScoreboard(url, board);
  const stamps = (board.events ?? []).map((event) => Date.parse(event.date ?? '')).filter(Number.isFinite);
  return { board, stamps };
}
