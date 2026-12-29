// One ESPN game summary: DraftKings open and current prices, and the posted
// officials. A miss returns nothing and never fails the run. Pregame `close`
// is the current price. After the game starts, `live` is the current price.
// A live field that does not parse stays null, and a cached pregame body is
// not reused once the scoreboard says the game is in progress or final.
// Officials come off that same body.
import { envValue } from '../core/env.js';
import { assertNetworkAllowed } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import type { SavedMarketOpen, SavedOfficial } from '../shared/saved-slate.js';
import { mapPool } from '../slate/pool.js';
import type { WeatherGameRef } from '../weather/types.js';
import { loadScoreboard, matchEspnEvents } from '../weather/venue.js';
import { readEspnCacheStamped, writeEspnCache } from './cache.js';

const ESPN_HOSTS = new Set(['site.api.espn.com', 'site.web.api.espn.com']);

type PickSide = {
  openPrice: number | null;
  openPoint: number | null;
  currentPrice: number | null;
  currentPoint: number | null;
};

export type ParsedPickcenter = {
  provider: 'DraftKings';
  observedAt: string;
  moneyline: { home: PickSide; away: PickSide };
  spread: { home: PickSide; away: PickSide };
  total: { over: PickSide; under: PickSide };
};

export type EventMarketOpen = {
  home: string;
  away: string;
  /** True when the ESPN home team is this game's away team. */
  swapped: boolean;
  lines: ParsedPickcenter | null;
  /** Null when this summary listed no officials. */
  officials: SavedOfficial[] | null;
};

/** Unset reads the summaries. `0` skips them. Display only. */
export function marketOpenEnabled() {
  return envValue('PARLAY_MARKET_OPEN') !== '0';
}

export function summaryUrl(scoreboard: string, espnEventId: string): string | null {
  let url: URL;
  try {
    url = new URL(scoreboard);
  } catch {
    return null;
  }
  if (!ESPN_HOSTS.has(url.hostname) || !url.pathname.endsWith('/scoreboard')) return null;
  url.pathname = url.pathname.replace(/\/scoreboard$/, '/summary');
  url.search = '';
  url.searchParams.set('event', espnEventId);
  return url.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function american(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value !== 0) return Math.round(value);
  if (typeof value !== 'string') return null;
  const parsed = Number(value.trim().replace(/,/g, ''));
  if (!Number.isFinite(parsed) || parsed === 0) return null;
  return Math.round(parsed);
}

function lineNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const cleaned = value
    .trim()
    .replace(/^[ouOU]/, '')
    .replace(/,/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function readQuote(value: unknown): PickSide {
  const row = isRecord(value) ? value : {};
  const open = isRecord(row.open) ? row.open : {};
  const close = isRecord(row.close) ? row.close : {};
  // A posted live quote owns this side. OFF, zero, or any other value that
  // does not parse stays null. Close is not a stand-in, and neither is zero.
  const liveRow = isRecord(row.live) ? row.live : null;
  return {
    openPrice: american(open.odds),
    openPoint: lineNumber(open.line),
    currentPrice: liveRow ? american(liveRow.odds) : american(close.odds),
    currentPoint: liveRow ? lineNumber(liveRow.line) : lineNumber(close.line),
  };
}

function homeAway(value: unknown): { home: PickSide; away: PickSide } {
  const row = isRecord(value) ? value : {};
  return { home: readQuote(row.home), away: readQuote(row.away) };
}

function overUnder(value: unknown): { over: PickSide; under: PickSide } {
  const row = isRecord(value) ? value : {};
  return { over: readQuote(row.over), under: readQuote(row.under) };
}

function useful(side: PickSide) {
  return side.openPrice != null || side.openPoint != null || side.currentPrice != null || side.currentPoint != null;
}

const NAME_MAX = 120;
const POSITION_MAX = 80;
const CREW_MAX = 12;

function textField(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, max);
  return text.length > 0 ? text : null;
}

/** Posted crew from gameInfo.officials, or null when the summary lists none. */
export function parseOfficials(body: unknown): SavedOfficial[] | null {
  if (!isRecord(body) || !isRecord(body.gameInfo) || !Array.isArray(body.gameInfo.officials)) return null;
  const crew: SavedOfficial[] = [];
  for (const item of body.gameInfo.officials) {
    if (!isRecord(item)) continue;
    const name = textField(item.displayName, NAME_MAX);
    if (!name) continue;
    const position = isRecord(item.position) ? textField(item.position.displayName, POSITION_MAX) : null;
    crew.push({ name, position });
    if (crew.length === CREW_MAX) break;
  }
  return crew.length > 0 ? crew : null;
}

/** DraftKings pickcenter, or null when the summary has none. */
export function parsePickcenter(body: unknown, observedAt: string): ParsedPickcenter | null {
  if (!isRecord(body) || !Array.isArray(body.pickcenter)) return null;
  const row = body.pickcenter.find((item) => {
    if (!isRecord(item) || !isRecord(item.provider)) return false;
    return typeof item.provider.name === 'string' && item.provider.name.toLowerCase() === 'draftkings';
  });
  if (!isRecord(row)) return null;
  const moneyline = homeAway(row.moneyline);
  const spread = homeAway(row.pointSpread);
  const total = overUnder(row.total);
  const sides = [moneyline.home, moneyline.away, spread.home, spread.away, total.over, total.under];
  if (!sides.some(useful)) return null;
  return { provider: 'DraftKings', observedAt, moneyline, spread, total };
}

