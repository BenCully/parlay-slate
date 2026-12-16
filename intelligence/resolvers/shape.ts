import type { ResolvedLegDto } from '../../shared/contracts.js';
import { fairFromSides, formatAmerican, type ProbMethod } from '../../shared/parlay-math.js';
import { kickoffLabel } from '../../shared/time.js';
import { newLegId } from '../store.js';
import { identifyLeague } from '../leagues.js';

export type MarketKind = ResolvedLegDto['market'];

export type SidePrice = { label: string; american: number };

export type DraftLeg = {
  selectionRef: string | null;
  sport: string | null;
  league: string | null;
  oddsKey: string | null;
  eventId: string | null;
  matchup: string;
  homeTeam: string | null;
  awayTeam: string | null;
  kickoff: string | null;
  market: MarketKind;
  statKey: string | null;
  selectionLabel: string;
  team: string | null;
  player: string | null;
  side: string | null;
  point: number | null;
  sharedAmericanPrice: number | null;
  liveAmericanPrice: number | null;
  sides: SidePrice[];
  status: ResolvedLegDto['status'];
  note: string | null;
  book: string | null;
};

/** Visible slip lines from a page whose JSON could not be parsed. Each row stays editable. */
export function renderedLegs(text: string, book: string): DraftLeg[] {
  const legs: DraftLeg[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    const price = /(?:^|\s)([+−–-]?\d{2,5})$/.exec(trimmed);
    if (!price?.[1]) continue;
    const american = americanFrom(price[1]);
    const label = trimmed.slice(0, trimmed.length - price[1].length).trim();
    if (label.length < 3 || /cookie|sign in|log in/i.test(label)) continue;
    legs.push({
      selectionRef: null,
      sport: null,
      league: null,
      oddsKey: null,
      eventId: null,
      matchup: 'Unknown matchup',
      homeTeam: null,
      awayTeam: null,
      kickoff: null,
      market: 'other',
      statKey: null,
      selectionLabel: label,
      team: null,
      player: null,
      side: null,
      point: null,
      sharedAmericanPrice: american,
      liveAmericanPrice: american,
      sides: [],
      status: 'needs-edit',
      note: `${book} showed this line on the page. Add the league and confirm the price.`,
      book,
    });
    if (legs.length >= 12) break;
  }
  return legs;
}

export function splitMatchup(name: string) {
  const text = name.trim();
  const at = text.split(/\s+@\s+/);
  if (at.length === 2)
    return {
      away: at[0]!.trim(),
      home: at[1]!.trim(),
      matchup: `${at[0]!.trim()} @ ${at[1]!.trim()}`,
    };
  const atWord = text.split(/\s+at\s+/i);
  if (atWord.length === 2 && atWord[0] && atWord[1]) {
    return {
      away: atWord[0].trim(),
      home: atWord[1].trim(),
      matchup: `${atWord[0].trim()} @ ${atWord[1].trim()}`,
    };
  }
  const vs = text.split(/\s+(?:vs\.?|v)\s+/i);
  if (vs.length === 2)
    return {
      home: vs[0]!.trim(),
      away: vs[1]!.trim(),
      matchup: `${vs[1]!.trim()} @ ${vs[0]!.trim()}`,
    };
  const dash = text.split(/\s+-\s+/);
  if (dash.length === 2 && dash[0] && dash[1] && !/^over|under/i.test(dash[0])) {
    return {
      away: dash[0].trim(),
      home: dash[1].trim(),
      matchup: `${dash[0].trim()} @ ${dash[1].trim()}`,
    };
  }
  return { away: null, home: null, matchup: text || 'Unknown matchup' };
}

