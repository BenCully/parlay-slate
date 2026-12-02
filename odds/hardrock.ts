// Hard Rock Bet share links carry selection ids. Plain requests to the share host are often blocked.
// This client asks the book's public GraphQL route and leaves a miss for the browser capture.
import { fetchJson, BROWSER } from './http.js';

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

const ENDPOINTS = [
  'https://api.hardrock.bet/graphql',
  'https://api.hardrocksportsbook.com/graphql',
];

const QUERY = `query Betslip($ids: [String!]!) {
  selections(ids: $ids) {
    id
    name
    american: americanOdds
    market
    eventName
    startTime
    sport
    league
    opposites { name american: americanOdds }
  }
}`;

/** Selection ids from hardrock://betslip/1,2,3. The ids stay strings. They are wider than a JS number. */
export function hardRockSelectionIds(value: string) {
  const match = /betslip\/([0-9,]{4,})/i.exec(value);
  if (!match?.[1]) return [];
  return [...new Set(match[1].split(',').map((id) => id.trim()).filter((id) => /^\d{4,}$/.test(id)))];
}

export function readHardRockSelections(body: unknown): HardRockSelection[] {
  const rows = selectionRows(body);
  return rows.map((row) => ({
    id: String(row.id ?? ''),
    eventName: String(row.eventName ?? row.matchup ?? 'Unknown matchup'),
    startTime: typeof row.startTime === 'string' ? row.startTime : typeof row.start === 'string' ? row.start : null,
    sport: row.sport == null ? null : String(row.sport),
    league: row.league == null ? null : String(row.league),
    market: String(row.market ?? row.marketName ?? 'Market'),
    name: String(row.name ?? row.selection ?? ''),
    american: numberOrNull(row.american ?? row.americanOdds ?? row.odds),
    opposites: Array.isArray(row.opposites)
      ? row.opposites.flatMap((opposite) => {
          const item = opposite as { name?: unknown; american?: unknown };
          const american = numberOrNull(item.american);
          return american == null ? [] : [{ name: String(item.name ?? ''), american }];
        })
      : [],
  })).filter((row) => row.id && row.name);
}

function selectionRows(body: unknown): Record<string, unknown>[] {
  if (!body || typeof body !== 'object') return [];
  const record = body as { selections?: unknown; data?: { selections?: unknown; betslip?: { selections?: unknown } } };
  const direct = record.selections ?? record.data?.selections ?? record.data?.betslip?.selections;
  return Array.isArray(direct) ? direct.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object') : [];
}

function numberOrNull(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value) && value !== 0) return Math.round(value);
  if (typeof value !== 'string') return null;
  const price = Number(value.replace(/[−–]/g, '-'));
  return Number.isFinite(price) && price !== 0 ? Math.round(price) : null;
}

export async function hardRockSelections(ids: string[]): Promise<HardRockSelection[]> {
  for (const endpoint of ENDPOINTS) {
    try {
      const body = await fetchJson(endpoint, {
        'User-Agent': BROWSER,
        Accept: 'application/json',
        'content-type': 'application/json',
      }, 'Hard Rock Bet', {
        method: 'POST',
        body: JSON.stringify({ query: QUERY, variables: { ids } }),
      });
      const rows = readHardRockSelections(body);
      if (rows.length) return rows;
    } catch {
      // A 403 or an unknown schema falls through to the browser capture.
    }
  }
  return [];
}
