// Grade one saved slate's structured decisions against final results.
//
// Matching reuses the review matcher (`matchLeg`: ESPN team ids first, then
// the nameKey/alias rules, within a day and a same-day window, so a
// doubleheader's two events are never silently conflated - an ambiguous
// match reads `unknown`). Settlement itself is `settlement.ts`, which wraps
// the review pure graders.
import { matchLeg, sameTeam } from '../review/match.js';
import type { EventResult } from '../review/outcomes/provider.js';
import type { PlayerStatLine } from '../review/prop-stats.js';
import { easternDay } from '../slate/window.js';
import { SPORTS } from '../sports/index.js';
import type { CollectedDecision, CollectedTicket } from './collect.js';
import type { ResultsProvider } from './provider.js';
import {
  GRADER_VERSION,
  isSettledResult,
  type SettlementProvenance,
  type SettlementResult,
  settleDecision,
  settleTicketOutcome,
} from './settlement.js';

export type GradedPick = {
  id: string;
  result: SettlementResult;
  actualValue: number | null;
  actualText: string | null;
  provenance: SettlementProvenance;
};

export type GradedTicket = {
  id: string;
  result: SettlementResult;
  legs: { decisionId: string | null; result: SettlementResult }[];
  effectiveLegCount: number;
  settledDecimal: number | null;
  settledAmerican: number | null;
  netUnits: number;
};

export type GradeFile = {
  day: string;
  model: string;
  gradedAt: string;
  graderVersion: string;
  picks: GradedPick[];
  tickets: GradedTicket[];
};

/** League/sport spellings a saved row may carry, mapped to their odds key. */
const ODDS_KEY_ALIASES: Record<string, string> = {
  nfl: 'americanfootball_nfl',
  ncaa: 'americanfootball_ncaaf',
  'ncaa football': 'americanfootball_ncaaf',
  nhl: 'icehockey_nhl',
  nba: 'basketball_nba',
  mlb: 'baseball_mlb',
  'formula 1': 'motorsport_f1',
  formula1: 'motorsport_f1',
  f1: 'motorsport_f1',
  epl: 'soccer_epl',
  'premier league': 'soccer_epl',
  'champions league': 'soccer_uefa_champs_league',
  ucl: 'soccer_uefa_champs_league',
  'la liga': 'soccer_spain_la_liga',
  'serie a': 'soccer_italy_serie_a',
  bundesliga: 'soccer_germany_bundesliga',
  'ligue 1': 'soccer_france_ligue_one',
  mls: 'soccer_usa_mls',
};

/** The odds key whose ESPN scoreboard grades this row, from the sport modules. */
export function oddsKeyForDecision(decision: CollectedDecision): string | null {
  const labels = [decision.sportLabel, decision.leagueLabel, decision.sport, decision.league]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.trim().toLowerCase());
  for (const sport of SPORTS) {
    const sources =
      sport.kind === 'board'
        ? [{ label: sport.label, short: undefined, oddsKey: sport.source.oddsKey }]
        : sport.leagues.map((league) => ({
            label: league.label,
            short: league.short,
            oddsKey: league.source.oddsKey,
          }));
    for (const source of sources) {
      const names = [source.label.toLowerCase(), source.short?.toLowerCase() ?? ''];
      if (labels.some((label) => names.includes(label))) return source.oddsKey;
    }
    if (sport.kind === 'board' && labels.includes(sport.label.toLowerCase())) return sport.source.oddsKey;
  }
  for (const label of labels) {
    const hit = ODDS_KEY_ALIASES[label];
    if (hit) return hit;
  }
  return null;
}

function neighborDays(kickoff: string): string[] {
  const day = easternDay(kickoff);
  if (!day) return [];
  const [year, month, date] = day.split('-').map(Number);
  return [-1, 0, 1].map((shift) => {
    const next = new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, (date ?? 1) + shift));
    return next.toISOString().slice(0, 10).replaceAll('-', '');
  });
}

export type GradeRun = { picks: GradedPick[]; tickets: GradedTicket[] };

