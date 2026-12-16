// Hard Rock Bet share links carry selection ids. The sportsbook answers GetEvents on its GraphQL route.
// Node fetch is blocked by the edge, so these calls use curl HTTP/1.1, the same way BetMGM does.
// Selection ids are wider than a JS number, so the body is quoted before it is parsed. Prices come from the root ladder.
import { execFile } from 'node:child_process';
import { rethrowIfStopped, runSignal } from '../core/progress.js';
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
const SEGMENT = 'https://api.hardrocksportsbook.com/sportsbook/v1/api/whatsMySegment';
const ORIGIN = 'https://app.hardrock.bet';

export type HardRockPlace = {
  segment: string;
  channel: string;
  region: string;
  language: string;
};

/** Public state channels. A share built in one state is read from that channel when the server's geo misses it. */
export const HARD_ROCK_PLACES: HardRockPlace[] = [
  { segment: 'AZ', channel: 'ARIZONA_ONLINE', region: 'us', language: 'en' },
  { segment: 'CO', channel: 'COLORADO_ONLINE', region: 'us', language: 'en' },
  { segment: 'FL', channel: 'FLORIDA_ONLINE', region: 'us', language: 'en' },
  { segment: 'IL', channel: 'ILLINOIS_ONLINE', region: 'us', language: 'en' },
  { segment: 'IN', channel: 'INDIANA_ONLINE', region: 'us', language: 'en' },
  { segment: 'MI', channel: 'MICHIGAN_ONLINE', region: 'us', language: 'en' },
  { segment: 'NJ', channel: 'NEW_JERSEY_ONLINE', region: 'us', language: 'en' },
  { segment: 'OH', channel: 'OHIO_ONLINE', region: 'us', language: 'en' },
  { segment: 'TN', channel: 'TENNESSEE_ONLINE', region: 'us', language: 'en' },
  { segment: 'VA', channel: 'VIRGINIA_ONLINE', region: 'us', language: 'en' },
];

const LIST = `query GetEvents($filters: [Filter], $segment: String, $region: String, $language: String, $channel: String) {
  betSync(cmsSegment: $segment, region: $region, language: $language, channel: $channel) {
    events(filters: $filters) { data { id } }
  }
}`;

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

/** The viewer's segment from whatsMySegment. Language stays en so team names stay full. */
export function readHardRockPlace(body: unknown): HardRockPlace | null {
  if (!body || typeof body !== 'object') return null;
  const result = (body as { Result?: unknown }).Result;
  if (!result || typeof result !== 'object') return null;
  const record = result as {
    cmsCode?: unknown;
    forLayoutSegmentCode?: unknown;
    channelCode?: unknown;
    regionCode?: unknown;
  };
  const segment = text(record.cmsCode) || text(record.forLayoutSegmentCode);
  const channel = text(record.channelCode);
  if (!segment || !channel) return null;
  const region = text(record.regionCode).toLowerCase() || 'us';
  return { segment, channel, region, language: 'en' };
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function hardRockOfferVariables(ids: string[], place: HardRockPlace) {
  return {
    filters: [{ field: 'selectionIds', values: ids }],
    segment: place.segment,
    region: place.region,
    language: place.language,
    channel: place.channel,
  };
}

/** Selection ids from hardrock://betslip/1,2,3. The ids stay strings. They are wider than a JS number. */
export function hardRockSelectionIds(value: string) {
  const match = /betslip\/([0-9,]{4,})/i.exec(value) ?? /betslip\/([0-9,]{4,})/i.exec(percentDecoded(value));
  if (!match?.[1]) return [];
  return [
    ...new Set(
      match[1]
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^\d{4,}$/.test(id)),
    ),
  ];
}

