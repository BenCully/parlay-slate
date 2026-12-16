import { createElement, type ReactNode } from 'react';

export function modelLabel(model: string) {
  if (model === 'jev') return 'Jev';
  if (model === 'tail-jev') return 'Tail-Jev';
  return model;
}

export function pct(value: number | null) {
  if (value == null) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

export function points(delta: number | null) {
  if (delta == null) return '—';
  const pts = delta * 100;
  const arrow = pts > 0.05 ? '▲' : pts < -0.05 ? '▼' : '·';
  const sign = pts > 0 ? '+' : '';
  return `${arrow} ${sign}${pts.toFixed(1)} pts vs market`;
}

export function units(value: number) {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}u`;
}

export function verdictText(verdict: string) {
  if (verdict === 'beating') return 'Beating the market';
  if (verdict === 'trailing') return 'Trailing the market';
  return 'Within noise';
}

export function record(row: { w: number; l: number; p: number }) {
  return `${row.w}-${row.l}-${row.p}`;
}

/** Wilson interval as whole percents, for example 62–78%. */
export function wilson(ci: [number, number] | null) {
  if (!ci) return null;
  return `${Math.round(ci[0] * 100)}\u2013${Math.round(ci[1] * 100)}%`;
}

function signedPoints(delta: number | null) {
  if (delta == null) return '\u2014';
  const pts = delta * 100;
  const sign = pts > 0 ? '+' : '';
  return `${sign}${pts.toFixed(1)}`;
}

export function lowSampleText(n: number) {
  return n === 1
    ? 'Low sample \u2014 n = 1 decided pick (under 15). Treat the hit ratio as a first data point, not a rate.'
    : `Low sample \u2014 n = ${n} decided picks (under 15). Treat the hit ratio as a first data point, not a rate.`;
}

export function tierCell(
  row: { hit: number | null; n: number; delta: number | null; lowSample: boolean } | undefined,
): ReactNode {
  if (!row) return '\u2014';
  if (row.lowSample)
    return createElement(
      'span',
      { style: { color: 'var(--muted)' } },
      `Low n (${row.n} ${row.n === 1 ? 'pick' : 'picks'})`,
    );
  return `${pct(row.hit)} (${row.n}) ${signedPoints(row.delta)}`;
}