const STATS: { pattern: RegExp; key: string }[] = [
  { pattern: /pass(?:ing)? yards?/i, key: 'player_pass_yds' },
  { pattern: /rush(?:ing)? yards?/i, key: 'player_rush_yds' },
  { pattern: /receiv(?:e|ing) yards?/i, key: 'player_reception_yds' },
  { pattern: /receptions?/i, key: 'player_receptions' },
  { pattern: /pass(?:ing)? (?:tds|touchdowns)/i, key: 'player_pass_tds' },
  { pattern: /completions?/i, key: 'player_pass_completions' },
  { pattern: /rush(?:ing)? attempts?/i, key: 'player_rush_attempts' },
  { pattern: /anytime (?:td|touchdown)/i, key: 'player_anytime_td' },
  { pattern: /points?/i, key: 'player_points' },
  { pattern: /rebounds?/i, key: 'player_rebounds' },
  { pattern: /assists?/i, key: 'player_assists' },
  { pattern: /threes?|3-pointers?/i, key: 'player_threes' },
  { pattern: /blocks?/i, key: 'player_blocks' },
  { pattern: /steals?/i, key: 'player_steals' },
  { pattern: /shots on goal/i, key: 'player_shots_on_goal' },
  { pattern: /saves?/i, key: 'player_total_saves' },
  { pattern: /power[- ]play/i, key: 'player_power_play_points' },
  { pattern: /anytime goal/i, key: 'player_goal_scorer_anytime' },
  { pattern: /shots on target/i, key: 'player_shots_on_target' },
  { pattern: /shots?/i, key: 'player_shots' },
  { pattern: /cards?/i, key: 'player_to_receive_card' },
  { pattern: /strikeouts?/i, key: 'pitcher_strikeouts' },
  { pattern: /home runs?/i, key: 'batter_home_runs' },
  { pattern: /hits?/i, key: 'batter_hits' },
  { pattern: /rbis?/i, key: 'batter_rbis' },
  { pattern: /total bases/i, key: 'batter_total_bases' },
  { pattern: /stolen bases/i, key: 'batter_stolen_bases' },
];

export function statKeyFrom(text: string) {
  for (const row of STATS) if (row.pattern.test(text)) return row.key;
  return null;
}

export function classifySelection(marketName: string, selection: string) {
  const marketText = `${marketName} ${selection}`;
  const pointMatch = /([+-]?\d+(?:\.\d+)?)\s*$/.exec(selection.trim()) ?? /([+-]?\d+(?:\.\d+)?)/.exec(selection);
  const point = pointMatch ? Number(pointMatch[1]) : null;
  const over = /\bover\b/i.test(selection);
  const under = /\bunder\b/i.test(selection);
  const spread = /spread|handicap|puck line|run line|alternate spread/i.test(marketName);
  const total = /total|over\/under|o\/u/i.test(marketName) && !isPlayerMarket(marketName);
  const money = /moneyline|money line|to win|winner/i.test(marketName);
  const player = playerName(selection, isPlayerMarket(marketName));
  if (player && (over || under || /anytime|to score|to record/i.test(marketText))) {
    return {
      market: 'prop' as const,
      side: over ? 'Over' : under ? 'Under' : 'Yes',
      point: over || under ? finitePoint(point) : null,
      player,
      team: null,
      statKey: statKeyFrom(marketText),
    };
  }
  if (spread) {
    return {
      market: 'spread' as const,
      side: cleanTeam(selection),
      point: finitePoint(point),
      player: null,
      team: cleanTeam(selection),
      statKey: null,
    };
  }
  if (total || ((over || under) && /total|points|goals|runs/i.test(marketName))) {
    return {
      market: 'total' as const,
      side: over ? 'Over' : 'Under',
      point: finitePoint(point),
      player: null,
      team: null,
      statKey: null,
    };
  }
  if (money || (!over && !under && !spread)) {
    return {
      market: money ? ('moneyline' as const) : ('other' as const),
      side: cleanTeam(selection),
      point: null,
      player: null,
      team: cleanTeam(selection),
      statKey: null,
    };
  }
  return {
    market: 'other' as const,
    side: selection,
    point: finitePoint(point),
    player: null,
    team: null,
    statKey: null,
  };
}

function finitePoint(point: number | null) {
  return point != null && Number.isFinite(point) ? point : null;
}

/** A market that names a player's stat line, not the whole game. */
function isPlayerMarket(marketName: string) {
  return /player|points o\/u|rebounds|assists/i.test(marketName);
}

