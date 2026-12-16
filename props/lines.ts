// Player props for one sport. The sport module supplies the markets and the ESPN lookups.
// Lines come from The Odds API event odds (same key as the slate).
// The brief is the player's ESPN game log. No extra account.
import { info } from '../core/progress.js';
import { decisionModel, PROPS_PROMPT_VERSION } from '../decisions/judge.js';
import { type InjuryReading, nameKey } from '../espn/evidence.js';
import type { PlayerRef } from '../espn/players.js';
import { BOOKS, bookLabel } from '../odds/books.js';
import {
  type BookRead,
  buildCoverage,
  isDirectOddsSource,
  type OddsBook,
  type OddsOutcome,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
} from '../odds/cache.js';
import { scrubText } from '../scripts/scrub.js';
import { implied } from '../shared/parlay-math.js';
import { assertPolicyWithinBounds, type GatePolicy, LEGACY_POLICY } from '../shared/risk.js';
import type { DecisionAction, SavedDecision, SavedTeamMark, SourceCoverage } from '../shared/saved-slate.js';
import { formatConfidence } from '../slate/board/index.js';
import { formatGate } from '../slate/gate-copy.js';
import { mapPool } from '../slate/pool.js';
import { actionFromVerdict, decisionRecord } from '../slate/records.js';
import { kickoffCell } from '../slate/window.js';
import type { Posted, PropProfile, TeamMarket } from './types.js';

// The gates live in shared/risk.ts. Do not copy a number here.

export function injurySentence(playerName: string, team: string, reading: InjuryReading) {
  if (reading.state === 'ok' && reading.text) return `${playerName} is ${reading.text} on the injury report.`;
  if (reading.state === 'notListed') return `${playerName} is not listed Out, Doubtful, Questionable, or on IR.`;
  if (reading.state === 'unmatched') {
    return `The injury report could not be matched to ${team}, so ${playerName}'s status is unknown.`;
  }
  return `The injury report is unavailable${reading.reason ? ` (${reading.reason})` : ''}, so ${playerName}'s status is unknown.`;
}

/** Short warning label for a saved decision whose injury lookup failed. */
export function injuryWarningOf(reading: InjuryReading) {
  if (reading.state === 'unavailable')
    return `Injury report unavailable${reading.reason ? ` (${reading.reason})` : ''}`;
  if (reading.state === 'unmatched') return 'Injury report unavailable (no team match)';
  return null;
}

/** When the prices behind one prop event were read. */

export function priceText(price: number) {
  return `${price > 0 ? '+' : ''}${price}`;
}

export function points(value: number) {
  return value.toFixed(1);
}

export function nick(name: string) {
  return name.split(' ').at(-1) ?? name;
}

export function namedTeam(name: string, label: (name: string) => string, profile: PropProfile) {
  const who = label(name);
  return profile.teamShort ? who : `the ${who}`;
}

export function kickoffLabel(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function postedLines(outcomes: OddsOutcome[], book: string): Posted[] {
  const groups = new Map<string, Posted>();
  for (const outcome of outcomes) {
    const rawName = String(outcome.name ?? '');
    const playerName = String(
      outcome.description || (!['Over', 'Under', 'Yes', 'No'].includes(rawName) ? rawName : ''),
    ).trim();
    if (!playerName) continue;
    const point = outcome.point == null ? null : Number(outcome.point);
    const key = `${nameKey(playerName)}|${point ?? 'yes'}`;
    const row = groups.get(key) ?? {
      playerName,
      point,
      overPrice: null,
      underPrice: null,
      yesPrice: null,
      book,
    };
    const price = Number(outcome.price);
    if (!Number.isFinite(price)) continue;
    if (rawName === 'Over') row.overPrice = price;
    else if (rawName === 'Under') row.underPrice = price;
    else if (rawName === 'Yes' || rawName === playerName) row.yesPrice = price;
    groups.set(key, row);
  }
  const byPlayer = new Map<string, Posted[]>();
  for (const row of groups.values()) {
    const list = byPlayer.get(nameKey(row.playerName)) ?? [];
    list.push(row);
    byPlayer.set(nameKey(row.playerName), list);
  }
  const main: Posted[] = [];
  for (const lines of byPlayer.values()) {
    const ranked = lines.slice().sort((a, b) => {
      const aPrice = a.overPrice ?? a.yesPrice ?? a.underPrice ?? 0;
      const bPrice = b.overPrice ?? b.yesPrice ?? b.underPrice ?? 0;
      return Math.abs((implied(aPrice) ?? 0) - 0.5) - Math.abs((implied(bPrice) ?? 0) - 0.5);
    });
    if (ranked[0]) main.push(ranked[0]);
  }
  return main;
}

/** The first book in BOOKS order whose posted lines match a player on this
 *  team, falling back through the other books (R06). A book that posted the
 *  market but matched nobody is skipped for a book that did. */
export function teamMarketLines(
  books: OddsBook[],
  market: string,
  team: string,
  match: (team: string, player: string) => PlayerRef | null,
): TeamMarket {
  const ordered: OddsBook[] = [];
  for (const key of BOOKS) {
    const book = books.find((item) => item.key === key);
    if (book) ordered.push(book);
  }
  ordered.push(...books.filter((book) => !ordered.includes(book)));
  let posted = false;
  for (const book of ordered) {
    const outcomes = book.markets.find((item) => item.key === market)?.outcomes;
    if (!outcomes?.length) continue;
    posted = true;
    const lines = postedLines(outcomes, bookLabel(book)).filter((line) => match(team, line.playerName));
    if (lines.length) return { lines, posted };
  }
  return { lines: [], posted };
}

function mix(text: string) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}

function pickExtra<T extends { implied: number; market: string; player: string }>(
  team: string,
  options: T[],
): T | null {
  if (!options.length) return null;
  // Fixed prop pick floor stays 0.60. Props are not ticket legs, so this is not a risk knob.
  const likely = options
    .filter((option) => option.implied >= 0.6)
    .sort((a, b) => b.implied - a.implied || a.market.localeCompare(b.market) || a.player.localeCompare(b.player));
  const best = options.slice().sort((a, b) => b.implied - a.implied || a.player.localeCompare(b.player))[0];
  const pool = likely.length ? likely.slice(0, 4) : best ? [best] : [];
  if (!pool.length) return null;
  return pool[mix(team) % pool.length] ?? null;
}

export function pickLayeredExtra<T extends { implied: number; market: string; player: string }>(
  team: string,
  tiers: T[][],
): T | null {
  for (let index = 0; index < tiers.length; index++) {
    const tier = tiers[index];
    if (!tier?.length) continue;
    // Fixed prop pick floor stays 0.60. Props are not ticket legs, so this is not a risk knob.
    const likely = tier.filter((option) => option.implied >= 0.6);
    if (likely.length) return pickExtra(team, likely);
    if (index === tiers.length - 1) return pickExtra(team, tier);
  }
  return null;
}
