// Display text for a DraftKings opening line. The browser and the tests share it.
// It does not change a price, a gate, or a decision.
import { formatAmerican, formatPercent, implied } from './parlay-math.js';
import type { SavedMarketOpen } from './saved-slate.js';

const MARKETS = new Set(['moneyline', 'spread', 'total']);

function finiteOrNull(value: unknown): number | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
}

/** A saved opening line that matches the slate contract, or undefined when it does not. */
export function acceptedMarketOpen(value: unknown): SavedMarketOpen | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  if (row.provider !== 'DraftKings') return undefined;
  if (typeof row.market !== 'string' || !MARKETS.has(row.market)) return undefined;
  if (typeof row.observedAt !== 'string' || row.observedAt.length === 0 || row.observedAt.length > 40) return undefined;
  const openPrice = finiteOrNull(row.openPrice);
  const openPoint = finiteOrNull(row.openPoint);
  const currentPrice = finiteOrNull(row.currentPrice);
  const currentPoint = finiteOrNull(row.currentPoint);
  if (openPrice === undefined || openPoint === undefined || currentPrice === undefined || currentPoint === undefined)
    return undefined;
  return {
    provider: 'DraftKings',
    market: row.market as SavedMarketOpen['market'],
    openPrice,
    openPoint,
    currentPrice,
    currentPoint,
    observedAt: row.observedAt,
  };
}

function signedPoint(value: number) {
  const text = value.toFixed(1);
  return value > 0 ? `+${text}` : text;
}

function pointText(value: number) {
  return value.toFixed(1);
}

/** Detail sentence for the row's market. Missing prices or points show nothing. */
export function marketMoveText(open: SavedMarketOpen | null | undefined): string | null {
  if (open == null || open.provider !== 'DraftKings') return null;
  if (open.market === 'moneyline') {
    if (open.openPrice == null || open.currentPrice == null) return null;
    const opened = formatAmerican(open.openPrice);
    const now = formatAmerican(open.currentPrice);
    if (!opened || !now) return null;
    const prices = `DraftKings opened ${opened}, now ${now}`;
    const openImplied = implied(open.openPrice);
    const currentImplied = implied(open.currentPrice);
    if (openImplied == null || currentImplied == null) return prices;
    return `${prices} (implied ${formatPercent(openImplied)} → ${formatPercent(currentImplied)})`;
  }
  if (open.market !== 'spread' && open.market !== 'total') return null;
  if (open.openPoint == null || open.currentPoint == null) return null;
  const opened = open.market === 'spread' ? signedPoint(open.openPoint) : pointText(open.openPoint);
  const now = open.market === 'spread' ? signedPoint(open.currentPoint) : pointText(open.currentPoint);
  return `DraftKings opened ${opened}, now ${now}`;
}

/** Group-head label for a spread that moved. An unchanged spread shows nothing. */
export function spreadOpenedLabel(open: SavedMarketOpen | null | undefined): string | null {
  if (open == null || open.market !== 'spread') return null;
  if (open.openPoint == null || open.currentPoint == null || open.openPoint === open.currentPoint) return null;
  return `Opened ${signedPoint(open.openPoint)} → ${signedPoint(open.currentPoint)}`;
}
