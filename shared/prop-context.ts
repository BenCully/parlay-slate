import { Type } from '@sinclair/typebox';
import { clubKey, matchKey, nameKey } from './names.js';

/** Hits over the games in one split. Null on the parent when the split has no games. */
type HitRate = {
  hits: number;
  games: number;
  average: number;
};

/**
 * Display field on a prop decision. Saved whether or not the run appends the
 * evidence sentence. `l5` is the same window as the existing last-5 sentence.
 */
export type PropContext = {
  l5: HitRate | null;
  l10: HitRate | null;
  season: HitRate | null;
  vsOpponent: HitRate | null;
  homeSplit: HitRate | null;
  roadSplit: HitRate | null;
  minutesL5: number | null;
  minutesSeason: number | null;
};

/** One logged game before the kickoff cutoff. Oldest first when the loader sorts. */
export type LogGame = {
  value: number;
  opponentAbbr: string | null;
  opponentName: string | null;
  atVs: '@' | 'vs' | null;
  minutes: number | null;
};

export type SavedPropContextBlock = {
  enabled: true;
  version: 'prop-context-v1';
  /** True when at least one prop claim had the factual sentence appended. */
  sentenceAppended: boolean;
};

const HitRateSchema = Type.Object(
  {
    hits: Type.Integer({ minimum: 0 }),
    games: Type.Integer({ minimum: 1 }),
    average: Type.Number(),
  },
  { additionalProperties: false },
);

const hitField = Type.Union([HitRateSchema, Type.Null()]);

export const PropContextSchema = Type.Object(
  {
    l5: hitField,
    l10: hitField,
    season: hitField,
    vsOpponent: hitField,
    homeSplit: hitField,
    roadSplit: hitField,
    minutesL5: Type.Union([Type.Number(), Type.Null()]),
    minutesSeason: Type.Union([Type.Number(), Type.Null()]),
  },
  { additionalProperties: false },
);

function roundTenth(value: number) {
  return Math.round(value * 10) / 10;
}

/** ESPN minutes are a number or a `M:SS` clock. Anything else is missing. */
export function parseMinutes(raw: string | undefined): number | null {
  if (raw == null) return null;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned || cleaned === '-' || /^dnp/i.test(cleaned)) return null;
  const clock = /^(\d+):(\d{1,2})$/.exec(cleaned);
  if (clock) {
    const mins = Number(clock[1]);
    const secs = Number(clock[2]);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) return null;
    return roundTenth(mins + secs / 60);
  }
  const value = Number(cleaned);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function atVsOf(raw: unknown): '@' | 'vs' | null {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (text === '@' || text === 'at') return '@';
  if (text === 'vs' || text === 'v') return 'vs';
  return null;
}

export function opponentFields(raw: unknown): { abbr: string | null; name: string | null } {
  if (typeof raw === 'string') {
    const name = raw.trim();
    return { abbr: null, name: name || null };
  }
  if (!raw || typeof raw !== 'object') return { abbr: null, name: null };
  const row = raw as { abbreviation?: unknown; displayName?: unknown; shortDisplayName?: unknown };
  const abbr = String(row.abbreviation ?? '').trim() || null;
  const name = String(row.displayName ?? row.shortDisplayName ?? '').trim() || null;
  return { abbr, name };
}

function sameOpponent(game: LogGame, opponent: string) {
  const query = opponent.trim();
  if (!query) return false;
  const gameName = game.opponentName?.trim() ?? '';
  if (gameName && sameClub(query, gameName)) return true;
  const abbr = game.opponentAbbr?.trim() ?? '';
  return abbr.length > 0 && nameKey(abbr) === nameKey(query);
}

/**
 * Alias key, or a one-word nickname of 4+ letters against the other club's
 * last word. A shared suffix of two multi-word names is not a match, and
 * dropping FC must not make one club a prefix of another.
 */
function sameClub(a: string, b: string) {
  const left = clubKey(a);
  const right = clubKey(b);
  if (left && left === right) return true;
  const leftWords = words(a);
  const rightWords = words(b);
  const leftLast = leftWords.at(-1) ?? '';
  const rightLast = rightWords.at(-1) ?? '';
  if (leftWords.length === 1 && leftLast.length >= 4 && leftLast === rightLast) return true;
  return rightWords.length === 1 && rightLast.length >= 4 && rightLast === leftLast;
}

function words(name: string) {
  return matchKey(name).split(' ').filter(Boolean);
}

function hit(value: number, side: 'over' | 'under' | 'yes', point: number | null) {
  if (side === 'yes') return value >= 1;
  if (point == null) return false;
  if (side === 'over') return value > point;
  return value < point;
}

function rate(games: LogGame[], side: 'over' | 'under' | 'yes', point: number | null): HitRate | null {
  if (!games.length) return null;
  const values = games.map((game) => game.value);
  const hits = values.filter((value) => hit(value, side, point)).length;
  const average = roundTenth(values.reduce((sum, value) => sum + value, 0) / values.length);
  return { hits, games: values.length, average };
}

