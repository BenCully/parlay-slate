import { createElement, type ReactNode } from 'react';

export function modelLabel(model: string) {
  if (model === 'jev') return 'Jev';
  if (model === 'tail-jev') return 'Tail-Jev';
  return model;
}

export function clvSummaryLines(
  clv: { avgPct: number | null; beatRate: number | null; n: number } | null | undefined,
): readonly string[] {
  if (!clv || clv.n < 1 || clv.avgPct == null || clv.beatRate == null) return ['CLV not available'];
  const rate = (clv.beatRate * 100).toFixed(1);
  return [`Average CLV ${signedClv(clv.avgPct)}`, `Beat the close ${rate}% \u00b7 n = ${clv.n}`];
}

function signedClv(value: number) {
  const digits = Math.abs(value).toFixed(1);
  if (value > 0) return `+${digits}%`;
  if (value < 0) return `\u2212${digits}%`;
  return `${digits}%`;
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

/** Long units form for totals sentences, for example −0.3 units (copy pass #11). */
export function unitsLong(value: number) {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1).replace('-', '\u2212')} units`;
}

export function verdictText(verdict: string) {
  if (verdict === 'beating') return 'Ahead of the market';
  if (verdict === 'trailing') return 'Behind the market';
  return 'No clear edge yet';
}

export function record(row: { w: number; l: number; p: number; v?: number; pending?: number }) {
  let text = `${row.w}-${row.l}-${row.p}`;
  if (row.pending) text += ` (+${row.pending} pending)`;
  if (row.v) text += ` (+${row.v} ${row.v === 1 ? 'void' : 'voids'})`;
  return text;
}

/** Wilson interval as whole percents, for example 62–78%. */
function wilson(ci: readonly [number, number] | null | undefined) {
  if (!ci) return null;
  return `${Math.round(ci[0] * 100)}\u2013${Math.round(ci[1] * 100)}%`;
}

/** Labelled Wilson interval for hit cells, for example `95% Wilson CI 62–78%` (copy pass #2). */
export function wilsonCiText(ci: readonly [number, number] | null | undefined) {
  const range = wilson(ci);
  return range ? `95% Wilson CI ${range}` : null;
}

/** Title-cased market label; server keys like `moneyline` read as `Moneyline` (ANLY-18). */
export function marketLabel(label: string) {
  const known: Record<string, string> = {
    moneyline: 'Moneyline',
    spread: 'Spread',
    total: 'Total',
    'team total': 'Team total',
    'anytime touchdown': 'Anytime touchdown',
    '1h moneyline': '1h moneyline',
  };
  const hit = known[label.toLowerCase()];
  if (hit) return hit;
  if (/^[a-z0-9 _-]+$/.test(label)) {
    return label.replace(/\b\w/g, (char) => char.toUpperCase());
  }
  return label;
}

/** Server builds `model || ' · v' || prompt_version`; an empty prompt reads `jev · v` (ANLY-18). */
export function promptLabel(label: string) {
  const parts = label.split(' \u00b7 ');
  const last = parts.at(-1) ?? '';
  if (parts.length > 1 && (last === 'v' || last === '')) {
    return `${modelLabel(parts[0] ?? '')} \u00b7 prompt not recorded`;
  }
  return label;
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
  if (!row || row.n === 0) return '\u2014';
  if (row.lowSample)
    return createElement(
      'span',
      { style: { color: 'var(--muted)' } },
      `Low n (${row.n} ${row.n === 1 ? 'pick' : 'picks'})`,
    );
  return `${pct(row.hit)} (${row.n}) ${signedPoints(row.delta)}`;
}
