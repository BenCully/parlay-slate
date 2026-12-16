// Player props for one sport. The sport module supplies the markets and the ESPN lookups.
// Lines come from The Odds API event odds (same key as the slate).
// The brief is the player's ESPN game log. No extra account.
import { info } from '../core/progress.js';
import { bookLabel, BOOKS } from '../odds/books.js';
import { nameKey, type InjuryReading } from '../espn/evidence.js';
import {
  buildCoverage,
  isDirectOddsSource,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
  type BookRead,
  type OddsBook,
  type OddsOutcome,
} from '../odds/cache.js';
import { scrubText } from '../scripts/scrub.js';
import { mapPool } from '../slate/pool.js';
import { formatConfidence } from '../slate/board.js';
import { actionFromVerdict, decisionRecord } from '../slate/records.js';
import { PROPS_PROMPT_VERSION, decisionModel } from '../decisions/judge.js';
import type { DecisionAction, SavedDecision, SavedTeamMark, SourceCoverage } from '../shared/saved-slate.js';
import { kickoffCell } from '../slate/window.js';
import type { PlayerRef } from '../espn/players.js';
import { LEGACY_POLICY, assertPolicyWithinBounds, type GatePolicy } from '../shared/risk.js';
import { formatGate } from '../slate/gate-copy.js';
import { implied } from '../shared/parlay-math.js';

// The gates live in shared/risk.ts. Do not copy a number here.

export type YesCopy = {
  slip: (who: string, price: string) => string;
  thing: string;
  claim: (player: string, opponent: string, when: string) => string;
};

export type MarketInfo = {
  market: string;
  label: string;
  phrase: string;
  stat: string;
  yes?: YesCopy;
};

export type SlateGame = {
  eventId: string;
  home: string;
  away: string;
  commence: string;
  homeImplied: number;
  awayImplied: number;
};

export type PropCheck = {
  verdict: 'supported' | 'contradicted' | 'unsupported';
  confidence: number;
  status: 'ready' | 'review';
  probabilities?: Partial<Record<'supported' | 'contradicted' | 'unsupported', number>>;
  /** Provider metadata for the call that produced this check (R13). */
  providerModel?: string | null;
  usage?: { inputTokens: number | null; outputTokens: number | null } | null;
  providerConfidence?: number | null;
  executionMs?: number | null;
};

type Claim = { id: string; claim: string; evidence: string };

type SideName = 'Over' | 'Under' | 'Yes';

type Posted = {
  playerName: string;
  point: number | null;
  overPrice: number | null;
  underPrice: number | null;
  yesPrice: number | null;
  book: string;
};

type Brief = {
  evidence: string;
  blurb: string;
  observedAt: string;
  injury: InjuryReading;
  /** Logged games behind the sentence. Null when ESPN had no log. */
  sampleGames: number | null;
};

/** A take needs this many prior games. The sample gate lives in shared/risk.ts. */

/** One injury lookup sentence. Only a successful, relevant lookup may read as
 *  clean health; a failed or unmatched report says the status is unknown (R02). */
