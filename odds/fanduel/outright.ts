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

import {
  attachmentsOf,
  type FanDuelSport,
  type FdEvent,
  type FdMarket,
  type FdPrice,
  type FdRunner,
  type FdSlateEvent,
  fetchPrices,
  getJson,
  layoutUrl,
} from './parse.js';

const F1_DRIVER_MARKETS = [
  { type: 'OUTRIGHT_BETTING', phrase: 'to win the race' },
  { type: 'F1_ALT_DRIVER_TO_FINISH_TOP_2', phrase: 'to finish top 2' },
  { type: 'PODIUM_FINISH', phrase: 'to finish on the podium' },
] as const;

const F1_DRIVER_RANK = new Map(F1_DRIVER_MARKETS.map((market, index) => [market.type, index]));
const F1_DRIVER_PHRASE = new Map(F1_DRIVER_MARKETS.map((market) => [market.type, market.phrase]));

export type DriverQuote = {
  marketType: string;
  name: string;
  price: number;
  selectionId: string;
};

export type DriverBet = DriverQuote & { phrase: string };

/** One bet per driver. Race win beats top 2, and top 2 beats a podium, when each price clears minImplied. */
export function chooseDriverBets(quotes: DriverQuote[], minImplied = LEGACY_POLICY.minImplied): DriverBet[] {
  const best = new Map<string, DriverBet & { rank: number }>();
  for (const quote of quotes) {
    const rank = F1_DRIVER_RANK.get(quote.marketType as (typeof F1_DRIVER_MARKETS)[number]['type']);
    if (rank == null) continue;
    if ((implied(quote.price) ?? 0) < minImplied) continue;
    const key = nameKey(quote.name);
    if (!key) continue;
    const phrase = F1_DRIVER_PHRASE.get(quote.marketType as (typeof F1_DRIVER_MARKETS)[number]['type']);
    if (!phrase) continue;
    const current = best.get(key);
    if (current && current.rank <= rank) continue;
    best.set(key, { ...quote, phrase, rank });
  }
  return [...best.values()].map((bet) => ({
    marketType: bet.marketType,
    name: bet.name,
    price: bet.price,
    selectionId: bet.selectionId,
    phrase: bet.phrase,
  }));
}

/** Every posted driver bet, without a favorite-floor filter, so the cache body
 *  stays independent of the run's risk level. The board chooses the hardest
 *  bet that clears policy.minImplied for each driver. */
function postedDriverBets(quotes: DriverQuote[]): DriverBet[] {
  const seen = new Set<string>();
  const out: DriverBet[] = [];
  for (const quote of quotes) {
    const rank = F1_DRIVER_RANK.get(quote.marketType as (typeof F1_DRIVER_MARKETS)[number]['type']);
    if (rank == null) continue;
    const key = nameKey(quote.name);
    if (!key) continue;
    const phrase = F1_DRIVER_PHRASE.get(quote.marketType as (typeof F1_DRIVER_MARKETS)[number]['type']);
    if (!phrase) continue;
    const id = `${key}|${quote.marketType}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ ...quote, phrase });
  }
  return out;
}

function raceLabel(name: string) {
  const text = name.replace(/^F1\s+/i, '').trim();
  return text || 'Formula 1';
}

function runnerQuotes(market: FdMarket, price: FdPrice | undefined): DriverQuote[] {
  const runners = new Map<string, FdRunner>();
  for (const runner of market?.runners ?? []) runners.set(String(runner.selectionId), runner);
  const details = price?.runnerDetails?.length ? price.runnerDetails : (market?.runners ?? []);
  const rows: DriverQuote[] = [];
  for (const detail of details) {
    const runner: FdRunner = runners.get(String(detail.selectionId)) ?? {
      selectionId: detail.selectionId,
      runnerStatus: detail.runnerStatus,
      winRunnerOdds: detail.winRunnerOdds,
    };
    const status = detail.runnerStatus ?? runner.runnerStatus;
    if (status && status !== 'ACTIVE') continue;
    const odds = americanPrice(
      detail.winRunnerOdds?.americanDisplayOdds?.americanOdds ??
        runner.winRunnerOdds?.americanDisplayOdds?.americanOdds,
    );
    if (odds == null) continue;
    const name = String(runner.runnerName ?? '').trim();
    if (!name) continue;
    rows.push({
      marketType: String(market.marketType ?? ''),
      name,
      price: odds,
      selectionId: String(runner.selectionId ?? detail.selectionId ?? name),
    });
  }
  return rows;
}

/** One race becomes one event per posted driver bet. The board picks the
 *  hardest bet clearing the run's favorite floor for each driver. */
export async function outrightSlate(
  sportKey: string,
  sport: FanDuelSport,
  from: string,
  to: string,
): Promise<FdSlateEvent[]> {
  const { events, markets } = attachmentsOf(await getJson(layoutUrl(sport)));
  const byEvent = new Map<string, FdMarket[]>();
  for (const market of Object.values(markets)) {
    const type = market.marketType as (typeof F1_DRIVER_MARKETS)[number]['type'] | undefined;
    if (type == null || !F1_DRIVER_RANK.has(type)) continue;
    const list = byEvent.get(String(market.eventId)) ?? [];
    list.push(market);
    byEvent.set(String(market.eventId), list);
  }

  const races: { event: FdEvent; openDate: string; markets: FdMarket[] }[] = [];
  for (const event of Object.values(events)) {
    if (sport.competitionId != null && String(event.competitionId) !== String(sport.competitionId)) continue;
    if (!event.openDate) continue;
    const commence = Date.parse(event.openDate);
    if (from && commence < Date.parse(from)) continue;
    // Half-open window: the next Eastern midnight is the next day (R09).
    if (to && commence >= Date.parse(to)) continue;
    const found = byEvent.get(String(event.eventId)) ?? [];
    if (!found.length) continue;
    races.push({ event, openDate: event.openDate, markets: found });
  }
  if (!races.length) return [];

  const prices = await fetchPrices(races.flatMap((race) => race.markets.map((market) => String(market.marketId))));
  const now = new Date().toISOString();
  const slate: FdSlateEvent[] = [];
  for (const race of races) {
    const quotes = race.markets.flatMap((market) => runnerQuotes(market, prices.get(String(market.marketId))));
    const raceName = raceLabel(String(race.event.name ?? ''));
    for (const bet of postedDriverBets(quotes)) {
      slate.push({
        id: `${race.event.eventId}:${bet.selectionId}`,
        sport_key: sportKey,
        sport_title: raceName,
        home_team: bet.name,
        away_team: raceName,
        commence_time: oddsStamp(race.openDate),
        bookmakers: [
          {
            key: 'fanduel',
            last_update: now,
            markets: [
              {
                key: 'h2h',
                last_update: now,
                outcomes: [{ name: bet.name, price: bet.price, description: bet.phrase }],
              },
            ],
          },
        ],
      });
    }
  }
  return slate;
}

/** Slate games in the requested window, normalized like a The Odds API slate response. */
