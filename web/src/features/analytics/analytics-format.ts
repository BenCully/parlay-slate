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
