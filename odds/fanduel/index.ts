// FanDuel's internal sportsbook API, normalized into the shape the boards read from The Odds API.
// Turn it on with ODDS_SOURCE=fanduel. It needs no Odds API key and spends no credits.
// Games come from the content-managed page. Player props come from the facet search for that event.
// Team names resolve to ESPN display names with no prompt. A miss keeps the FanDuel name.
import { linkedTimeout, rethrowIfStopped } from '../../core/progress.js';
import { readEspnCache, writeEspnCache } from '../../espn/cache.js';
import { aliasTarget, clubKey, matchKey, nameKey } from '../../espn/evidence.js';
import { implied } from '../../shared/parlay-math.js';
import { LEGACY_POLICY } from '../../shared/risk.js';
import { oddsStamp } from '../../slate/window.js';
import type { OddsOutcome } from '../cache.js';
import { bookEventId, placeholderEvent } from '../direct.js';
import { americanPrice, fetchJson } from '../http.js';
import { outrightSlate } from './outright.js';
import {
  attachmentsOf,
  buildTeamIndex,
  espnTeams,
  eventShell,
  eventSides,
  type FanDuelSport,
  type FdEvent,
  type FdMarket,
  type FdSlateEvent,
  facetSearch,
  fetchPrices,
  gameMarkets,
  getJson,
  layoutUrl,
  loadSoccerLines,
  marketOutcomes,
  outcomeRow,
  pickBalanced,
  resolveTeamName,
  SPORTS,
  SPORTSBOOK_APP,
  soccerQuotes,
} from './parse.js';
import { fanduelProps, propOutcomes } from './props.js';

export async function fanduelSlate(sportKey: string, from: string, to: string): Promise<FdSlateEvent[]> {
  const sport = SPORTS[sportKey];
  if (!sport) throw new Error(`FanDuel has no odds for ${sportKey}.`);
  if (sport.empty) return [];
  if (sport.outright) return outrightSlate(sportKey, sport, from, to);
  const { events, markets } = attachmentsOf(await getJson(layoutUrl(sport)));
  const byEvent = new Map<string, FdMarket[]>();
  for (const market of Object.values(markets)) {
    const list = byEvent.get(String(market.eventId)) ?? [];
    list.push(market);
    byEvent.set(String(market.eventId), list);
  }

  const games: { event: FdEvent; h2h: FdMarket; spreads?: FdMarket; totals?: FdMarket }[] = [];
  const wanted = new Set<string>();
  for (const event of Object.values(events)) {
    if (sport.competitionId != null && String(event.competitionId) !== String(sport.competitionId)) continue;
    if (!event.openDate) continue;
    const commence = Date.parse(event.openDate);
    if (from && commence < Date.parse(from)) continue;
    // Half-open window: the next Eastern midnight is the next day (R09).
    if (to && commence >= Date.parse(to)) continue;
    const found = gameMarkets(byEvent.get(String(event.eventId)) ?? []);
    if (!found.h2h) continue;
    games.push({ event, h2h: found.h2h, spreads: found.spreads, totals: found.totals });
    wanted.add(String(found.h2h.marketId));
    if (found.spreads) wanted.add(String(found.spreads.marketId));
    if (found.totals) wanted.add(String(found.totals.marketId));
  }
  if (!games.length) return [];

  const soccerLines =
    sport.match === 'club'
      ? await loadSoccerLines(games.map((game) => String(game.event.eventId)))
      : new Map<string, { spreads: FdMarket[]; totals: FdMarket[] }>();
  for (const bucket of soccerLines.values()) {
    for (const market of [...bucket.spreads, ...bucket.totals]) wanted.add(String(market.marketId));
  }

  const prices = await fetchPrices([...wanted]);
  const teams = await espnTeams(sport);
  const index = buildTeamIndex(teams, sport.match);
  const resolved = new Map<string, string>();
  const resolve = (name: string) => {
    const hit = resolved.get(name);
    if (hit != null) return hit;
    const value = resolveTeamName(name, index, sport.match);
    resolved.set(name, value);
    return value;
  };

  return games.map((game) => {
    const event = game.event;
    const openDate = event.openDate ?? '';
    const raw = marketOutcomes(game.h2h, prices.get(String(game.h2h.marketId)), resolve);
    const { home, away } = eventSides(String(event.name ?? ''), raw, resolve);
    // The draw stays in the canonical h2h so FanDuel's three-way soccer market
    // is complete and can win over a later book. Leg selection skips Draw.
    const h2h = raw.map((outcome) => ({ name: outcome.name, price: outcome.price }));
    const extra = soccerLines.get(String(event.eventId));
    const spreadQuotes = game.spreads
      ? marketOutcomes(game.spreads, prices.get(String(game.spreads.marketId)), resolve).map(outcomeRow)
      : pickBalanced(
          (extra?.spreads ?? []).map((market) => soccerQuotes(market, prices.get(String(market.marketId)))),
        ).map((quote) => ({
          name: resolve(quote.label),
          price: quote.price,
          point: quote.point,
        }));
    const totals = game.totals
      ? marketOutcomes(game.totals, prices.get(String(game.totals.marketId))).map(outcomeRow)
      : pickBalanced(
          (extra?.totals ?? []).map((market) => soccerQuotes(market, prices.get(String(market.marketId)))),
        ).map((quote) => ({ name: quote.label, price: quote.price, point: quote.point }));
    return {
      id: String(event.eventId),
      sport_key: sportKey,
      sport_title: String(event.name ?? ''),
      home_team: home,
      away_team: away,
      commence_time: oddsStamp(openDate),
      bookmakers: [
        {
          key: 'fanduel',
          last_update: new Date().toISOString(),
          markets: [
            { key: 'h2h', last_update: new Date().toISOString(), outcomes: h2h },
            { key: 'spreads', last_update: new Date().toISOString(), outcomes: spreadQuotes },
            { key: 'totals', last_update: new Date().toISOString(), outcomes: totals },
          ],
        },
      ],
    };
  });
}