/** Grade every decision on a slate (and its tickets) through one provider. */
export async function gradeDecisions(
  decisions: CollectedDecision[],
  tickets: CollectedTicket[],
  provider: ResultsProvider,
  options: { now?: number; signal?: AbortSignal } = {},
): Promise<GradeRun> {
  const now = options.now ?? Date.now();
  const signal = options.signal ?? AbortSignal.timeout(120_000);
  const pools = new Map<string, EventResult[]>();
  const boxes = new Map<string, PlayerStatLine[] | null>();

  async function poolFor(oddsKey: string, kickoff: string): Promise<EventResult[]> {
    const found: EventResult[] = [];
    for (const day of neighborDays(kickoff)) {
      const key = `${oddsKey}\n${day}`;
      let pool = pools.get(key);
      if (!pool) {
        pool = await provider.scoreboard(oddsKey, day, signal);
        pools.set(key, pool);
      }
      found.push(...pool);
    }
    return found;
  }

  async function boxFor(oddsKey: string, eventId: string): Promise<PlayerStatLine[] | null> {
    const key = `${oddsKey}\n${eventId}`;
    if (!boxes.has(key)) boxes.set(key, await provider.boxScore(oddsKey, eventId, signal));
    return boxes.get(key) ?? null;
  }

  const picks: GradedPick[] = [];
  for (const decision of decisions) {
    const oddsKey = oddsKeyForDecision(decision);
    const settleWith = (event: EventResult | null, box: PlayerStatLine[] | null, method: string | null) => {
      const settled = settleDecision(decision, event, box, { matchMethod: method, source: provider.id });
      return {
        id: decision.id,
        result: settled.result,
        actualValue: settled.actualValue,
        actualText: settled.actualText,
        provenance: settled.provenance,
      } satisfies GradedPick;
    };
    if (!oddsKey) {
      picks.push(settleWith(null, null, null));
      continue;
    }
    const pool = await poolFor(oddsKey, decision.kickoff);
    let hit: { method: string | null; event: EventResult | null } = matchLeg(
      {
        team: decision.team,
        opponent: decision.opponent,
        teamEspnId: decision.teamEspnId ?? null,
        opponentEspnId: decision.opponentEspnId ?? null,
        kickoff: decision.kickoff,
        sport: decision.sportLabel,
        marketKey: decision.marketKey ?? null,
      },
      pool,
    );
    if (!hit.event) {
      // Doubleheader fallback, exact-kickoff only: the review matcher refuses
      // a same-teams day outright (both games share the team ids), so when it
      // finds nothing we accept the one event whose start instant is exactly
      // the recorded kickoff and whose teams match. Anything less exact stays
      // unknown - the two games are never conflated by proximity.
      const seen = new Set<string>();
      const exact = pool.filter((event) => {
        if (seen.has(event.espnEventId)) return false;
        seen.add(event.espnEventId);
        if (event.startAt !== decision.kickoff) return false;
        return (
          (sameTeam(decision.team, event.home.name) && sameTeam(decision.opponent, event.away.name)) ||
          (sameTeam(decision.team, event.away.name) && sameTeam(decision.opponent, event.home.name))
        );
      });
      if (exact.length === 1 && exact[0]) hit = { method: 'kickoff-exact', event: exact[0] };
    }
    if (!hit.event) {
      // No matched event: still pending before kickoff, unknown after it.
      // Never guessed from a nearby or same-teams event.
      if (Number.isFinite(Date.parse(decision.kickoff)) && Date.parse(decision.kickoff) > now) {
        const settled = settleDecision(decision, null, null, { source: provider.id });
        picks.push({ ...settleWith(null, null, null), result: 'pending', provenance: settled.provenance });
      } else {
        picks.push(settleWith(null, null, null));
      }
      continue;
    }
    const event = hit.event;
    const box = decision.market === 'prop' && event.completed ? await boxFor(oddsKey, event.espnEventId) : null;
    picks.push(settleWith(event, box, hit.method));
  }

  const byId = new Map(picks.map((pick) => [pick.id, pick]));
  const gradedTickets: GradedTicket[] = tickets.map(({ ticket }) => {
    const legs = ticket.legs.map((leg) => {
      const pick = leg.decisionId ? byId.get(leg.decisionId) : undefined;
      return {
        id: leg.decisionId ?? ticket.id,
        result: (pick?.result ?? 'unknown') as SettlementResult,
        americanPrice: leg.americanPrice,
      };
    });
    const settled = settleTicketOutcome(legs);
    return {
      id: ticket.id,
      result: settled.result,
      legs: ticket.legs.map((leg, index) => ({
        decisionId: leg.decisionId,
        result: legs[index]?.result ?? 'unknown',
      })),
      effectiveLegCount: settled.effectiveLegCount,
      settledDecimal: settled.settledDecimal,
      settledAmerican: settled.settledAmerican,
      netUnits: settled.netUnits,
    };
  });

  return { picks, tickets: gradedTickets };
}

/**
 * Merge a fresh grading into an existing grade file. Without `force`, settled
 * picks and tickets are preserved exactly (a correction stands) and only
 * `pending`/`unknown` rows update. With `force`, the fresh grading replaces
 * them, which is how a corrected final score flows through.
 */
export function mergeGradeFile(
  existing: GradeFile | null,
  fresh: GradeRun,
  meta: { day: string; model: string; gradedAt: string; force?: boolean },
): GradeFile {
  const version = GRADER_VERSION;
  if (!existing || meta.force) {
    return { day: meta.day, model: meta.model, gradedAt: meta.gradedAt, graderVersion: version, ...fresh };
  }
  const freshPicks = new Map(fresh.picks.map((pick) => [pick.id, pick]));
  const picks = existing.picks.map((pick) => {
    if (isSettledResult(pick.result)) return pick;
    return freshPicks.get(pick.id) ?? pick;
  });
  const known = new Set(picks.map((pick) => pick.id));
  for (const pick of fresh.picks) {
    if (!known.has(pick.id)) picks.push(pick);
  }
  const freshTickets = new Map(fresh.tickets.map((ticket) => [ticket.id, ticket]));
  const gradedTickets = existing.tickets.map((ticket) => {
    if (isSettledResult(ticket.result)) return ticket;
    return freshTickets.get(ticket.id) ?? ticket;
  });
  const knownTickets = new Set(gradedTickets.map((ticket) => ticket.id));
  for (const ticket of fresh.tickets) {
    if (!knownTickets.has(ticket.id)) gradedTickets.push(ticket);
  }
  return {
    day: meta.day,
    model: meta.model,
    gradedAt: meta.gradedAt,
    graderVersion: version,
    picks,
    tickets: gradedTickets,
  };
}