function playerName(selection: string, playerMarket: boolean) {
  const cleaned = selection
    .replace(/\s+-\s+(over|under)\b/i, ' $1')
    .replace(/\b(over|under)\b.*$/i, '')
    .trim();
  if (!cleaned || /^(over|under|yes|no)$/i.test(cleaned)) return null;
  // A bare `Over 45.5` on a game total has no player. On a player market, one word is a surname.
  if (!playerMarket && cleaned.split(/\s+/).length < 2) return null;
  return cleaned;
}

export function cleanTeam(selection: string) {
  return selection
    .replace(/\s*[+-]?\d+(?:\.\d+)?\s*$/, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
}

export function americanFrom(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value !== 0) return Math.round(value);
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/[−–]/g, '-');
  const match = /^([+-]?\d+(?:\.\d+)?)$/.exec(text);
  if (!match) return null;
  const price = Number(match[1]);
  return Number.isFinite(price) && price !== 0 ? Math.round(price) : null;
}

export type BookQuote = { book: string; american: number };

export function finishLeg(draft: DraftLeg, bookQuotes: BookQuote[] = []): ResolvedLegDto {
  const league = identifyLeague({
    sport: draft.sport,
    league: draft.league,
    oddsKey: draft.oddsKey,
  });
  const selected = draft.liveAmericanPrice ?? draft.sharedAmericanPrice;
  const fair = fairFromSides(
    selected,
    draft.sides.map((side) => side.american),
  );
  const best = bestPrice(selected, draft.book, bookQuotes);
  // The share price is what the person just posted; a saved quote never replaces
  // it. A better saved price stays on the card through `bestPrice` and the note.
  const effective = selected;
  const label = draft.selectionLabel || 'Leg needs a selection';
  return {
    legId: newLegId(),
    selectionRef: draft.selectionRef,
    sport: league?.sport ?? draft.sport,
    league: league?.league ?? draft.league,
    oddsKey: league?.oddsKey ?? draft.oddsKey,
    eventId: draft.eventId,
    matchup: draft.matchup || 'Unknown matchup',
    homeTeam: draft.homeTeam,
    awayTeam: draft.awayTeam,
    kickoff: draft.kickoff,
    kickoffLabel: draft.kickoff ? kickoffLabel(draft.kickoff) || null : null,
    market: draft.market,
    statKey: draft.statKey,
    selectionLabel: label,
    team: draft.team,
    player: draft.player,
    side: draft.side,
    point: draft.point,
    sharedAmericanPrice: draft.sharedAmericanPrice,
    liveAmericanPrice: draft.liveAmericanPrice,
    effectiveAmericanPrice: effective,
    effectiveBook: draft.book,
    bestPrice: best,
    rawImpliedProb: fair.rawImpliedProb,
    fairWinProb: fair.fairWinProb,
    probMethod: fair.probMethod satisfies ProbMethod,
    sides: draft.sides,
    status: draft.status,
    note: priceNote(draft.note, fair.probMethod, selected, best),
  };
}

function betterPrice(candidate: number, current: number) {
  const candidateDecimal = candidate < 0 ? 1 + 100 / -candidate : 1 + candidate / 100;
  const currentDecimal = current < 0 ? 1 + 100 / -current : 1 + current / 100;
  return candidateDecimal > currentDecimal + 0.001;
}

function bestPrice(selected: number | null, book: string | null, quotes: BookQuote[]) {
  const rows = [
    ...(selected != null && book ? [{ book, american: selected }] : []),
    ...quotes.filter((quote) => Number.isFinite(quote.american)),
  ];
  if (!rows.length) return null;
  const winner = [...rows].sort((left, right) => decimal(right.american) - decimal(left.american))[0];
  return winner ? { american: winner.american, book: winner.book } : null;
}

function decimal(american: number) {
  return american < 0 ? 1 + 100 / -american : 1 + american / 100;
}

function priceNote(
  note: string | null,
  method: ProbMethod,
  selected: number | null,
  best: { american: number; book: string } | null,
) {
  const parts = [note];
  if (selected != null && best && betterPrice(best.american, selected)) {
    parts.push(`Better price: ${formatAmerican(best.american)} at ${best.book}.`);
  }
  if (selected != null && method === 'raw-onesided') parts.push('One-sided market (includes book hold).');
  const text = parts.filter(Boolean).join(' ');
  return text || null;
}