const SHARE = 'https://api.sportsbook.fanduel.com/share-bet/decode-short-url/';

/** Market and selection ids from a share code. The customer id on that response is dropped. */
export async function fanduelDecodeShare(code: string): Promise<{ marketId: string; selectionId: string }[]> {
  const body = await getJson(`${SHARE}${encodeURIComponent(code)}`, {
    headers: { 'x-application': SPORTSBOOK_APP },
  }).catch(() => null);
  const content = body && typeof body === 'object' ? (body as { content?: unknown }).content : null;
  if (!Array.isArray(content)) return [];
  return content.flatMap((row) => {
    const item = row as { marketId?: unknown; selectionId?: unknown };
    const marketId = item.marketId == null ? '' : String(item.marketId);
    const selectionId = item.selectionId == null ? '' : String(item.selectionId);
    return marketId && selectionId ? [{ marketId, selectionId }] : [];
  });
}

/** Sportsbook market ids to price. A share code's id is the external id on the facet market. */
export function fanduelPriceMarketIds(facet: unknown, requested: string[]): string[] {
  const found = new Set<string>();
  const record =
    facet && typeof facet === 'object'
      ? (facet as {
          results?: unknown;
          attachments?: { sportsBookMarkets?: Record<string, { marketId?: unknown }> };
        })
      : null;
  for (const market of Object.values(record?.attachments?.sportsBookMarkets ?? {})) {
    const id = String(market?.marketId ?? '');
    if (id) found.add(id);
  }
  for (const row of Array.isArray(record?.results) ? record.results : []) {
    const id = String((row as { sportsbookMarketId?: unknown }).sportsbookMarketId ?? '');
    if (id) found.add(id);
  }
  return found.size ? [...found] : requested.filter(Boolean);
}

/** Prices and the facet attachment for market ids already on a share link. */
export async function fanduelShareQuote(marketIds: string[]): Promise<{ prices: unknown; facet: unknown }> {
  const unique = [...new Set(marketIds.filter(Boolean))];
  if (!unique.length) return { prices: [], facet: null };
  const facet = await facetSearch({ marketIds: unique, attachments: ['MARKET', 'EVENT', 'COMPETITION'] }, [
    { type: 'MARKET' },
  ]).catch(() => null);
  const prices = await fetchPrices(fanduelPriceMarketIds(facet, unique));
  return { prices: [...prices.values()], facet };
}

/** Read either a slate URL or an events URL from The Odds API shape and answer from FanDuel. */
/** True when this league is known-unsupported here and no fetch is made (R22). */
export function hardEmptyFanDuel(sportKey: string) {
  return SPORTS[sportKey]?.empty === true;
}

export async function fanduelFetch(url: string): Promise<unknown> {
  const parsed = new URL(url);
  const sportKey = /\/sports\/([^/]+)/.exec(parsed.pathname)?.[1];
  if (!sportKey) throw new Error(`FanDuel could not read the sport from ${parsed.pathname}.`);
  if (SPORTS[sportKey]?.empty) {
    if (!parsed.pathname.includes('/events/')) return [];
    const raw = /\/events\/([^/]+)/.exec(parsed.pathname)?.[1] ?? '';
    return placeholderEvent(bookEventId(raw, 'fd') || raw || sportKey, 'fanduel');
  }
  if (parsed.pathname.includes('/events/')) {
    const raw = /\/events\/([^/]+)/.exec(parsed.pathname)?.[1];
    if (!raw) throw new Error('FanDuel could not read the event.');
    const eventId = bookEventId(raw, 'fd');
    if (!eventId) return [];
    const wanted = new Set((parsed.searchParams.get('markets') ?? '').split(',').filter(Boolean));
    return fanduelProps(eventId, wanted);
  }
  const from = parsed.searchParams.get('commenceTimeFrom') ?? '';
  const to = parsed.searchParams.get('commenceTimeTo') ?? '';
  return fanduelSlate(sportKey, from, to);
}

export { chooseDriverBets } from './outright.js';
export {
  buildTeamIndex,
  eventSides,
  type LineQuote,
  marketOutcomes,
  pickBalanced,
  resolvePostedName,
  resolveTeamName,
  sidesFromName,
  teamResolver,
} from './parse.js';
export { classifyProp, propOutcomes } from './props.js';
