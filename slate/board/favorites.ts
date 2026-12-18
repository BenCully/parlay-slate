import { f1MarketKey } from '../../sports/formula1/market.js';

// The gates live in shared/risk.ts. Do not copy a number here.

import type { Leg } from './legs.js';

/** Keep one moneyline per event. The higher implied price stays. Home wins a tie. */
export function onePerEvent(legs: Leg[]): { kept: Leg[]; games: number } {
  const best = new Map<string, Leg>();
  const collided = new Set<string>();
  for (const leg of legs) {
    // Canonical identity: alias spellings and duplicate listings of one game
    // land on one key, matching ticket dedup and the board's game count.
    const current = best.get(leg.eventKey);
    if (!current) {
      best.set(leg.eventKey, leg);
      continue;
    }
    collided.add(leg.eventKey);
    const legWins = leg.implied > current.implied || (leg.implied === current.implied && leg.home && !current.home);
    if (legWins) best.set(leg.eventKey, leg);
  }
  const ids = new Set([...best.values()].map((leg) => leg.id));
  return { kept: legs.filter((leg) => ids.has(leg.id)), games: collided.size };
}

/** Formula 1 keeps the hardest posted bet that clears the policy floor for each driver:
 *  race win, then top 2, then podium. Two drivers from one race stay separate. */
export function outrightFavorite(legs: Leg[]): { kept: Leg[]; games: number } {
  const rankOf = (leg: Leg) => {
    const key = f1MarketKey(leg.phrase);
    if (key === 'win') return 0;
    if (key === 'top2') return 1;
    if (key === 'podium') return 2;
    return 3;
  };
  const best = new Map<string, Leg>();
  for (const leg of legs) {
    const current = best.get(leg.eventKey);
    if (current && rankOf(current) <= rankOf(leg)) continue;
    best.set(leg.eventKey, leg);
  }
  const ids = new Set([...best.values()].map((leg) => leg.id));
  return { kept: legs.filter((leg) => ids.has(leg.id)), games: 0 };
}
