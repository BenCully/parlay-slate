import { fairFromSides, implied, type ProbMethod } from '../shared/parlay-math.js';

export type FairSide = {
  id: string;
  eventId: string;
  market: string;
  team: string;
  side: string | null;
  book: string | null;
  americanPrice: number | null;
  threeWay: boolean;
  alternatives: { market: string; side: string; book: string; americanPrice: number }[];
};

export type FairQuote = { fair: number | null; method: ProbMethod | null; hold: number | null };

export function fairQuotes(rows: FairSide[]): Map<string, FairQuote> {
  const out = new Map<string, FairQuote>();
  for (const row of rows) out.set(row.id, quoteFor(row, rows));
  return out;
}

function quoteFor(row: FairSide, rows: FairSide[]): FairQuote {
  const own = row.americanPrice;
  const raw = own == null ? null : implied(own);
  if (own == null || raw == null) return { fair: null, method: raw == null ? 'unknown' : 'raw-onesided', hold: null };
  const prices = sidePrices(row, rows);
  if (prices.length < 2) return { fair: raw, method: 'raw-onesided', hold: null };
  const fair = fairFromSides(own, prices);
  const hold = prices.reduce((sum, price) => sum + (implied(price) ?? 0), 0) - 1;
  return { fair: fair.fairWinProb ?? raw, method: fair.probMethod, hold };
}

function sidePrices(row: FairSide, rows: FairSide[]) {
  const siblings = rows.filter(
    (other) => other.eventId === row.eventId && other.market === row.market && other.americanPrice != null,
  );
  if (row.market === 'moneyline') {
    const draw = siblings.find((other) => isDraw(other.team));
    const opponent = siblings.find((other) => other.id !== row.id && !isDraw(other.team));
    if (row.threeWay && draw?.americanPrice != null && opponent?.americanPrice != null && row.americanPrice != null) {
      return [row.americanPrice, opponent.americanPrice, draw.americanPrice];
    }
    if (!row.threeWay && opponent?.americanPrice != null && row.americanPrice != null)
      return [row.americanPrice, opponent.americanPrice];
    return row.americanPrice == null ? [] : [row.americanPrice];
  }
  if (row.market === 'spread') {
    const opponent = siblings.find((other) => other.id !== row.id);
    if (opponent?.americanPrice != null && row.americanPrice != null)
      return [row.americanPrice, opponent.americanPrice];
  }
  if (row.market === 'total' && row.side && row.book && row.americanPrice != null) {
    const otherSide = row.side === 'Over' ? 'Under' : row.side === 'Under' ? 'Over' : null;
    const alt = otherSide
      ? row.alternatives.find((item) => item.market === 'total' && item.side === otherSide && item.book === row.book)
      : undefined;
    if (alt) return [row.americanPrice, alt.americanPrice];
  }
  return row.americanPrice == null ? [] : [row.americanPrice];
}

function isDraw(team: string) {
  return /^(draw|tie)$/i.test(team.trim());
}