function minuteAvg(games: LogGame[]): number | null {
  const minutes = games.flatMap((game) => (game.minutes == null ? [] : [game.minutes]));
  if (!minutes.length) return null;
  return roundTenth(minutes.reduce((sum, value) => sum + value, 0) / minutes.length);
}

/** Hit rates for one side of the posted line. Games are oldest first, already cut at kickoff. */
export function hitRates(
  games: readonly LogGame[],
  side: 'over' | 'under' | 'yes',
  point: number | null,
  opponent: string,
): PropContext {
  const season = [...games];
  const last10 = season.slice(-10);
  const last5 = season.slice(-5);
  const versus = opponent.trim() ? season.filter((game) => sameOpponent(game, opponent)) : [];
  return {
    l5: rate(last5, side, point),
    l10: rate(last10, side, point),
    season: rate(season, side, point),
    vsOpponent: rate(versus, side, point),
    homeSplit: rate(
      season.filter((game) => game.atVs === 'vs'),
      side,
      point,
    ),
    roadSplit: rate(
      season.filter((game) => game.atVs === '@'),
      side,
      point,
    ),
    minutesL5: minuteAvg(last5),
    minutesSeason: minuteAvg(season),
  };
}

function countOf(prefix: string, rate: HitRate | null) {
  if (!rate) return null;
  return `${prefix}: ${rate.hits} of ${rate.games}`;
}

/**
 * One factual sentence. Sample sizes stay in the text. No advice words.
 * Road split is display-only; the sentence follows the home / last-10 template.
 */
export function contextSentence(
  context: PropContext | null | undefined,
  side: 'over' | 'under' | 'yes',
  point: number | null,
  opponent: string,
  stat: string,
): string | null {
  if (!context?.l10) return null;
  const how =
    side === 'yes'
      ? stat === 'cards'
        ? 'with a card'
        : 'with a score'
      : point == null
        ? null
        : `${side} ${point.toFixed(1)}`;
  const lead = how
    ? `Last 10: ${context.l10.hits} of ${context.l10.games} ${how} (average ${context.l10.average.toFixed(1)})`
    : `Last 10: ${context.l10.hits} of ${context.l10.games} (average ${context.l10.average.toFixed(1)})`;
  const parts = [
    lead,
    countOf('Season', context.season),
    opponent.trim() ? countOf(`Against ${opponent.trim()}`, context.vsOpponent) : null,
    countOf('Home games', context.homeSplit),
    context.minutesL5 == null ? null : `Minutes last 5: ${context.minutesL5.toFixed(1)}`,
  ].filter((part): part is string => Boolean(part));
  return `${parts.join('. ')}.`;
}

/** Compact detail line. Omits any split that has no games, and minutes when the log has none. */
export function propContextLine(context: PropContext | null | undefined, opponentLabel: string): string | null {
  if (!context) return null;
  const slash = (label: string, rate: HitRate | null) => (rate ? `${label} ${rate.hits}/${rate.games}` : null);
  const versus = context.vsOpponent
    ? `vs ${opponentLabel.trim() || 'opponent'} ${context.vsOpponent.hits}/${context.vsOpponent.games}`
    : null;
  const parts = [
    slash('L5', context.l5),
    slash('L10', context.l10),
    slash('Season', context.season),
    versus,
    slash('Home', context.homeSplit),
    slash('Road', context.roadSplit),
    context.minutesL5 == null ? null : `Minutes L5 ${context.minutesL5.toFixed(1)}`,
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(' · ') : null;
}

/** Append the sentence only when this run asked for it. Omitted and false stay identical. */
export function evidenceWithPropContext(base: string, sentence: string | null, enabled: boolean | undefined) {
  if (enabled !== true || !sentence) return base;
  return `${base} ${sentence}`;
}

/** The saved block exists only when the run asked. Older saves and off runs omit it. */
export function savedPropContext(
  enabled: boolean | undefined,
  sentenceAppended: boolean,
): SavedPropContextBlock | undefined {
  if (enabled !== true) return undefined;
  return { enabled: true, version: 'prop-context-v1', sentenceAppended };
}

function rateOf(value: unknown): HitRate | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as HitRate;
  if (!Number.isInteger(row.hits) || !Number.isInteger(row.games)) return null;
  if (row.games < 1 || row.hits < 0 || row.hits > row.games) return null;
  if (typeof row.average !== 'number' || !Number.isFinite(row.average)) return null;
  return { hits: row.hits, games: row.games, average: row.average };
}

function minutesOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

/** Drop a malformed save instead of failing the slate seal. Null stays null. */
export function propContextForDto(value: unknown): PropContext | null | undefined {
  if (value == null) return value === null ? null : undefined;
  if (typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  return {
    l5: rateOf(row.l5),
    l10: rateOf(row.l10),
    season: rateOf(row.season),
    vsOpponent: rateOf(row.vsOpponent),
    homeSplit: rateOf(row.homeSplit),
    roadSplit: rateOf(row.roadSplit),
    minutesL5: minutesOf(row.minutesL5),
    minutesSeason: minutesOf(row.minutesSeason),
  };
}