function injurySentence(playerName: string, team: string, reading: InjuryReading) {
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
type QuoteRead = { at: string | null; state: 'cached' | 'live' };

type YardRow = {
  kind: 'yard';
  eventId: string;
  team: string;
  opponent: string;
  home: boolean;
  commence: string;
  player: PlayerRef;
  info: MarketInfo;
  point: number;
  overPrice: number;
  underPrice: number;
  overId: string;
  underId: string;
  overBrief: Brief;
  underBrief: Brief;
  book: string;
  quote: QuoteRead;
};

type SingleRow = {
  kind: 'single';
  eventId: string;
  team: string;
  opponent: string;
  home: boolean;
  commence: string;
  player: PlayerRef;
  info: MarketInfo;
  side: SideName;
  point: number | null;
  price: number;
  implied: number;
  id: string;
  extra: boolean;
  brief: Brief;
  book: string;
  quote: QuoteRead;
};

type MissingRow = {
  kind: 'missing';
  team: string;
  /** The game's event id, so the compare key carries the event (R14). */
  eventId: string;
  label: string;
  reason: string;
  commence: string;
  quote: QuoteRead;
};

/** One market's lines for one team: the first book in BOOKS order whose posted
 *  lines match a roster player, with the lines from that one book so Over and
 *  Under stay paired at one book, one player, and one point (R06). */
type TeamMarket = {
  lines: Posted[];
  /** True when any book posted this market, matched or not. */
  posted: boolean;
};

type Built = YardRow | SingleRow | MissingRow;

function priceText(price: number) {
  return `${price > 0 ? '+' : ''}${price}`;
}

function points(value: number) {
  return value.toFixed(1);
}

function nick(name: string) {
  return name.split(' ').at(-1) ?? name;
}

function namedTeam(name: string, label: (name: string) => string, profile: PropProfile) {
  const who = label(name);
  return profile.teamShort ? who : `the ${who}`;
}

function kickoffLabel(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function postedLines(outcomes: OddsOutcome[], book: string): Posted[] {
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
function teamMarketLines(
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

export function pickExtra<T extends { implied: number; market: string; player: string }>(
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

export type PropProfile = {
  sport: string;
  markets: string[];
  core: MarketInfo[];
  extra: MarketInfo[];
  title: string;
  note: string;
  logLabel?: string;
  loadRosters: (teamNames: string[]) => Promise<{
    match: (team: string, player: string) => PlayerRef | null;
    failed: string[];
  }>;
  injuryFor: (teamName: string, playerName: string, kickoffMs?: number) => Promise<InjuryReading>;
  recentStat: (
    player: PlayerRef,
    stat: string,
    phrase: string,
    /** Kickoff instant; log rows at or after it are excluded (R03). */
    cutoff?: number,
  ) => Promise<(side: 'over' | 'under' | 'yes', point: number | null) => { text: string; games: number | null }>;
  allowOneSide?: boolean;
  teamShort?: (name: string) => Promise<string | null>;
  /** ESPN id, abbreviation, and logo href. Opening a saved slate does not call this. */
  teamMark?: (name: string) => Promise<SavedTeamMark | null>;
  realExtra: (option: {
    market: string;
    side: 'Over' | 'Under' | 'Yes';
    posted: { point: number | null };
    ref: PlayerRef;
  }) => boolean;
  featureExtra: (option: { market: string; ref: PlayerRef }, featured: Set<string>) => boolean;
  /** Soccer may leave the featured block. Other sports stay on a featured player, or the kicker. */
  extraFallback?: boolean;
};

async function fetchEvent(eventId: string, profile: PropProfile, cacheOnly: boolean) {
  const url =
    `https://api.the-odds-api.com/v4/sports/${profile.sport}/events/${eventId}/odds` +
    `?regions=us&oddsFormat=american&markets=${profile.markets.join(',')}`;
  const result = await oddsGet(url, undefined, { cacheOnly });
  if (result.skipped) return { skipped: true as const };
  if (!result.body || Array.isArray(result.body)) throw new Error('Odds API returned an unexpected payload.');
  return {
    skipped: false as const,
    body: result.body,
    remaining: result.cached ? null : result.remaining,
    cached: result.cached,
    savedAt: result.savedAt,
    omitted: result.omitted ?? [],
    reads: result.reads ?? [],
    used: oddsRequestSource(url),
  };
}

function support(check: PropCheck) {
  return check.probabilities?.supported ?? check.confidence;
}

function sideLabel(check: PropCheck | undefined, policy: GatePolicy = LEGACY_POLICY) {
  if (!check) return 'No call';
  const confidence = formatConfidence(check.confidence, policy);
  if (check.verdict === 'supported' && check.status === 'ready') return `Take ${confidence}`;
  if (check.verdict === 'supported') return `Lean ${confidence}`;
  return `Pass ${confidence}`;
}

function gateSentence(check: PropCheck | undefined, thing: string, policy: GatePolicy = LEGACY_POLICY) {
  if (!check) return 'Verify did not return a decision.';
  const confidence = formatConfidence(check.confidence, policy);
  const gate = formatGate(policy.verifyMin);
  if (check.verdict === 'supported' && check.status === 'ready')
    return `Verify supports the ${thing} at ${confidence}, which clears ${gate}.`;
  if (check.verdict === 'supported') return `Verify leans toward the ${thing} at ${confidence}, short of ${gate}.`;
  if (check.verdict === 'contradicted') return `Verify says the log cuts against the ${thing} at ${confidence}.`;
  return `Verify says the log does not establish the ${thing} at ${confidence}.`;
}

function lineText(label: string, side: SideName, point: number | null, price: number) {
  if (point == null || side === 'Yes') return `${label} ${priceText(price)}`;
  return `${label} ${side.toLowerCase()} ${points(point)} (${priceText(price)})`;
}

function slipText(
  player: string,
  info: MarketInfo,
  side: SideName,
  point: number | null,
  price: number,
  check: PropCheck | undefined,
) {
  if (check?.verdict !== 'supported') return 'Pass';
  const verb = check.status === 'ready' ? 'Take' : 'Lean';
  const who = nick(player);
  if (info.yes && (point == null || side === 'Yes'))
    return info.yes.slip(who, priceText(price)).replace(/^Take /, `${verb} `);
  return `${verb} ${who} ${side.toLowerCase()} ${points(point ?? 0)} ${info.label.toLowerCase()}`;
}

function thingFor(info: MarketInfo, side: SideName) {
  if (side === 'Yes') return info.yes?.thing ?? 'anytime touchdown';
  return `${side.toLowerCase()} ${info.label.toLowerCase()}`;
}

export async function loadPropBoard(games: SlateGame[], profile: PropProfile, policy: GatePolicy = LEGACY_POLICY) {
  policy = assertPolicyWithinBounds(policy);
  const notes: string[] = [];
  let remaining: number | null = null;
  let cachedGames = 0;
  let skipped = 0;
  if (!games.length) {
    return {
      claims: [] as Claim[],
      remaining,
      claimOf: new Map<string, string>(),
      async finish(_checks: Array<PropCheck & { id: string }>, problem?: string) {
        return finishBoard(
          [],
          new Map(),
          problem ? [problem, 'No upcoming games to price.'] : ['No upcoming games to price.'],
          profile,
          new Map(),
          new Map(),
          undefined,
          policy,
        );
      },
    };
  }

  const what = profile.logLabel ? `${profile.logLabel} player props` : 'player props';
  info(`Pulling ${what} for ${games.length} game${games.length === 1 ? '' : 's'}...`, {
    stage: 'props',
  });
  const reads: BookRead[] = [];
  let used: string | null = null;
  const events = await mapPool(games, 3, async (game) => {
    try {
      const result = await fetchEvent(game.eventId, profile, false);
      if (result.skipped) {
        skipped += 1;
        return {
          game,
          books: [] as OddsBook[],
          error: '',
          skipped: true,
          quote: { at: null, state: 'live' as const },
        };
      }
      if (result.cached) cachedGames += 1;
      else if (result.remaining != null) remaining = result.remaining;
      if (result.omitted?.length) notes.push(result.omitted.join(' '));
      reads.push(...result.reads);
      used ??= result.used;
      return {
        game,
        books: result.body.bookmakers,
        error: '',
        skipped: false,
        quote: {
          at: result.savedAt || null,
          state: (result.cached ? 'cached' : 'live') as 'cached' | 'live',
        },
      };
    } catch (error) {
      const message = scrubText(error instanceof Error ? error.message : 'props request failed');
      return {
        game,
        books: [] as OddsBook[],
        error: message,
        skipped: false,
        quote: { at: null, state: 'live' as const },
      };
    }
  });

  const teamNames = [...new Set(games.flatMap((game) => [game.home, game.away]))];
  const shorts = new Map<string, string>();
  if (profile.teamShort) {
    const found = await Promise.all(teamNames.map(async (name) => [name, await profile.teamShort!(name)] as const));
    for (const [name, short] of found) if (short) shorts.set(name, short);
  }
  const label = (name: string) => shorts.get(name) ?? nick(name);
  const rosters = await profile.loadRosters(teamNames);
  const failedRosters = new Set(rosters.failed);
  if (rosters.failed.length) {
    notes.push(`ESPN roster missing for ${rosters.failed.map(nick).join(', ')}.`);
  }

  if (skipped) {
    const left = remaining == null ? '' : ` ${remaining} credits remaining.`;
    const line = `Skipped ${skipped} prop board${skipped === 1 ? '' : 's'}.${left}`;
    info(line, { stage: 'props' });
    notes.push(line);
  }

  const jobs = events.flatMap((event) => {
    if (event.skipped) return [];
    if (event.error) {
      notes.push(`${nick(event.game.away)} at ${nick(event.game.home)}: ${event.error}.`);
      return [];
    }
    const teams = [
      {
        name: event.game.away,
        home: false,
        implied: event.game.awayImplied,
        opponent: event.game.home,
      },
      {
        name: event.game.home,
        home: true,
        implied: event.game.homeImplied,
        opponent: event.game.away,
      },
    ].sort((a, b) => b.implied - a.implied);
    return teams.map((team) => ({
      game: event.game,
      team,
      books: event.books,
      quote: event.quote,
      rosterFailed: failedRosters.has(team.name),
    }));
  });
  const built = await mapPool(jobs, 6, async (job) => {
    const markets = new Map(
      profile.markets.map((market) => {
        return [market, teamMarketLines(job.books, market, job.team.name, rosters.match)] as const;
      }),
    );
    const core = await Promise.all(
      profile.core.map((info) =>
        coreRow(
          job.game,
          job.team,
          info,
          markets.get(info.market) ?? { lines: [], posted: false },
          rosters.match,
          profile,
          label,
          job.quote,
          job.rosterFailed,
        ),
      ),
    );
    const featured = new Set(core.flatMap((row) => (row.kind === 'missing' ? [] : [nameKey(row.player.name)])));
    const extra = await extraRow(
      job.game,
      job.team,
      markets,
      rosters.match,
      featured,
      profile,
      label,
      job.quote,
      job.rosterFailed,
    );
    return [...core, extra];
  });

  const claims = built.flat().flatMap(claimsFor);
  const claimOf = new Map(claims.map((claim) => [claim.id, claim.claim]));
  if (cachedGames) {
    const replay = oddsReplayDay();
    const requests = `prop request${games.length === 1 ? '' : 's'}`;
    info(
      replay
        ? `Odds cache hit for ${cachedGames} of ${games.length} ${requests} saved on ${replay}. Nothing was fetched.`
        : `Odds cache hit for ${cachedGames} of ${games.length} ${requests}.`,
    );
    const source = oddsSource();
    const label = oddsSourceLabel(source);
    notes.push(
      replay
        ? `${cachedGames} of ${games.length} prop boards used odds saved on ${replay}.`
        : isDirectOddsSource(source)
          ? `${cachedGames} of ${games.length} prop boards used cached ${label} prices. npm start -- --fresh reads ${label} again.`
          : `${cachedGames} of ${games.length} prop boards used saved Odds API prices. A run without that source reads the books.`,
    );
  }
  return {
    claims,
    remaining,
    claimOf,
    async finish(checks: Array<PropCheck & { id: string }>, problem?: string) {
      const verdicts = new Map(checks.map((check) => [check.id, check]));
      // One quote time per tab: the latest read across the games (R15).
      const at =
        events
          .map((event) => event.quote.at)
          .reduce(
            (latest, at) => (at != null && (latest == null || Date.parse(at) > Date.parse(latest)) ? at : latest),
            null as string | null,
          ) ?? new Date().toISOString();
      const coverage = reads.length
        ? buildCoverage({ configured: oddsSource(), used: used ?? oddsSource(), reads, at })
        : undefined;
      const quoted = events.filter((event) => !event.skipped && !event.error);
      const maxAt = quoted
        .map((event) => event.quote.at)
        .reduce(
          (latest, at) => (at != null && (latest == null || Date.parse(at) > Date.parse(latest)) ? at : latest),
          null as string | null,
        );
      // No quoted event means no read happened: leave oddsAt/cached absent
      // (unknown) instead of asserting a live read that never occurred.
      const quote =
        quoted.length > 0
          ? { oddsAt: maxAt, cached: quoted.every((event) => event.quote.state === 'cached') }
          : undefined;
      return finishBoard(
        built,
        verdicts,
        problem ? [problem, ...notes] : notes,
        profile,
        shorts,
        claimOf,
        coverage,
        policy,
        quote,
      );
    },
  };
}

function claimsFor(row: Built): Claim[] {
  if (row.kind === 'missing') return [];
  if (row.kind === 'single') {
    return [
      {
        id: row.id,
        claim: claimText(row.player.name, row.info, row.side, row.point, row.opponent, row.commence),
        evidence: row.brief.evidence,
      },
    ];
  }
  return [
    {
      id: row.overId,
      claim: claimText(row.player.name, row.info, 'Over', row.point, row.opponent, row.commence),
      evidence: row.overBrief.evidence,
    },
    {
      id: row.underId,
      claim: claimText(row.player.name, row.info, 'Under', row.point, row.opponent, row.commence),
      evidence: row.underBrief.evidence,
    },
  ];
}

function claimText(
  player: string,
  info: MarketInfo,
  side: SideName,
  point: number | null,
  opponent: string,
  commence: string,
) {
  const when = kickoffLabel(commence);
  if (info.yes && (info.market === 'player_anytime_td' || side === 'Yes')) {
    return info.yes.claim(player, opponent, when);
  }
  const word = side === 'Over' ? 'more than' : 'fewer than';
  return `${player} has ${word} ${points(point ?? 0)} ${info.phrase} against ${opponent} on ${when}.`;
}

async function describe(
  player: PlayerRef,
  info: MarketInfo,
  side: 'over' | 'under' | 'yes',
  point: number | null,
  team: string,
  opponent: string,
  home: boolean,
  commence: string,
  profile: PropProfile,
): Promise<Brief> {
  const [stat, injury] = await Promise.all([
    profile.recentStat(player, info.stat, info.phrase, Date.parse(commence)),
    profile.injuryFor(team, player.name, Date.parse(commence)),
  ]);
  const place = home ? 'at home' : 'on the road';
  const when = kickoffLabel(commence);
  const health = injurySentence(player.name, team, injury);
  const line = stat(side, point);
  const blurb = `${health} ${line.text}`;
  return {
    blurb,
    evidence: `${player.name} (${player.pos || 'player'}), ${team}, ${place} against ${opponent}, ${when}. ${blurb}`,
    observedAt: new Date().toISOString(),
    injury,
    sampleGames: line.games,
  };
}

async function coreRow(
  game: SlateGame,
  team: { name: string; home: boolean; opponent: string },
  info: MarketInfo,
  market: TeamMarket,
  match: (team: string, player: string) => PlayerRef | null,
  profile: PropProfile,
  label: (name: string) => string,
  quote: QuoteRead,
  rosterFailed: boolean,
): Promise<Built> {
  // Lines already come from the first book whose posted lines match this team
  // (R06); the roster match runs again to pair each line with its player.
  const matched = market.lines.flatMap((line) => {
    const player = match(team.name, line.playerName);
    return player ? [{ line, player }] : [];
  });
  if (!matched.length) {
    // A failed roster read cannot say the book posted nothing (R02). A posted
    // market that matched nobody is a different failure from one nobody
    // posted (R06).
    if (!market.posted) {
      const reason = `No ${info.label.toLowerCase()} line was posted for a ${label(team.name)} player.`;
      return {
        kind: 'missing',
        team: team.name,
        eventId: game.eventId,
        label: info.label,
        reason,
        commence: game.commence,
        quote,
      };
    }
    const reason = rosterFailed
      ? `The ${label(team.name)} roster was unavailable on ESPN, so a posted line could not be matched to a player.`
      : `A ${info.label.toLowerCase()} line was posted, but no posted player matched the ${label(team.name)} roster on ESPN.`;
    return {
      kind: 'missing',
      team: team.name,
      eventId: game.eventId,
      label: info.label,
      reason,
      commence: game.commence,
      quote,
    };
  }
  if (info.yes) {
    const priced = matched
      .flatMap((row) => {
        const yes = row.line.yesPrice;
        const touchdownOver = row.line.overPrice != null && row.line.underPrice == null ? row.line.overPrice : null;
        const price = yes ?? touchdownOver;
        return price == null ? [] : [{ row, price }];
      })
      .sort((a, b) => (implied(b.price) ?? 0) - (implied(a.price) ?? 0));
    const best = priced[0];
    if (!best) {
      const reason =
        info.market === 'player_anytime_td'
          ? `No anytime touchdown price was posted for ${namedTeam(team.name, label, profile)}.`
          : `No ${info.label.toLowerCase()} price was posted for ${namedTeam(team.name, label, profile)}.`;
      return {
        kind: 'missing',
        team: team.name,
        eventId: game.eventId,
        label: info.label,
        reason,
        commence: game.commence,
        quote,
      };
    }
    const price = best.price;
    return {
      kind: 'single',
      eventId: game.eventId,
      team: team.name,
      opponent: team.opponent,
      home: team.home,
      commence: game.commence,
      player: best.row.player,
      info,
      side: 'Yes',
      point: null,
      price,
      implied: implied(price) ?? 0,
      id: idFor(game.eventId, info.market, best.row.player.name, 'yes'),
      extra: false,
      book: best.row.line.book,
      quote,
      brief: await describe(
        best.row.player,
        info,
        'yes',
        null,
        team.name,
        team.opponent,
        team.home,
        game.commence,
        profile,
      ),
    };
  }
  const best = matched
    .filter((row) => row.line.point != null && row.line.overPrice != null && row.line.underPrice != null)
    .sort((a, b) => b.line.point! - a.line.point!)[0];
  if (!best && profile.allowOneSide) {
    const oneSided: { row: (typeof matched)[number]; side: 'Over' | 'Under'; price: number }[] = [];
    for (const row of matched) {
      if (row.line.point == null) continue;
      if (row.line.overPrice != null && row.line.underPrice == null)
        oneSided.push({ row, side: 'Over', price: row.line.overPrice });
      else if (row.line.underPrice != null && row.line.overPrice == null)
        oneSided.push({ row, side: 'Under', price: row.line.underPrice });
    }
    oneSided.sort((a, b) => b.row.line.point! - a.row.line.point! || (implied(b.price) ?? 0) - (implied(a.price) ?? 0));
    const picked = oneSided[0];
    if (picked) {
      const sideWord = picked.side === 'Over' ? 'over' : 'under';
      return {
        kind: 'single',
        eventId: game.eventId,
        team: team.name,
        opponent: team.opponent,
        home: team.home,
        commence: game.commence,
        player: picked.row.player,
        info,
        side: picked.side,
        point: picked.row.line.point,
        price: picked.price,
        implied: implied(picked.price) ?? 0,
        id: idFor(game.eventId, info.market, picked.row.player.name, sideWord),
        extra: false,
        book: picked.row.line.book,
        quote,
        brief: await describe(
          picked.row.player,
          info,
          sideWord,
          picked.row.line.point,
          team.name,
          team.opponent,
          team.home,
          game.commence,
          profile,
        ),
      };
    }
  }
  if (!best)
    return {
      kind: 'missing',
      team: team.name,
      eventId: game.eventId,
      label: info.label,
      reason: `No ${info.label.toLowerCase()} over/under was posted for ${namedTeam(team.name, label, profile)}.`,
      commence: game.commence,
      quote,
    };
  const [overBrief, underBrief] = await Promise.all([
    describe(best.player, info, 'over', best.line.point, team.name, team.opponent, team.home, game.commence, profile),
    describe(best.player, info, 'under', best.line.point, team.name, team.opponent, team.home, game.commence, profile),
  ]);
  return {
    kind: 'yard',
    eventId: game.eventId,
    team: team.name,
    opponent: team.opponent,
    home: team.home,
    commence: game.commence,
    player: best.player,
    info,
    point: best.line.point!,
    overPrice: best.line.overPrice!,
    underPrice: best.line.underPrice!,
    overId: idFor(game.eventId, info.market, best.player.name, 'over'),
    underId: idFor(game.eventId, info.market, best.player.name, 'under'),
    overBrief,
    underBrief,
    book: best.line.book,
    quote,
  };
}

type ExtraOption = {
  implied: number;
  market: string;
  player: string;
  info: MarketInfo;
  posted: Posted;
  ref: PlayerRef;
  side: 'Over' | 'Under' | 'Yes';
  price: number;
};

async function extraRow(
  game: SlateGame,
  team: { name: string; home: boolean; opponent: string },
  markets: Map<string, TeamMarket>,
  match: (team: string, player: string) => PlayerRef | null,
  featured: Set<string>,
  profile: PropProfile,
  label: (name: string) => string,
  quote: QuoteRead,
  rosterFailed: boolean,
): Promise<Built> {
  const options: ExtraOption[] = [];
  for (const info of profile.extra) {
    for (const posted of markets.get(info.market)?.lines ?? []) {
      const ref = match(team.name, posted.playerName);
      if (!ref) continue;
      if (info.yes) {
        if (posted.yesPrice == null) continue;
        options.push({
          implied: implied(posted.yesPrice) ?? 0,
          market: info.market,
          player: ref.name,
          info,
          posted,
          ref,
          side: 'Yes',
          price: posted.yesPrice,
        });
        continue;
      }
      if (posted.point == null) continue;
      const sides: { side: 'Over' | 'Under'; price: number | null }[] = [
        { side: 'Over', price: posted.overPrice },
        { side: 'Under', price: posted.underPrice },
      ];
      for (const side of sides) {
        if (side.price == null) continue;
        options.push({
          implied: implied(side.price) ?? 0,
          market: info.market,
          player: ref.name,
          info,
          posted,
          ref,
          side: side.side,
          price: side.price,
        });
      }
    }
  }
  const real = options.filter((option) => profile.realExtra(option));
  const featuredReal = real.filter((option) => profile.featureExtra(option, featured));
  const tiers = profile.extraFallback ? [featuredReal, real, options] : [featuredReal];
  const picked = pickLayeredExtra(team.name, tiers);
  if (!picked) {
    const reason = rosterFailed
      ? `The ${label(team.name)} roster was unavailable on ESPN, so no extra could be matched.`
      : `No featured player had a usable extra for ${namedTeam(team.name, label, profile)}.`;
    return {
      kind: 'missing',
      team: team.name,
      eventId: game.eventId,
      label: 'Extra',
      reason,
      commence: game.commence,
      quote,
    };
  }
  const sideWord = picked.side === 'Over' ? 'over' : picked.side === 'Under' ? 'under' : 'yes';
  return {
    kind: 'single',
    eventId: game.eventId,
    team: team.name,
    opponent: team.opponent,
    home: team.home,
    commence: game.commence,
    player: picked.ref,
    info: picked.info,
    side: picked.side,
    point: picked.posted.point,
    price: picked.price,
    implied: picked.implied,
    id: idFor(game.eventId, picked.market, picked.ref.name, sideWord),
    extra: true,
    book: picked.posted.book,
    quote,
    brief: await describe(
      picked.ref,
      picked.info,
      sideWord,
      picked.posted.point,
      team.name,
      team.opponent,
      team.home,
      game.commence,
      profile,
    ),
  };
}

function idFor(eventId: string, market: string, player: string, side: string) {
  return `${eventId}:${market}:${nameKey(player)}:${side}`;
}

async function finishBoard(
  groups: Built[][],
  verdicts: Map<string, PropCheck>,
  notes: string[],
  profile: PropProfile,
  shorts: Map<string, string>,
  claimOf: Map<string, string>,
  coverage?: SourceCoverage,
  policy: GatePolicy = LEGACY_POLICY,
  quote?: { oddsAt: string | null; cached: boolean },
) {
  const rows = groups.map((group) => group.map((row) => paint(row, verdicts, shorts, policy)));
  const marks = await propMarks(groups, profile);
  const decisions = groups.flat().map((row) => propDecision(row, verdicts, shorts, marks, profile, claimOf, policy));
  const extra = notes.filter(Boolean);
  return {
    title: profile.title,
    groups: rows,
    decisions,
    availability: rows.length ? ('ready' as const) : ('empty' as const),
    note: [...new Set([profile.note, ...extra].filter(Boolean))].join(' '),
    ...(coverage ? { sourceCoverage: coverage } : {}),
    // Both fields ride together: a cached/live claim with no read timestamp
    // behind it (every quoted read missing its time) is not recorded at all.
    ...(quote?.oddsAt ? { oddsAt: quote.oddsAt, cached: quote.cached } : {}),
  };
}

async function propMarks(groups: Built[][], profile: PropProfile) {
  const marks = new Map<string, SavedTeamMark>();
  if (!profile.teamMark) return marks;
  const names = [...new Set(groups.flat().flatMap((row) => [row.team, opponentOf(row)].filter(Boolean)))];
  await Promise.all(
    names.map(async (name) => {
      const mark = await profile.teamMark?.(name);
      if (mark?.espnId) marks.set(name, mark);
    }),
  );
  return marks;
}

function sampleSentence(games: number, sampleMin = LEGACY_POLICY.propMinSampleGames) {
  const word = games === 1 ? 'game' : 'games';
  return `Only ${games} prior ${word} in the ESPN log; a take needs at least ${sampleMin}, so this is a lean.`;
}

/** A supported verify at the verify gate stays a lean when the log is shorter than the sample gate.
 *  Verdict and confidence are left as Verify returned them. */
export function applySampleGate(input: {
  sampleGames: number | null | undefined;
  action: DecisionAction;
  label: string;
  slip: string;
  eligibility: string;
  comment: string;
  sampleMin?: number;
}) {
  const games = input.sampleGames;
  const sampleMin = input.sampleMin ?? LEGACY_POLICY.propMinSampleGames;
  if (games == null || games <= 0 || games >= sampleMin || input.action !== 'take') return input;
  const sentence = sampleSentence(games, sampleMin);
  const label = /^Lean\b/.test(input.label)
    ? input.label
    : input.label.replace(/^Take\b/, 'Lean').replace(/^Ready\b/, 'Lean');
  const slip = /^Lean\b/.test(input.slip) ? input.slip : input.slip.replace(/^Take\b/, 'Lean');
  return {
    ...input,
    action: 'lean' as const,
    label,
    slip,
    eligibility: input.eligibility.includes(sentence) ? input.eligibility : `${input.eligibility} ${sentence}`.trim(),
    comment: input.comment.includes(sentence)
      ? input.comment
      : input.comment
        ? `${input.comment} ${sentence}`
        : sentence,
  };
}

function propDecision(
  row: Built,
  verdicts: Map<string, PropCheck>,
  shorts: Map<string, string>,
  marks: Map<string, SavedTeamMark>,
  profile: PropProfile,
  claimOf: Map<string, string>,
  policy: GatePolicy = LEGACY_POLICY,
): SavedDecision {
  const painted = paint(row, verdicts, shorts, policy);
  const team = shorts.get(row.team) ?? nick(row.team);
  // Props skip rerank, so the rerank gates do not apply. The verify gate does.
  const prov = {
    sport: profile.sport,
    league: null as string | null,
    provider: decisionModel(),
    promptVersion: PROPS_PROMPT_VERSION,
    gates: {
      favoriteMin: null,
      rerankMin: null,
      topK: null,
      verifyMin: policy.verifyMin,
      ticketSizes: null,
      maxTickets: null,
      propMinSampleGames: policy.propMinSampleGames,
    },
    quoteAt: row.quote.at,
    quoteState: row.quote.state,
  };
  const metaOf = (check: PropCheck | undefined) => {
    const probabilities =
      check?.probabilities && Object.keys(check.probabilities).length
        ? ({ ...check.probabilities } as Record<string, number>)
        : null;
    return {
      providerModel: check?.providerModel ?? null,
      usage: check?.usage ?? null,
      executionMs: check?.executionMs ?? null,
      providerConfidence: check?.providerConfidence ?? null,
      probabilities,
      chosenProbability: check ? (probabilities?.[check.verdict] ?? check.confidence) : null,
      dropReason: null as 'gate' | 'cap' | null,
    };
  };
  if (row.kind === 'missing') {
    return decisionRecord({
      id: `${row.team}:${row.label}:missing`,
      eventId: row.eventId,
      market: 'prop',
      marketKey: null,
      matchup: team,
      team,
      opponent: '',
      player: null,
      side: null,
      point: null,
      kickoff: row.commence,
      book: null,
      americanPrice: null,
      implied: null,
      action: 'no-line',
      actionLabel: painted[4] ?? 'No line',
      slip: painted[5] ?? 'Pass',
      comment: row.reason,
      relevance: null,
      verdict: null,
      confidence: null,
      eligibility: row.reason,
      warning: row.reason,
      ...prov,
      providerModel: null,
      usage: null,
      executionMs: null,
      providerConfidence: null,
      probabilities: null,
      chosenProbability: null,
      dropReason: null,
      quotedAlternatives: [],
      claim: null,
      evidenceObservedAt: null,
      evidenceCutoff: row.commence,
      ...markFields(marks, row.team, ''),
    });
  }
  const check = row.kind === 'single' ? verdicts.get(row.id) : undefined;
  const yardOver = row.kind === 'yard' ? verdicts.get(row.overId) : undefined;
  const yardUnder = row.kind === 'yard' ? verdicts.get(row.underId) : undefined;
  const underWins = row.kind === 'yard' && (yardUnder ? support(yardUnder) : -1) > (yardOver ? support(yardOver) : -1);
  const side = row.kind === 'yard' ? (underWins ? 'Under' : 'Over') : row.side;
  const price = row.kind === 'yard' ? (underWins ? row.underPrice : row.overPrice) : row.price;
  const point = row.point;
  const active = row.kind === 'yard' ? (underWins ? yardUnder : yardOver) : check;
  const player = row.player.name;
  const chosenId = row.kind === 'single' ? row.id : underWins ? row.underId : row.overId;
  const chosenBrief = row.kind === 'single' ? row.brief : underWins ? row.underBrief : row.overBrief;
  const observedAt = chosenBrief.observedAt;
  const gated = applySampleGate({
    sampleGames: chosenBrief.sampleGames,
    sampleMin: policy.propMinSampleGames,
    action: active ? actionFromVerdict(active.verdict, active.status, false, false, false) : 'no-call',
    label: painted[4] ?? 'No call',
    slip: painted[5] ?? 'Pass',
    eligibility: gateSentence(active, thingFor(row.info, side), policy),
    comment: painted[6] ?? '',
  });
  return decisionRecord({
    id: chosenId,
    eventId: row.eventId,
    market: 'prop',
    marketKey: row.info.market,
    matchup: `${team} vs ${shorts.get(row.opponent) ?? nick(row.opponent)}`,
    team,
    opponent: row.opponent,
    player,
    side,
    point,
    kickoff: row.commence,
    book: row.book,
    americanPrice: price,
    implied: implied(price),
    action: gated.action,
    actionLabel: gated.label,
    slip: gated.slip,
    comment: gated.comment,
    relevance: null,
    verdict: active?.verdict ?? null,
    confidence: active?.confidence ?? null,
    eligibility: gated.eligibility,
    evidence: row.kind === 'single' ? row.brief.evidence : underWins ? row.underBrief.evidence : row.overBrief.evidence,
    warning: injuryWarningOf(chosenBrief.injury),
    ...prov,
    ...metaOf(active),
    quotedAlternatives: [],
    claim: claimOf.get(chosenId) ?? null,
    evidenceObservedAt: observedAt,
    evidenceCutoff: row.commence,
    ...markFields(marks, row.team, row.opponent),
  });
}

function opponentOf(row: Built) {
  return row.kind === 'missing' ? '' : row.opponent;
}

function markFields(marks: Map<string, SavedTeamMark>, team: string, opponent: string) {
  const teamMark = marks.get(team);
  const opponentMark = opponent ? marks.get(opponent) : undefined;
  return {
    ...(teamMark ? { teamMark } : {}),
    ...(opponentMark ? { opponentMark } : {}),
  };
}

function paint(
  row: Built,
  verdicts: Map<string, PropCheck>,
  shorts: Map<string, string>,
  policy: GatePolicy = LEGACY_POLICY,
): string[] {
  const team = shorts.get(row.team) ?? nick(row.team);
  const when = kickoffCell(row.commence);
  if (row.kind === 'missing') return [team, when, '', row.label, 'No line', 'Pass', row.reason];
  if (row.kind === 'yard') {
    const over = verdicts.get(row.overId);
    const under = verdicts.get(row.underId);
    const underWins = (under ? support(under) : -1) > (over ? support(over) : -1);
    const side: SideName = underWins ? 'Under' : 'Over';
    const price = underWins ? row.underPrice : row.overPrice;
    const check = underWins ? under : over;
    const brief = underWins ? row.underBrief : row.overBrief;
    const gated = applySampleGate({
      sampleGames: brief.sampleGames,
      sampleMin: policy.propMinSampleGames,
      action: check ? actionFromVerdict(check.verdict, check.status, false, false, false) : 'no-call',
      label: sideLabel(check, policy),
      slip: slipText(row.player.name, row.info, side, row.point, price, check),
      eligibility: '',
      comment: comment(row, side, row.point, price, check, false, brief.blurb, shorts, policy),
    });
    return [
      team,
      when,
      row.player.name,
      lineText(row.info.label, side, row.point, price),
      gated.label,
      gated.slip,
      gated.comment,
    ];
  }
  const check = verdicts.get(row.id);
  const chance = row.extra ? ` Priced at ${(row.implied * 100).toFixed(1)}%, the extra stat for the ${team}.` : '';
  const gated = applySampleGate({
    sampleGames: row.brief.sampleGames,
    sampleMin: policy.propMinSampleGames,
    action: check ? actionFromVerdict(check.verdict, check.status, false, false, false) : 'no-call',
    label: sideLabel(check, policy),
    slip: slipText(row.player.name, row.info, row.side, row.point, row.price, check),
    eligibility: '',
    comment: `${comment(row, row.side, row.point, row.price, check, row.extra, row.brief.blurb, shorts, policy)}${chance}`,
  });
  return [
    team,
    when,
    row.player.name,
    lineText(row.info.label, row.side, row.point, row.price),
    gated.label,
    gated.slip,
    gated.comment,
  ];
}

function comment(
  row: YardRow | SingleRow,
  side: SideName,
  point: number | null,
  price: number,
  check: PropCheck | undefined,
  extra: boolean,
  blurb: string,
  shorts: Map<string, string>,
  policy: GatePolicy = LEGACY_POLICY,
) {
  const place = row.home ? 'at home' : 'on the road';
  const lead = extra ? 'Extra. ' : '';
  const opponent = shorts.get(row.opponent);
  const versus = opponent ?? `the ${nick(row.opponent)}`;
  return `${lead}${row.player.name} (${row.player.pos || 'player'}) ${lineText(row.info.label, side, point, price)}, ${place} vs ${versus}. ${blurb} ${gateSentence(check, thingFor(row.info, side), policy)} Line is ${row.book}.`;
}
