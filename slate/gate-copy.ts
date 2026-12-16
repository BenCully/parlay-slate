// Sentences for the gates in shared/risk.ts. At risk 50 the text matches the old literals.
import type { GatePolicy } from '../shared/risk.js';

/** 0.8 → "0.80". Two decimals, so 0.6 and 0.8 stay the strings the slips already use. */
export function formatGate(value: number): string {
  return value.toFixed(2);
}

/** 0.6 → "60%". */
export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function clearsGate(value: number): string {
  return `which clears ${formatGate(value)}`;
}

export function shortOfGate(value: number): string {
  return `short of ${formatGate(value)}`;
}

export function underGate(value: number): string {
  return `under ${formatGate(value)}`;
}

export function favoriteFloorPhrase(policy: GatePolicy): string {
  return `${formatPercent(policy.minImplied)} or better`;
}

/** Two decimals, unless rounding would move the score across `gate`. More
 *  decimals are added until the displayed number stays on the same side of
 *  the gate as the raw value. */
export function formatAtGate(value: number, gate: number): string {
  for (let digits = 2; digits <= 6; digits += 1) {
    const text = value.toFixed(digits);
    const shown = Number(text);
    if (!((shown >= gate && value < gate) || (shown < gate && value >= gate))) return text;
  }
  return String(value);
}
