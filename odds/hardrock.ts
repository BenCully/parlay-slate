// Hard Rock Bet share links carry selection ids. The sportsbook answers GetEvents on its GraphQL route.
// Selection ids are wider than a JS number, so the body is quoted before it is parsed. Prices come from the root ladder.
import { BROWSER } from './http.js';

export type HardRockSelection = {
  id: string;
  eventName: string;
  startTime: string | null;
  sport: string | null;
  league: string | null;
  market: string;
  name: string;
  american: number | null;
  opposites: { name: string; american: number }[];
};

const GRAPHQL = 'https://api.hardrocksportsbook.com/java-graphql/graphql?operationName=GetEvents';
const LADDER = 'https://api.hardrocksportsbook.com/sportsbook/v1/api/getRootLadder';

const EVENTS = `query GetEvents($filters: [Filter], $segment: String, $region: String, $language: String, $channel: String) {
  betSync(cmsSegment: $segment, region: $region, language: $language, channel: $channel) {
    events(filters: $filters) {
      data {
        id
        name
        sport
        compName
        eventTime
        markets(keyMarkets: false) {
          id
          name
          type
          line
          selection { id name rootIdx }
        }
      }
    }
  }
}`;

const LIST = `query GetEvents($filters: [Filter], $segment: String, $region: String, $language: String, $channel: String) {
  betSync(cmsSegment: $segment, region: $region, language: $language, channel: $channel) {
    events(filters: $filters) { data { id } }
  }
}`;

/** Selection ids from hardrock://betslip/1,2,3. The ids stay strings. They are wider than a JS number. */
export function hardRockSelectionIds(value: string) {
  const match = /betslip\/([0-9,]{4,})/i.exec(value);
  if (!match?.[1]) return [];
  return [...new Set(match[1].split(',').map((id) => id.trim()).filter((id) => /^\d{4,}$/.test(id)))];
}

type LadderRow = { rootIndex?: number; moneyline?: string };

/** Quote integers that do not fit in a JS number, then parse. */
export function parseHardRockJson(text: string): unknown {
  const quoted = text.replace(/(?<=[:[])(\d{15,})(?=[,}\]])/g, '"$1"');
  return JSON.parse(quoted) as unknown;
}

export function readHardRockSelections(body: unknown, ladder: LadderRow[] = []): HardRockSelection[] {
  const prices = new Map<number, number>();
  for (const row of ladder) {
    const american = numberOrNull(row.moneyline);
    if (row.rootIndex != null && american != null) prices.set(row.rootIndex, american);
  }
  return eventsOf(body).flatMap((event) => marketsOf(event).flatMap((market) => {
    const selections = selectionsOf(market);
    return selections.map((selection) => {
      const american = numberOrNull(selection.american ?? selection.americanOdds) ?? (typeof selection.rootIdx === 'number' ? prices.get(selection.rootIdx) ?? null : null);
      const opposites = selections.flatMap((other) => {
        if (String(other.id ?? '') === String(selection.id ?? '')) return [];
        const price = numberOrNull(other.american ?? other.americanOdds) ?? (typeof other.rootIdx === 'number' ? prices.get(other.rootIdx) ?? null : null);
        return price == null ? [] : [{ name: String(other.name ?? ''), american: price }];
      });
      return {
        id: String(selection.id ?? ''),
        eventName: String(event.name ?? event.eventName ?? 'Unknown matchup'),
        startTime: timeOf(event.eventTime ?? event.startTime),
        sport: event.sport == null ? null : String(event.sport),
        league: event.compName == null && event.league == null ? null : String(event.compName ?? event.league),
        market: String(market.name ?? market.market ?? 'Market'),
        name: String(selection.name ?? selection.selection ?? ''),
        american,
        opposites,
      };
    });
  })).filter((row) => row.id && row.name);
}

function eventsOf(body: unknown): Record<string, unknown>[] {
  if (!body || typeof body !== 'object') return [];
  const record = body as {
    selections?: unknown;
    data?: { selections?: unknown; betslip?: { selections?: unknown }; betSync?: { events?: { data?: unknown } } };
  };
  const graphql = record.data?.betSync?.events?.data;
  if (Array.isArray(graphql)) return graphql.filter(isRecord);
  if (Array.isArray(record.selections)) return [{ selections: record.selections, name: 'Unknown matchup' }];
  const nested = record.data?.selections ?? record.data?.betslip?.selections;
  if (Array.isArray(nested)) return [{ selections: nested, name: 'Unknown matchup' }];
  return [];
}

function marketsOf(event: Record<string, unknown>): Record<string, unknown>[] {
  if (Array.isArray(event.markets)) return event.markets.filter(isRecord);
  if (Array.isArray(event.selections)) return [{ name: event.market ?? 'Market', selection: event.selections }];
  return [];
}

function selectionsOf(market: Record<string, unknown>): Record<string, unknown>[] {
  const rows = market.selection ?? market.selections;
  return Array.isArray(rows) ? rows.filter(isRecord) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}

function timeOf(value: unknown) {
  if (typeof value === 'string' && value) return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    return new Date(ms).toISOString();
  }
  return null;
}

function numberOrNull(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value) && value !== 0) return Math.round(value);
  if (typeof value !== 'string') return null;
  const price = Number(value.replace(/[−–]/g, '-'));
  return Number.isFinite(price) && price !== 0 ? Math.round(price) : null;
}

async function postGraph(query: string, ids: string[], by: 'selectionIds' | 'id'): Promise<unknown> {
  const response = await fetch(GRAPHQL, {
    method: 'POST',
    headers: {
      'User-Agent': BROWSER,
      Accept: 'application/json',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      operationName: 'GetEvents',
      query,
      variables: {
        filters: [{ field: by, values: ids }],
        segment: 'IL',
        region: 'us',
        language: 'en',
        channel: 'ILLINOIS_ONLINE',
      },
    }),
  });
  if (!response.ok) return null;
  return parseHardRockJson(await response.text());
}

async function rootLadder(): Promise<LadderRow[]> {
  const response = await fetch(LADDER, { headers: { 'User-Agent': BROWSER, Accept: 'application/json' } });
  if (!response.ok) return [];
  const body = await response.json() as { PriceAdjustmentDetailsResponse?: { rootLadder?: LadderRow[] } };
  return body.PriceAdjustmentDetailsResponse?.rootLadder ?? [];
}

export async function hardRockSelections(ids: string[]): Promise<HardRockSelection[]> {
  if (!ids.length) return [];
  try {
    const listed = await postGraph(LIST, ids, 'selectionIds');
    const eventIds = eventsOf(listed).map((event) => String(event.id ?? '')).filter(Boolean);
    const ladder = await rootLadder();
    const events = [];
    for (const id of eventIds) {
      const body = await postGraph(EVENTS, [id], 'id');
      events.push(...eventsOf(body));
    }
    const rows = readHardRockSelections({ data: { betSync: { events: { data: events } } } }, ladder);
    const wanted = new Set(ids);
    return rows.filter((row) => wanted.has(row.id));
  } catch {
    return [];
  }
}
