import { decimalToAmerican, toDecimal } from '../shared/parlay-math.js';
import type { GradeName } from './grade.js';

export type TicketOneLegRule = 'straight' | 'void';

export type SettleLeg = { id: string; result: GradeName; american: number | null };

export type Settlement = {
  result: GradeName;
  legsWon: number;
  legsLost: number;
  legsPushed: number;
  legsVoid: number;
  legsPending: number;
  effectiveLegCount: number;
  settledDecimal: number | null;
  settledAmerican: number | null;
  netUnits: number;
  nearMiss: boolean;
  bustingLegId: string | null;
};

export function settleTicket(legs: SettleLeg[], stake = 1, rule: TicketOneLegRule = 'straight'): Settlement {
  const count = (name: GradeName) => legs.filter((leg) => leg.result === name).length;
  const won = count('win');
  const lost = count('loss');
  const pushed = count('push');
  const voids = count('void');
  const pending = count('pending');
  const base = {
    legsWon: won,
    legsLost: lost,
    legsPushed: pushed,
    legsVoid: voids,
    legsPending: pending,
    effectiveLegCount: 0,
    settledDecimal: null as number | null,
    settledAmerican: null as number | null,
    netUnits: 0,
    nearMiss: false,
    bustingLegId: null as string | null,
  };
  if (pending > 0 && lost === 0) return { ...base, result: 'pending' };
  const live = legs.filter((leg) => leg.result !== 'push' && leg.result !== 'void');
  const losers = live.filter((leg) => leg.result === 'loss');
  if (losers.length > 0 || lost > 0) {
    const near = losers.length === 1 && live.length >= 2 && pending === 0;
    return {
      ...base,
      result: 'loss',
      effectiveLegCount: live.length,
      netUnits: -stake,
      nearMiss: near,
      bustingLegId: near ? (losers[0]?.id ?? null) : null,
    };
  }
  const k = live.length;
  if (k === 0) {
    const pushOnly = pushed > 0 && voids === 0;
    return { ...base, result: pushOnly ? 'push' : 'void', effectiveLegCount: 0, netUnits: 0 };
  }
  if (k === 1 && rule === 'void') return { ...base, result: 'void', effectiveLegCount: 1, netUnits: 0 };
  const decimals = live.map((leg) => (leg.american == null ? null : toDecimal(leg.american)));
  if (decimals.some((decimal) => decimal == null)) {
    return { ...base, result: 'pending', effectiveLegCount: k };
  }
  const settled = (decimals as number[]).reduce((product, decimal) => product * decimal, 1);
  return {
    ...base,
    result: 'win',
    effectiveLegCount: k,
    settledDecimal: settled,
    settledAmerican: decimalToAmerican(settled),
    netUnits: stake * (settled - 1),
  };
}
