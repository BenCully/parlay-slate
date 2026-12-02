import { fetchJson } from '../../odds/http.js';
import { americanFrom, classifySelection, splitMatchup, type DraftLeg } from './shape.js';
import { pairsFromQuery, type ShareFetch } from './transport.js';

const PRICES = 'https://smp.il.sportsbook.fanduel.com/api/sports/fixedodds/readonly/v1/getMarketPrices?priceHistory=0';
const FACET = 'https://scan.il.sportsbook.fanduel.com/api/sports/navigation/facet/v1.0/search';

export type FanDuelRunner = {
  selectionId: string;
  runnerName: string;
  american: number | null;
  handicap: number | null;
  resultType: string | null;
};

export type FanDuelShareMarket = {
  marketId: string;
  marketName: string;
  marketType: string;
  eventId: string | null;
  eventName: string;
  openDate: string | null;
  competition: string | null;
  runners: FanDuelRunner[];
};

export function fanduelPairs(href: string) {
  const url = new URL(href);
  return { shareCode: url.searchParams.get('shareCode'), pairs: pairsFromQuery(url, 'marketId', 'selectionId') };
}

export function legsFromFanDuelMarkets(pairs: { marketId: string; selectionId: string }[], markets: FanDuelShareMarket[]): DraftLeg[] {
  return pairs.map((pair) => {
    const market = markets.find((item) => item.marketId === pair.marketId);
    const runner = market?.runners.find((item) => item.selectionId === pair.selectionId);
    if (!market || !runner) {
      return emptyLeg(pair.marketId, pair.selectionId, 'FanDuel did not return that selection. Add the team, line, and price.');
    }
    const sides = splitMatchup(market.eventName);
    const classified = classifySelection(market.marketName || market.marketType, runner.runnerName);
    const point = runner.handicap ?? classified.point;
    const label = selectionLabel(classified.player, classified.side, point, runner.runnerName, market.marketName);
    return {
      selectionRef: pair.selectionId,
      sport: null,
      league: market.competition,
      oddsKey: null,
      eventId: market.eventId,
      matchup: sides.matchup,
      homeTeam: sides.home,
      awayTeam: sides.away,
      kickoff: market.openDate,
      market: classified.market,
      statKey: classified.statKey,
      selectionLabel: label,
      team: classified.team,
      player: classified.player,
      side: classified.side,
      point,
      sharedAmericanPrice: runner.american,
      liveAmericanPrice: runner.american,
      sides: market.runners.flatMap((item) => item.american == null ? [] : [{ label: item.runnerName, american: item.american }]),
      status: runner.american == null ? 'expired' as const : 'resolved' as const,
      note: runner.american == null ? 'FanDuel has no current price for this selection.' : null,
      book: 'FanDuel',
    };
  });
}

function emptyLeg(marketId: string, selectionId: string, note: string): DraftLeg {
  return {
    selectionRef: selectionId,
    sport: null,
    league: null,
    oddsKey: null,
    eventId: null,
    matchup: 'Unknown matchup',
    homeTeam: null,
    awayTeam: null,
    kickoff: null,
    market: 'other',
    statKey: null,
    selectionLabel: `FanDuel ${marketId} / ${selectionId}`,
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    sides: [],
    status: 'needs-edit',
    note,
    book: 'FanDuel',
  };
}

function selectionLabel(player: string | null, side: string | null, point: number | null, runner: string, market: string) {
  if (player && side && point != null) return `${player} ${side} ${point} ${market}`.replace(/\s+/g, ' ').trim();
  if (side && point != null && side !== runner) return `${side} ${point > 0 ? '+' : ''}${point}`.trim();
  return runner || market;
}

export function readFanDuelMarkets(body: unknown): FanDuelShareMarket[] {
  if (!body || typeof body !== 'object') return [];
  const record = body as { markets?: unknown };
  if (Array.isArray(record.markets)) return record.markets.map(readMarket).filter((market): market is FanDuelShareMarket => market != null);
  if (Array.isArray(body)) return [];
  return [];
}

function readMarket(value: unknown): FanDuelShareMarket | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const marketId = String(row.marketId ?? '');
  if (!marketId || !Array.isArray(row.runners)) return null;
  return {
    marketId,
    marketName: String(row.marketName ?? row.marketType ?? 'Market'),
    marketType: String(row.marketType ?? ''),
    eventId: row.eventId == null ? null : String(row.eventId),
    eventName: String(row.eventName ?? 'Unknown matchup'),
    openDate: typeof row.openDate === 'string' ? row.openDate : null,
    competition: row.competition == null ? null : String(row.competition),
    runners: row.runners.map((runner) => {
      const item = runner as Record<string, unknown>;
      return {
        selectionId: String(item.selectionId ?? ''),
        runnerName: String(item.runnerName ?? ''),
        american: americanFrom(item.american),
        handicap: typeof item.handicap === 'number' ? item.handicap : null,
        resultType: item.resultType == null ? null : String(item.resultType),
      };
    }).filter((runner) => runner.selectionId),
  };
}