/** share.hardrock.bet carries deep_link_value with %3A and %2F instead of : and /. */
function percentDecoded(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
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
  return eventsOf(body)
    .flatMap((event) =>
      marketsOf(event).flatMap((market) => {
        const selections = selectionsOf(market);
        return selections.map((selection) => {
          const american =
            numberOrNull(selection.american ?? selection.americanOdds) ??
            (typeof selection.rootIdx === 'number' ? (prices.get(selection.rootIdx) ?? null) : null);
          const opposites = selections.flatMap((other) => {
            if (String(other.id ?? '') === String(selection.id ?? '')) return [];
            const price =
              numberOrNull(other.american ?? other.americanOdds) ??
              (typeof other.rootIdx === 'number' ? (prices.get(other.rootIdx) ?? null) : null);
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
      }),
    )
    .filter((row) => row.id && row.name);
}

function eventsOf(body: unknown): Record<string, unknown>[] {
  if (!body || typeof body !== 'object') return [];
  const record = body as {
    selections?: unknown;
    data?: {
      selections?: unknown;
      betslip?: { selections?: unknown };
      betSync?: { events?: { data?: unknown } };
    };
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

type CurlResult = { status: number; json: unknown | null };

function curlText(url: string, body?: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const args = [
      '--http1.1',
      '-sS',
      '--max-time',
      '30',
      '-w',
      '\n%{http_code}',
      '-H',
      `User-Agent: ${BROWSER}`,
      '-H',
      'Accept: application/json',
      '-H',
      `Origin: ${ORIGIN}`,
      '-H',
      `Referer: ${ORIGIN}/`,
    ];
    if (body != null) args.push('-H', 'content-type: application/json', '--data-binary', '@-');
    args.push(url);
    const child = execFile('curl', args, { maxBuffer: 64 * 1024 * 1024, timeout: 35_000 }, (error, stdout) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else {
        const lines = stdout.trimEnd().split('\n');
        const status = Number(lines.at(-1));
        resolve({
          status: Number.isFinite(status) ? status : 0,
          text: lines.slice(0, -1).join('\n'),
        });
      }
    });
    let settled = false;
    const signal = runSignal();
    const onAbort = () => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      reject(Object.assign(new Error('The run was cancelled.'), { name: 'RunCancelled' }));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdin?.end(body ?? '');
  });
}

async function curlJson(url: string, body?: string): Promise<CurlResult> {
  let result: { status: number; text: string };
  try {
    result = await curlText(url, body);
  } catch (error) {
    rethrowIfStopped(error);
    return { status: 0, json: null };
  }
  if (result.status < 200 || result.status >= 300) return { status: result.status, json: null };
  try {
    return { status: result.status, json: parseHardRockJson(result.text) };
  } catch {
    return { status: result.status, json: null };
  }
}

function offerAnswered(body: unknown) {
  if (!body || typeof body !== 'object') return false;
  const events = (body as { data?: { betSync?: { events?: unknown } } }).data?.betSync?.events;
  return !!events && typeof events === 'object';
}

let placeTask: Promise<HardRockPlace | null> | null = null;

function viewerPlace() {
  placeTask ??= curlJson(SEGMENT)
    .then((result) => readHardRockPlace(result.json))
    .catch(() => null);
  return placeTask;
}

function placesToAsk(viewer: HardRockPlace | null) {
  const places = viewer ? [viewer] : [];
  for (const place of HARD_ROCK_PLACES) {
    if (!places.some((item) => item.channel === place.channel && item.segment === place.segment)) places.push(place);
  }
  return places;
}

async function rootLadder(): Promise<LadderRow[]> {
  const result = await curlJson(LADDER);
  const body = result.json as {
    PriceAdjustmentDetailsResponse?: { rootLadder?: LadderRow[] };
  } | null;
  return body?.PriceAdjustmentDetailsResponse?.rootLadder ?? [];
}

export type HardRockRead = { rows: HardRockSelection[]; answered: boolean };

/** Look up selection ids on the public offer. `answered` is false when every state channel was blocked. */
export async function fetchHardRockSelections(ids: string[]): Promise<HardRockRead> {
  if (!ids.length) return { rows: [], answered: true };
  const wanted = new Set(ids);
  const found = new Map<string, HardRockSelection>();
  let answered = false;
  try {
    const ladder = await rootLadder();
    const places = placesToAsk(await viewerPlace());
    for (const place of places) {
      const missing = ids.filter((id) => !found.has(id));
      if (!missing.length) break;
      const listed = await curlJson(
        GRAPHQL,
        JSON.stringify({
          operationName: 'GetEvents',
          query: LIST,
          variables: hardRockOfferVariables(missing, place),
        }),
      );
      if (!offerAnswered(listed.json)) continue;
      answered = true;
      const eventIds = eventsOf(listed.json)
        .map((event) => String(event.id ?? ''))
        .filter(Boolean);
      for (const eventId of eventIds) {
        const detail = await curlJson(
          GRAPHQL,
          JSON.stringify({
            operationName: 'GetEvents',
            query: EVENTS,
            variables: {
              filters: [{ field: 'id', values: [eventId] }],
              segment: place.segment,
              region: place.region,
              language: place.language,
              channel: place.channel,
            },
          }),
        );
        if (!offerAnswered(detail.json)) continue;
        for (const row of readHardRockSelections(detail.json, ladder)) {
          if (wanted.has(row.id)) found.set(row.id, row);
        }
      }
    }
  } catch (error) {
    rethrowIfStopped(error);
    return { rows: [...found.values()], answered };
  }
  return { rows: ids.flatMap((id) => found.get(id) ?? []), answered };
}

export async function hardRockSelections(ids: string[]): Promise<HardRockSelection[]> {
  const read = await fetchHardRockSelections(ids);
  return read.rows;
}
