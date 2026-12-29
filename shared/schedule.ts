// Rest and schedule density from scoreboard events. Display only, unless a run
// asks for schedule=on, which appends one factual sentence. No advice words.
import { Type } from '@sinclair/typebox';
import { aliasTarget, matchKey, nameKey } from './names.js';

const DAY_MS = 86_400_000;
const SAME_GAME_MS = 3 * 60 * 60 * 1000;

export type ScheduleSpot = {
  restDays: number | null;
  backToBack: boolean;
  threeInFour: boolean;
  gamesLast7: number | null;
  gamesNext7: number | null;
  record: string | null;
};

const count = Type.Union([Type.Integer({ minimum: 0, maximum: 80 }), Type.Null()]);

export const ScheduleSpotSchema = Type.Object(
  {
    restDays: Type.Union([Type.Integer({ minimum: 0, maximum: 400 }), Type.Null()]),
    backToBack: Type.Boolean(),
    threeInFour: Type.Boolean(),
    gamesLast7: count,
    gamesNext7: count,
    record: Type.Union([Type.String({ maxLength: 40 }), Type.Null()]),
  },
  { additionalProperties: false },
);

export type ScheduleEvent = {
  at: number;
  day: string;
  home: string[];
  away: string[];
};

/** Eastern calendar day. Local so the browser bundle does not import the window loader. */
function easternDayOf(when: number) {
  if (!Number.isFinite(when)) return '';
  return new Date(when).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

function addCalendarDays(day: string, days: number) {
  const [year, month, date] = day.split('-').map(Number);
  if (year == null || month == null || date == null) return day;
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

function dayNumber(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  if (year == null || month == null || date == null) return null;
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(date)) return null;
  return Math.round(Date.UTC(year, month - 1, date) / DAY_MS);
}

function dayGap(later: string, earlier: string) {
  const end = dayNumber(later);
  const start = dayNumber(earlier);
  if (end == null || start == null) return null;
  return end - start;
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function sameName(left: string, right: string) {
  if (!left || !right) return false;
  if (matchKey(left) === matchKey(right) || nameKey(left) === nameKey(right)) return true;
  const leftAlias = aliasTarget(left);
  const rightAlias = aliasTarget(right);
  return (leftAlias != null && leftAlias === matchKey(right)) || (rightAlias != null && rightAlias === matchKey(left));
}

function plays(event: ScheduleEvent, team: string) {
  return event.home.some((name) => sameName(name, team)) || event.away.some((name) => sameName(name, team));
}

function namesOf(team: unknown) {
  if (!team || typeof team !== 'object') return [];
  const row = team as {
    displayName?: unknown;
    shortDisplayName?: unknown;
    abbreviation?: unknown;
    location?: unknown;
    name?: unknown;
  };
  const joined = [text(row.location), text(row.name)].filter(Boolean).join(' ');
  return [text(row.displayName), text(row.shortDisplayName), text(row.abbreviation), joined].filter(Boolean);
}

/** Scoreboard events in the shape ESPN already returns for weather and evidence. */
export function eventsFromScoreboard(body: unknown): ScheduleEvent[] {
  if (!body || typeof body !== 'object') return [];
  const events = (body as { events?: unknown }).events;
  if (!Array.isArray(events)) return [];
  const parsed: ScheduleEvent[] = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const row = event as { date?: unknown; competitions?: unknown };
    const competition = Array.isArray(row.competitions) ? row.competitions[0] : undefined;
    const comp =
      competition && typeof competition === 'object'
        ? (competition as { date?: unknown; competitors?: unknown })
        : undefined;
    const at = Date.parse(text(row.date) || text(comp?.date));
    if (!Number.isFinite(at)) continue;
    const day = easternDayOf(at);
    if (!day) continue;
    const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
    const sideOf = (mark: string) =>
      competitors.find(
        (side) => side && typeof side === 'object' && (side as { homeAway?: unknown }).homeAway === mark,
      );
    const teamOf = (side: unknown) =>
      side && typeof side === 'object' ? (side as { team?: unknown }).team : undefined;
    const home = namesOf(teamOf(sideOf('home')));
    const away = namesOf(teamOf(sideOf('away')));
    if (!home.length && !away.length) continue;
    parsed.push({ at, day, home, away });
  }
  return parsed;
}

/** The brief record, or null when the brief did not have one. No second fetch. */
export function scheduleRecord(record: string | null | undefined) {
  if (!record) return null;
  const trimmed = record.trim();
  if (!trimmed || /unavailable/i.test(trimmed) || !/\d/.test(trimmed)) return null;
  return trimmed.length > 40 ? trimmed.slice(0, 40) : trimmed;
}

/**
 * Counts for one side. `covered` means the events are a full range, so a
 * missing game is a real zero. A partial board leaves the 7-day counts null.
 * Returns null when the side cannot be read. Never invents a zero.
 */
export function scheduleSpot(
  events: ScheduleEvent[],
  team: string,
  kickoffIso: string,
  record: string | null,
  covered: boolean,
): ScheduleSpot | null {
  const kickoff = Date.parse(kickoffIso);
  const kickoffDay = easternDayOf(kickoff);
  if (!kickoffDay) return null;
  const mine = events.filter((event) => plays(event, team));
  if (!mine.length) return null;
  let current: ScheduleEvent | null = null;
  let best = SAME_GAME_MS + 1;
  for (const event of mine) {
    const delta = Math.abs(event.at - kickoff);
    if (delta <= SAME_GAME_MS && delta < best) {
      current = event;
      best = delta;
    }
  }
  const others = current ? mine.filter((event) => event !== current) : mine;
  const previous = others.filter((event) => event.at < kickoff).sort((a, b) => b.at - a.at)[0];
  const restDays = previous ? dayGap(kickoffDay, previous.day) : null;
  const backToBack = previous != null && previous.day === addCalendarDays(kickoffDay, -1);
  const windowStart = addCalendarDays(kickoffDay, -3);
  const seenToday = mine.some((event) => event.day === kickoffDay);
  const inFour = mine.filter((event) => event.day >= windowStart && event.day <= kickoffDay).length;
  const gamesInFour = inFour + (seenToday ? 0 : 1);
  const threeInFour = gamesInFour >= 3;
  const lastStart = addCalendarDays(kickoffDay, -7);
  const nextEnd = addCalendarDays(kickoffDay, 7);
  const gamesLast7 = others.filter((event) => event.day >= lastStart && event.day < kickoffDay).length;
  const gamesNext7 = others.filter((event) => event.day > kickoffDay && event.day <= nextEnd).length;
  if (!covered) {
    if (!previous && !threeInFour) return null;
    return {
      restDays: previous && restDays != null && restDays >= 0 ? restDays : null,
      backToBack,
      threeInFour,
      gamesLast7: null,
      gamesNext7: null,
      record,
    };
  }
  return {
    restDays: previous && restDays != null && restDays >= 0 ? restDays : null,
    backToBack,
    threeInFour,
    gamesLast7,
    gamesNext7,
    record,
  };
}

function countClause(countValue: number, phrase: string) {
  return `${countValue} ${phrase}`;
}

/** Detail line. A null clause is left out. False flags are left out. */
export function scheduleLine(spot: ScheduleSpot | null | undefined) {
  if (!spot) return null;
  const parts: string[] = [];
  if (spot.restDays != null) parts.push(spot.restDays === 1 ? 'Rest 1 day' : `Rest ${spot.restDays} days`);
  if (spot.backToBack) parts.push('back-to-back');
  if (spot.threeInFour) parts.push('third game in four days');
  if (spot.gamesLast7 != null) {
    parts.push(countClause(spot.gamesLast7, spot.gamesLast7 === 1 ? 'game in the last 7' : 'games in the last 7'));
  }
  if (spot.gamesNext7 != null) parts.push(`${spot.gamesNext7} in the next 7`);
  if (spot.record) parts.push(`record ${spot.record}`);
  return parts.length ? parts.join(' · ') : null;
}

function paren(spot: ScheduleSpot) {
  const facts: string[] = [];
  if (spot.restDays != null) facts.push(spot.restDays === 1 ? '1 day of rest' : `${spot.restDays} days of rest`);
  if (spot.gamesLast7 != null) {
    facts.push(spot.gamesLast7 === 1 ? '1 game in the last 7' : `${spot.gamesLast7} games in the last 7`);
  }
  if (spot.gamesNext7 != null) facts.push(`${spot.gamesNext7} in the next 7`);
  return facts.length ? facts.join(', ') : '';
}

function describeSide(which: 'home' | 'away', spot: ScheduleSpot | null, lead: boolean) {
  if (!spot) return null;
  const homeLabel = lead ? 'The home side' : 'the home side';
  const awayLabel = lead ? 'The away side' : 'the away side';
  const subject = which === 'home' ? homeLabel : awayLabel;
  const facts = paren(spot);
  const tail = facts ? ` (${facts})` : '';
  if (spot.backToBack && spot.threeInFour) {
    return `${subject} is on the second night of a back-to-back, its third game in four days${tail}`;
  }
  if (spot.backToBack) return `${subject} is on the second night of a back-to-back${tail}`;
  if (spot.threeInFour) return `${subject} is playing its third game in four days${tail}`;
  if (spot.restDays != null) {
    const rest = spot.restDays === 1 ? '1 day of rest' : `${spot.restDays} days of rest`;
    const last =
      spot.gamesLast7 == null
        ? ''
        : spot.gamesLast7 === 1
          ? '1 game in the last 7'
          : `${spot.gamesLast7} games in the last 7`;
    const next = spot.gamesNext7 == null ? '' : `${spot.gamesNext7} in the next 7`;
    const extra = [last, next].filter(Boolean);
    return `${subject} has ${rest}${extra.length ? ` (${extra.join(', ')})` : ''}`;
  }
  if (!facts) return null;
  return `${subject} has ${facts}`;
}

/** One factual sentence, or null when there is nothing to add. */
export function scheduleSentence(home: ScheduleSpot | null, away: ScheduleSpot | null) {
  const first = describeSide('home', home, true);
  const second = describeSide('away', away, !first);
  if (first && second) return `${first}, and ${second}.`;
  if (first) return `${first}.`;
  if (second) return `${second}.`;
  return null;
}

/** Drop a malformed save instead of failing the slate seal. */
export function readScheduleSpot(value: unknown): ScheduleSpot | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<ScheduleSpot>;
  if (typeof row.backToBack !== 'boolean' || typeof row.threeInFour !== 'boolean') return null;
  const rest = bounded(row.restDays, 400);
  const last = bounded(row.gamesLast7, 80);
  const next = bounded(row.gamesNext7, 80);
  if (rest === undefined || last === undefined || next === undefined) return null;
  const record = typeof row.record === 'string' && row.record.trim() ? row.record.trim().slice(0, 40) : null;
  return {
    restDays: rest,
    backToBack: row.backToBack,
    threeInFour: row.threeInFour,
    gamesLast7: last,
    gamesNext7: next,
    record,
  };
}

function bounded(value: unknown, max: number) {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) return undefined;
  return value;
}