/** Live FanDuel prices and event names for market ids already on the link. */
export async function loadFanDuelMarkets(marketIds: string[]): Promise<FanDuelShareMarket[]> {
  const prices = await fetchJson(PRICES, { 'content-type': 'application/json', 'x-sportsbook-region': 'IL' }, 'FanDuel', {
    method: 'POST',
    body: JSON.stringify({ marketIds }),
  });
  const facet = await fetchJson(FACET, {
    'content-type': 'application/json',
    'x-sportsbook-region': 'IL',
    'x-application': 'FhMFpcPWXMeyZxOx',
  }, 'FanDuel', {
    method: 'POST',
    body: JSON.stringify({
      filter: { marketIds, productTypes: ['SPORTSBOOK'], attachments: ['MARKET', 'EVENT', 'COMPETITION'] },
      facets: [{ type: 'MARKET' }],
      currencyCode: 'USD',
    }),
  }).catch(() => null);
  return mergeFanDuel(prices, facet);
}

export function mergeFanDuel(prices: unknown, facet: unknown): FanDuelShareMarket[] {
  const priceRows = Array.isArray(prices) ? prices : [];
  const attachments = facet && typeof facet === 'object' ? (facet as { attachments?: { sportsBookMarkets?: Record<string, unknown>; events?: Record<string, unknown> } }).attachments : undefined;
  const markets = attachments?.sportsBookMarkets ?? {};
  const events = attachments?.events ?? {};
  const ids = new Set<string>([
    ...priceRows.map((row) => String((row as { marketId?: unknown }).marketId ?? '')),
    ...Object.values(markets).map((row) => String((row as { marketId?: unknown }).marketId ?? '')),
  ]);
  const merged: FanDuelShareMarket[] = [];
  for (const marketId of ids) {
    if (!marketId) continue;
    const market = Object.values(markets).find((row) => String((row as { marketId?: unknown }).marketId ?? '') === marketId) as Record<string, unknown> | undefined;
    const price = priceRows.find((row) => String((row as { marketId?: unknown }).marketId ?? '') === marketId) as { runnerDetails?: Record<string, unknown>[] } | undefined;
    const event = market?.eventId != null ? events[String(market.eventId)] as Record<string, unknown> | undefined : undefined;
    const runners = new Map<string, FanDuelRunner>();
    for (const runner of (market?.runners as Record<string, unknown>[] | undefined) ?? []) {
      const selectionId = String(runner.selectionId ?? '');
      if (!selectionId) continue;
      runners.set(selectionId, {
        selectionId,
        runnerName: String(runner.runnerName ?? ''),
        american: null,
        handicap: typeof runner.handicap === 'number' ? runner.handicap : null,
        resultType: runner.result && typeof runner.result === 'object' ? String((runner.result as { type?: unknown }).type ?? '') : null,
      });
    }
    for (const detail of price?.runnerDetails ?? []) {
      const selectionId = String(detail.selectionId ?? '');
      const odds = americanFrom((detail.winRunnerOdds as { americanDisplayOdds?: { americanOdds?: unknown } } | undefined)?.americanDisplayOdds?.americanOdds);
      const current = runners.get(selectionId) ?? { selectionId, runnerName: selectionId, american: null, handicap: null, resultType: null };
      current.american = odds;
      if (typeof detail.handicap === 'number') current.handicap = detail.handicap;
      runners.set(selectionId, current);
    }
    merged.push({
      marketId,
      marketName: String(market?.marketName ?? 'Market'),
      marketType: String(market?.marketType ?? ''),
      eventId: market?.eventId == null ? null : String(market.eventId),
      eventName: String(event?.name ?? market?.eventName ?? 'Unknown matchup'),
      openDate: typeof event?.openDate === 'string' ? event.openDate : null,
      competition: null,
      runners: [...runners.values()],
    });
  }
  return merged;
}

export async function resolveFanDuel(href: string, fetchShare: ShareFetch, load = loadFanDuelMarkets): Promise<DraftLeg[]> {
  let current = href;
  let pairs = fanduelPairs(current).pairs;
  if (!pairs.length) {
    const opened = await fetchShare(current);
    const next = opened.location ? new URL(opened.location, current).toString() : current;
    const embedded = readFanDuelMarkets(opened.body);
    pairs = fanduelPairs(next).pairs;
    if (!pairs.length && embedded.length) {
      pairs = embedded.flatMap((market) => market.runners.map((runner) => ({ marketId: market.marketId, selectionId: runner.selectionId })));
    }
    if (embedded.length && pairs.length) return legsFromFanDuelMarkets(pairs, embedded);
    current = next;
  }
  if (!pairs.length) return [emptyLeg('share', 'code', 'FanDuel did not expand that share code. Add each leg below.')];
  try {
    const markets = await load([...new Set(pairs.map((pair) => pair.marketId))]);
    if (!markets.length) return pairs.map((pair) => emptyLeg(pair.marketId, pair.selectionId, 'FanDuel did not return that market. Add the team, line, and price.'));
    return legsFromFanDuelMarkets(pairs, markets);
  } catch {
    return pairs.map((pair) => emptyLeg(pair.marketId, pair.selectionId, 'FanDuel did not return that market. Add the team, line, and price.'));
  }
}