function readSide(
  lines: ParsedPickcenter,
  decision: { market: string; team: string; side: string | null },
  event: EventMarketOpen,
): PickSide | null {
  if (decision.market === 'total') {
    if (decision.side === 'Under') return lines.total.under;
    if (decision.side === 'Over') return lines.total.over;
    const overHasPoint = lines.total.over.openPoint != null || lines.total.over.currentPoint != null;
    const point = overHasPoint ? lines.total.over : lines.total.under;
    return {
      openPrice: null,
      openPoint: point.openPoint,
      currentPrice: null,
      currentPoint: point.currentPoint,
    };
  }
  if (decision.market !== 'moneyline' && decision.market !== 'spread') return null;
  const team = decision.team.trim();
  let side: 'home' | 'away' | null = null;
  if (team && team === event.home.trim()) side = 'home';
  else if (team && team === event.away.trim()) side = 'away';
  if (!side) return null;
  if (event.swapped) side = side === 'home' ? 'away' : 'home';
  const bucket = decision.market === 'spread' ? lines.spread : lines.moneyline;
  return bucket[side];
}

/** The row's market, or null when this game has nothing to show for it. */
export function marketOpenFor(
  decision: { market: string; team: string; side: string | null },
  event: EventMarketOpen | undefined,
): SavedMarketOpen | null {
  if (!event?.lines) return null;
  const side = readSide(event.lines, decision, event);
  if (!side || !useful(side)) return null;
  if (decision.market !== 'moneyline' && decision.market !== 'spread' && decision.market !== 'total') return null;
  return {
    provider: 'DraftKings',
    market: decision.market,
    openPrice: side.openPrice,
    openPoint: side.openPoint,
    currentPrice: side.currentPrice,
    currentPoint: side.currentPoint,
    observedAt: event.lines.observedAt,
  };
}

function phaseOf(holder: unknown): string {
  if (!isRecord(holder) || !isRecord(holder.status)) return '';
  const status = holder.status;
  const typed = isRecord(status.type) && typeof status.type.state === 'string' ? status.type.state : '';
  const label = typed || (typeof status.state === 'string' ? status.state : '');
  return label.trim().toLowerCase();
}

/** Scoreboard phase for one event. Competition status wins; the event status is the older shape. */
function eventPhase(body: unknown, espnEventId: string): string {
  if (!isRecord(body) || !Array.isArray(body.events)) return '';
  for (const event of body.events) {
    if (!isRecord(event) || (typeof event.id === 'string' ? event.id.trim() : '') !== espnEventId) continue;
    const competition = Array.isArray(event.competitions) ? event.competitions[0] : undefined;
    return phaseOf(competition) || phaseOf(event);
  }
  return '';
}

function marketHasLive(value: unknown) {
  if (!isRecord(value)) return false;
  return Object.values(value).some((side) => isRecord(side) && isRecord(side.live));
}

/** True when the summary already carries a live quote. A pregame body has none. */
function bodyHasLiveQuotes(body: unknown) {
  if (!isRecord(body) || !Array.isArray(body.pickcenter)) return false;
  return body.pickcenter.some((item) => {
    if (!isRecord(item)) return false;
    return marketHasLive(item.moneyline) || marketHasLive(item.pointSpread) || marketHasLive(item.total);
  });
}

async function readSummary(url: string, phase: string): Promise<{ body: unknown; observedAt: string } | null> {
  try {
    const cached = await readEspnCacheStamped(url, 'day');
    if (cached) {
      // The day cache key is only the summary URL, so a pregame body is still
      // fresh after tip. Do not use it as the current price, and do not fetch
      // a replacement. A body that already has live quotes stays inside its TTL.
      if ((phase === 'in' || phase === 'post') && !bodyHasLiveQuotes(cached.body)) return null;
      return { body: cached.body, observedAt: cached.savedAt };
    }
    assertNetworkAllowed('espn');
    const response = await fetch(url, {
      signal: linkedTimeout(10_000),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const observedAt = new Date().toISOString();
    await writeEspnCache(url, body, observedAt);
    return { body, observedAt };
  } catch (error) {
    rethrowIfStopped(error);
    return null;
  }
}

/**
 * One summary read per matched game. The same body supplies the DraftKings
 * line and the posted officials. A scoreboard miss, a summary miss, or a
 * disabled flag returns an empty map.
 */
export async function loadMarketOpens(input: {
  scoreboard: string;
  day?: string;
  games: WeatherGameRef[];
}): Promise<Map<string, EventMarketOpen>> {
  const out = new Map<string, EventMarketOpen>();
  try {
    if (!marketOpenEnabled()) return out;
    const games = input.games.filter((game) => game.eventId);
    if (!games.length) return out;
    let body: unknown;
    try {
      body = await loadScoreboard(input.scoreboard, input.day);
    } catch (error) {
      rethrowIfStopped(error);
      console.error('ESPN opening line was not read.');
      return out;
    }
    const matches = matchEspnEvents(body, games);
    await mapPool(matches, 4, async (match) => {
      const url = summaryUrl(input.scoreboard, match.espnEventId);
      if (!url) return;
      const read = await readSummary(url, eventPhase(body, match.espnEventId));
      if (!read) return;
      const lines = parsePickcenter(read.body, read.observedAt);
      const officials = parseOfficials(read.body);
      if (!lines && !officials) return;
      out.set(match.eventId, { home: match.home, away: match.away, swapped: match.swapped, lines, officials });
    });
    return out;
  } catch (error) {
    rethrowIfStopped(error);
    console.error('ESPN opening line was not read.');
    return out;
  }
}
