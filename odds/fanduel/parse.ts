// FanDuel's internal sportsbook API, normalized into the shape the boards read from The Odds API.
// Turn it on with ODDS_SOURCE=fanduel. It needs no Odds API key and spends no credits.
// Games come from the content-managed page. Player props come from the facet search for that event.
// Team names resolve to ESPN display names with no prompt. A miss keeps the FanDuel name.
import { assertNetworkAllowed } from '../../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../../core/progress.js';
import { readEspnCache, writeEspnCache } from '../../espn/cache.js';
import { aliasTarget, clubKey, matchKey } from '../../espn/evidence.js';
import { implied } from '../../shared/parlay-math.js';
import { oddsStamp } from '../../slate/window.js';
import type { OddsOutcome } from '../cache.js';
import { placeholderEvent } from '../direct.js';
import { americanPrice, fetchJson } from '../http.js';
import type { PropOutcome } from './props.js';

export const SPORTSBOOK_APP = 'FhMFpcPWXMeyZxOx';
const REGION = 'IL';
const LAYOUT = 'https://api.sportsbook.fanduel.com/sbapi/content-managed-page';
const PRICES = 'https://smp.il.sportsbook.fanduel.com/api/sports/fixedodds/readonly/v1/getMarketPrices?priceHistory=0';
const FACET = 'https://scan.il.sportsbook.fanduel.com/api/sports/navigation/facet/v1.0/search';
const TEAMS = 'https://site.api.espn.com/apis/site/v2/sports';

export type FanDuelSport = {
  page: string;
  customPageId?: string;
  eventTypeId: number;
  competitionId?: number | string;
  teams: string;
  match: 'football' | 'club';
  /** Driver prices for one race, not a home and away moneyline. Formula 1 uses this. */
  outright?: boolean;
  /** This book does not post the league. The teams path still resolves names for the other books. */
  empty?: boolean;
  /** Match keys for this league only. A direct ESPN hit still wins. */
  aliases?: Record<string, string>;
};

export const SPORTS: Record<string, FanDuelSport> = {
  americanfootball_nfl: {
    page: 'CUSTOM',
    customPageId: 'nfl',
    eventTypeId: 6423,
    competitionId: 12282733,
    teams: 'football/nfl',
    match: 'football',
  },
  americanfootball_ncaaf: {
    page: 'CUSTOM',
    customPageId: 'ncaaf',
    eventTypeId: 6423,
    competitionId: 12529073,
    teams: 'football/college-football',
    match: 'football',
  },
  basketball_nba: {
    page: 'CUSTOM',
    customPageId: 'nba',
    eventTypeId: 7522,
    competitionId: 10547864,
    teams: 'basketball/nba',
    match: 'football',
  },
  basketball_ncaab: {
    page: 'CUSTOM',
    customPageId: 'ncaab',
    eventTypeId: 7522,
    competitionId: 10861937,
    teams: 'basketball/mens-college-basketball',
    match: 'football',
  },
  basketball_wncaab: {
    page: 'CUSTOM',
    customPageId: 'ncaaw',
    eventTypeId: 7522,
    competitionId: 11844241,
    teams: 'basketball/womens-college-basketball',
    match: 'football',
  },
  icehockey_nhl: {
    page: 'CUSTOM',
    customPageId: 'nhl',
    eventTypeId: 7524,
    competitionId: 12550521,
    teams: 'hockey/nhl',
    match: 'football',
  },
  // The hockey board has no NCAA game competition. The championship outright is not a slate.
  icehockey_ncaah: {
    page: 'SPORT',
    eventTypeId: 7524,
    teams: 'hockey/mens-college-hockey',
    match: 'football',
    empty: true,
    aliases: {
      augustana: 'augustana (sd) vikings',
      'augustana south dakota': 'augustana sd vikings',
    },
  },
  icehockey_wncaah: {
    page: 'SPORT',
    eventTypeId: 7524,
    teams: 'hockey/womens-college-hockey',
    match: 'football',
    empty: true,
  },
  baseball_mlb: {
    page: 'CUSTOM',
    customPageId: 'mlb',
    eventTypeId: 7511,
    teams: 'baseball/mlb',
    match: 'football',
  },
  soccer_epl: {
    page: 'SPORT',
    eventTypeId: 1,
    competitionId: 10932509,
    teams: 'soccer/eng.1',
    match: 'club',
  },
  soccer_uefa_champs_league: {
    page: 'SPORT',
    eventTypeId: 1,
    competitionId: 228,
    teams: 'soccer/uefa.champions',
    match: 'club',
  },
  soccer_spain_la_liga: {
    page: 'SPORT',
    eventTypeId: 1,
    competitionId: 117,
    teams: 'soccer/esp.1',
    match: 'club',
  },
  soccer_italy_serie_a: {
    page: 'SPORT',
    eventTypeId: 1,
    competitionId: 81,
    teams: 'soccer/ita.1',
    match: 'club',
  },
  soccer_germany_bundesliga: {
    page: 'SPORT',
    eventTypeId: 1,
    competitionId: 59,
    teams: 'soccer/ger.1',
    match: 'club',
  },
  soccer_france_ligue_one: {
    page: 'SPORT',
    eventTypeId: 1,
    competitionId: 55,
    teams: 'soccer/fra.1',
    match: 'club',
  },
  soccer_usa_mls: {
    page: 'SPORT',
    eventTypeId: 1,
    competitionId: 141,
    teams: 'soccer/usa.1',
    match: 'club',
  },
  // Motor Sport event type 8. Competition 12433415 is Formula 1, not NASCAR on the same page.
  motorsport_f1: {
    page: 'SPORT',
    eventTypeId: 8,
    competitionId: 12433415,
    teams: 'racing/f1',
    match: 'football',
    outright: true,
  },
};

/** FanDuel names that ESPN spells differently. Football keys keep spaces. Club keys are clubKey. */
const TEAM_ALIASES: Record<string, string> = {
  'sam houston state': 'sam houston bearkats',
  'appalachian state': 'app state mountaineers',
  connecticut: 'uconn huskies',
  hawaii: "hawai'i rainbow warriors",
  'miami florida': 'miami hurricanes',
  'paris st g': 'paris saint-germain',
  'man city': 'manchester city',
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'nottm forest': 'nottingham forest',
  spurs: 'tottenham hotspur',
  wolves: 'wolverhampton wanderers',
  psg: 'paris saint-germain',
};

function headers() {
  return { 'x-sportsbook-region': REGION, 'x-app-version': '1.0', 'User-Agent': 'Mozilla/5.0' };
}

export async function getJson(
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<unknown> {
  return fetchJson(url, { ...headers(), ...init?.headers }, 'FanDuel', {
    method: init?.method,
    body: init?.body,
  });
}

export function layoutUrl(sport: FanDuelSport) {
  const params = new URLSearchParams({
    page: sport.customPageId ? 'CUSTOM' : sport.page,
    eventTypeId: String(sport.eventTypeId),
    pbHorizontal: 'false',
    _ak: SPORTSBOOK_APP,
    timezone: 'America/Chicago',
  });
  if (sport.customPageId) params.set('customPageId', sport.customPageId);
  return `${LAYOUT}?${params}`;
}

const ESPN_TIMEOUT_MS = 10_000;

export type EspnTeam = {
  id?: string | number;
  displayName?: string;
  shortDisplayName?: string;
  location?: string;
  abbreviation?: string;
  name?: string;
};

function teamsFrom(data: unknown): EspnTeam[] {
  const root = data as { sports?: { leagues?: { teams?: { team?: EspnTeam }[] }[] }[] };
  return (root?.sports?.[0]?.leagues ?? []).flatMap((league) =>
    (league.teams ?? []).map((row) => row.team ?? (row as EspnTeam)),
  );
}

export async function espnTeams(sport: FanDuelSport) {
  const url = `${TEAMS}/${sport.teams}/teams?limit=1000`;
  const cached = await readEspnCache(url, 'day');
  if (cached !== undefined) return teamsFrom(cached);
  let res: Response;
  try {
    assertNetworkAllowed('espn');
    res = await fetch(url, { signal: linkedTimeout(ESPN_TIMEOUT_MS) });
  } catch (error) {
    rethrowIfStopped(error);
    const name = error instanceof Error ? error.name : '';
    console.error(
      name === 'TimeoutError' || name === 'AbortError'
        ? `ESPN teams timed out for ${sport.teams}. FanDuel names will be used as posted.`
        : `ESPN teams did not answer for ${sport.teams}. FanDuel names will be used as posted.`,
    );
    return [];
  }
  if (!res.ok) {
    console.error(`ESPN teams returned ${res.status} for ${sport.teams}. FanDuel names will be used as posted.`);
    return [];
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    console.error(`ESPN teams returned an unreadable body for ${sport.teams}. FanDuel names will be used as posted.`);
    return [];
  }
  await writeEspnCache(url, body);
  return teamsFrom(body);
}

function teamKeys(team: EspnTeam, match: 'football' | 'club') {
  const key = (value: unknown) => {
    const text = String(value ?? '').trim();
    if (!text) return '';
    return match === 'football' ? matchKey(text) : clubKey(text);
  };
  const keys = [key(team.displayName)];
  if (match === 'football') keys.push(key(team.shortDisplayName), key(team.location), key(team.abbreviation));
  if (match === 'club') keys.push(key(team.shortDisplayName), key(team.name));
  return [...new Set(keys.filter(Boolean))];
}

export function buildTeamIndex(teams: EspnTeam[], match: 'football' | 'club') {
  const index = new Map<string, EspnTeam[]>();
  for (const team of teams) {
    for (const key of teamKeys(team, match)) {
      const list = index.get(key) ?? [];
      list.push(team);
      index.set(key, list);
    }
  }
  return index;
}

function teamId(team: EspnTeam) {
  return String(team?.id ?? team?.displayName ?? '');
}

function pickIndexed(list: EspnTeam[], key: string, match: 'football' | 'club') {
  const unique: EspnTeam[] = [];
  for (const team of list) {
    if (unique.some((item) => teamId(item) === teamId(team))) continue;
    unique.push(team);
  }
  if (unique.length === 1) return unique[0];
  if (unique.length > 1 && new Set(unique.map((team) => team.displayName)).size === 1) return unique[0];
  // Two schools can share a city. Prefer the one whose short name is that key,
  // so Charlotte is the 49ers and Troy is the Trojans. A shared abbreviation stays unresolved.
  if (match !== 'football' || unique.length < 2) return null;
  const named = unique.filter((team) => {
    const short = matchKey(String(team.shortDisplayName ?? ''));
    const display = matchKey(String(team.displayName ?? ''));
    return short === key || display === key;
  });
  return named.length === 1 ? named[0] : null;
}

/**
 * ESPN display name for a posted team, or the posted name when nothing matches.
 * A short form such as "IND Colts" tries the nickname and the abbreviation after the full name misses.
 */
export function resolvePostedName(
  name: string,
  index: Map<string, EspnTeam[]>,
  match: 'football' | 'club',
  aliases?: Record<string, string>,
) {
  const attempt = (value: string) => {
    const hit = resolveTeamName(value, index, match, aliases);
    return hit === value ? null : hit;
  };
  const posted = name.trim();
  const direct = attempt(posted);
  if (direct) return direct;
  const key = match === 'football' ? matchKey(posted) : clubKey(posted);
  if ((index.get(key) ?? []).length) return resolveTeamName(posted, index, match);
  const abbr = /^([A-Z]{2,4})\s+(.+)$/.exec(posted);
  if (abbr) {
    const nick = attempt(abbr[2] ?? '');
    if (nick) return nick;
    const code = attempt(abbr[1] ?? '');
    if (code) return code;
  }
  return posted;
}

/** Resolver for one Odds API sport key. A miss keeps the posted name. An unknown sport returns the name unchanged. */
export async function teamResolver(sportKey: string): Promise<(name: string) => string> {
  const sport = SPORTS[sportKey];
  if (!sport) return (name: string) => name;
  const teams = await espnTeams(sport);
  const index = buildTeamIndex(teams, sport.match);
  const cache = new Map<string, string>();
  return (name: string) => {
    const hit = cache.get(name);
    if (hit != null) return hit;
    const value = resolvePostedName(name, index, sport.match, sport.aliases);
    cache.set(name, value);
    return value;
  };
}

/** ESPN display name for a FanDuel team, or the FanDuel name when nothing matches. */
export function resolveTeamName(
  name: string,
  index: Map<string, EspnTeam[]>,
  match: 'football' | 'club',
  aliases?: Record<string, string>,
) {
  const key = match === 'football' ? matchKey(name) : clubKey(name);
  const direct = pickIndexed(index.get(key) ?? [], key, match);
  if (direct) return String(direct.displayName);
  const alias = TEAM_ALIASES[key] ?? aliases?.[key] ?? aliasTarget(name);
  if (alias) {
    const aliasKey = match === 'football' ? matchKey(alias) : clubKey(alias);
    const via = pickIndexed(index.get(aliasKey) ?? [], aliasKey, match);
    if (via) return String(via.displayName);
  }
  if (match === 'club' && key.length >= 4) {
    const hits = new Map<string, EspnTeam>();
    for (const [candidateKey, list] of index) {
      if (candidateKey.length < 4) continue;
      if (!candidateKey.includes(key) && !key.includes(candidateKey)) continue;
      for (const team of list) hits.set(teamId(team), team);
    }
    if (hits.size === 1) {
      const only = [...hits.values()][0];
      if (only) return String(only.displayName);
    }
  }
  return name;
}

export type FdRunner = {
  selectionId?: string | number;
  runnerName?: string;
  runnerStatus?: string;
  result?: { type?: string };
  homeOrAway?: string;
  handicap?: number | null;
  winRunnerOdds?: { americanDisplayOdds?: { americanOdds?: unknown } };
};

export type FdDetail = {
  selectionId?: string | number;
  runnerStatus?: string;
  handicap?: number | null;
  winRunnerOdds?: { americanDisplayOdds?: { americanOdds?: unknown } };
};

/** One row of the getMarketPrices response. */
export type FdPrice = {
  marketId?: string | number;
  runnerDetails?: FdDetail[];
};

/** One event on a content-managed page. */
export type FdEvent = {
  eventId?: string | number;
  name?: string;
  competitionId?: string | number;
  openDate?: string;
};

/** One market on a page, in a facet search, or on a soccer lines attachment. */
export type FdMarket = {
  marketId?: string | number;
  marketType?: string;
  eventId?: string | number;
  marketStatus?: string | null;
  runners?: FdRunner[];
};

type FdSlateMarket = { key: string; last_update: string; outcomes: OddsOutcome[] };

type FdSlateBook = { key: string; last_update: string; markets: FdSlateMarket[] };

/** FanDuel's slate row. The Odds API shape plus the two sport fields parseOddsBody strips. */
export type FdSlateEvent = {
  id: string;
  sport_key: string;
  sport_title: string;
  home_team: string;
  away_team: string;
  commence_time: string;
  bookmakers: FdSlateBook[];
};

function recordsOf<T extends object>(value: unknown): Record<string, T> {
  const out: Record<string, T> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) out[id] = entry as T;
  }
  return out;
}

/** Events and markets off a page or facet body. A body that is not an object fails the book. */
export function attachmentsOf(body: unknown): {
  events: Record<string, FdEvent>;
  markets: Record<string, FdMarket>;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('FanDuel returned an unreadable attachment body.');
  }
  const att = (body as { attachments?: unknown }).attachments;
  if (att != null && (typeof att !== 'object' || Array.isArray(att))) {
    throw new Error('FanDuel returned an unreadable attachment body.');
  }
  const row = (att ?? {}) as { events?: unknown; markets?: unknown };
  return { events: recordsOf<FdEvent>(row.events), markets: recordsOf<FdMarket>(row.markets) };
}

export function marketOutcomes(
  market: { runners?: FdRunner[] },
  price: { runnerDetails?: FdDetail[] } | undefined,
  resolve?: (name: string) => string,
) {
  const runners = new Map<string, FdRunner>();
  for (const runner of market?.runners ?? []) runners.set(String(runner.selectionId), runner);
  const rows = [];
  for (const detail of price?.runnerDetails ?? []) {
    const runner = runners.get(String(detail.selectionId));
    if (!runner) continue;
    const status = detail.runnerStatus ?? runner.runnerStatus;
    if (status && status !== 'ACTIVE') continue;
    const odds = americanPrice(detail.winRunnerOdds?.americanDisplayOdds?.americanOdds);
    if (odds == null) continue;
    const runnerName = String(runner.runnerName ?? '');
    rows.push({
      name: resolve ? resolve(runnerName) : runnerName,
      price: odds,
      point: detail.handicap ?? null,
      kind: runner.result?.type ?? runner.homeOrAway,
    });
  }
  return rows;
}

/** An Odds API outcome. A null point is left off, the way parseOddsBody reads it back. */
export function outcomeRow(outcome: { name: string; price: number; point: number | null }): OddsOutcome {
  return outcome.point == null
    ? { name: outcome.name, price: outcome.price }
    : { name: outcome.name, price: outcome.price, point: outcome.point };
}

const MARKET_KEY: Record<string, string> = {
  MONEY_LINE: 'h2h',
  'WIN-DRAW-WIN': 'h2h',
  'MATCH_HANDICAP_(2-WAY)': 'spreads',
  'TOTAL_POINTS_(OVER/UNDER)': 'totals',
};

export function gameMarkets(list: FdMarket[]) {
  const found: Record<string, FdMarket> = {};
  for (const market of list) {
    const key = MARKET_KEY[market.marketType ?? ''];
    if (key && !found[key]) found[key] = market;
  }
  return found;
}

export async function fetchPrices(marketIds: string[]) {
  const prices = new Map<string, FdPrice>();
  let pending = [...new Set(marketIds)];
  let size = 40;
  while (pending.length) {
    const chunk = pending.slice(0, size);
    pending = pending.slice(size);
    const body = await getJson(PRICES, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ marketIds: chunk }),
    });
    if (!Array.isArray(body)) throw new Error('FanDuel returned an unreadable price body.');
    const got = new Set<string>();
    for (const item of body as FdPrice[]) {
      const id = String(item.marketId);
      prices.set(id, item);
      got.add(id);
    }
    const missed = chunk.filter((id) => !got.has(id));
    if (!missed.length) continue;
    if (size === 1) continue;
    pending = [...missed, ...pending];
    size = Math.max(1, Math.floor(size / 2));
  }
  return prices;
}

export async function facetSearch(filter: Record<string, unknown>, facets: unknown[]): Promise<unknown> {
  return getJson(FACET, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-application': SPORTSBOOK_APP },
    body: JSON.stringify({
      filter: {
        productTypes: ['SPORTSBOOK'],
        contentGroup: { language: 'en', regionCode: 'NAMERICA' },
        ...filter,
      },
      facets,
      currencyCode: 'USD',
    }),
  });
}

const SOCCER_TOTAL_CODES = ['05', '15', '25', '35', '45', '55', '65', '75', '85', '95'].map(
  (line) => `OVER_UNDER_${line}`,
);
const SOCCER_SPREAD_CODES = ['HOME', 'AWAY'].flatMap((side) =>
  ['0.5', '1.5', '2.5', '3.5', '4.5', '5.5'].map((line) => `${side}_TEAM_-${line}_GOALS`),
);

function parseSoccerRunner(name: string): { label: string; point: number } | null {
  const total = /^(Over|Under)\s+(\d+(?:\.\d+)?)\b/i.exec(name.trim());
  if (total) {
    const [, side = '', point = ''] = total;
    return {
      label: side.toLowerCase() === 'over' ? 'Over' : 'Under',
      point: Number(point),
    };
  }
  const spread = /^(.*?)\s+([+-]\d+(?:\.\d+)?)\s+Goals$/i.exec(name.trim());
  if (!spread) return null;
  const [, label = '', spreadPoint = ''] = spread;
  return { label: label.trim(), point: Number(spreadPoint) };
}

export function soccerQuotes(market: FdMarket, price: FdPrice | undefined) {
  const byId = new Map<string, FdDetail>();
  for (const detail of price?.runnerDetails ?? []) byId.set(String(detail.selectionId), detail);
  const rows: { label: string; price: number; point: number }[] = [];
  for (const runner of market.runners ?? []) {
    const detail = byId.get(String(runner.selectionId));
    const odds = americanPrice(detail?.winRunnerOdds?.americanDisplayOdds?.americanOdds);
    const status = detail?.runnerStatus ?? runner.runnerStatus;
    if (status && status !== 'ACTIVE') continue;
    if (odds == null) continue;
    const parsed = parseSoccerRunner(String(runner.runnerName ?? ''));
    if (!parsed || !Number.isFinite(parsed.point)) continue;
    rows.push({ label: parsed.label, price: odds, point: parsed.point });
  }
  return rows;
}

export type LineQuote = { label: string; price: number; point: number };

/** The pair closest to a fair 50/50. A tie keeps the pair with less vig, then the earlier group. */
export function pickBalanced(groups: LineQuote[][]): LineQuote[] {
  let best: LineQuote[] | null = null;
  let bestFair = Infinity;
  let bestVig = Infinity;
  for (const quotes of groups) {
    const left = quotes[0];
    const right = quotes[1];
    if (!left || !right) continue;
    const first = implied(left.price) ?? 0;
    const second = implied(right.price) ?? 0;
    const vig = first + second;
    const fair = vig > 0 ? Math.abs(first / vig - 0.5) : 1;
    if (fair > bestFair || (fair === bestFair && vig >= bestVig)) continue;
    best = quotes;
    bestFair = fair;
    bestVig = vig;
  }
  return best ?? [];
}

export async function loadSoccerLines(eventIds: string[]) {
  const map = new Map<string, { spreads: FdMarket[]; totals: FdMarket[] }>();
  if (!eventIds.length) return map;
  let body: unknown;
  try {
    body = await facetSearch(
      {
        eventIds: eventIds.map(Number),
        marketTypeCodes: [...SOCCER_TOTAL_CODES, ...SOCCER_SPREAD_CODES],
        attachments: ['MARKET'],
      },
      [{ type: 'MARKET' }],
    );
  } catch {
    return map;
  }
  const { markets } = attachmentsOf(body);
  for (const market of Object.values(markets)) {
    const id = String(market.eventId);
    const bucket = map.get(id) ?? { spreads: [], totals: [] };
    if (/^OVER_UNDER_\d+$/.test(market.marketType ?? '')) bucket.totals.push(market);
    else if (/^(HOME|AWAY)_TEAM_-[\d.]+_GOALS$/.test(market.marketType ?? '')) bucket.spreads.push(market);
    map.set(id, bucket);
  }
  return map;
}

/** Hardest Formula 1 bet first. A driver keeps the first one whose price clears the favorite floor. */

export function sidesFromName(name: string) {
  const at = name.split(' @ ');
  if (at.length === 2) {
    const [away = '', home = ''] = at.map((part) => part.trim());
    return { away, home };
  }
  const vs = name.split(' v ');
  if (vs.length === 2) {
    const [home = '', away = ''] = vs.map((part) => part.trim());
    return { home, away };
  }
  return { away: 'Away', home: 'Home' };
}

/** Home and away from the moneyline. A missing side is taken from the event name and resolved. */
export function eventSides(
  eventName: string,
  outcomes: { name: string; kind?: string }[],
  resolve: (name: string) => string,
) {
  const fallback = sidesFromName(eventName);
  const named = (side: string, kind: string) => {
    const posted = outcomes.find((outcome) => outcome.kind === kind)?.name;
    if (posted) return posted;
    if (side === 'Home' || side === 'Away') return side;
    return resolve(side);
  };
  return { home: named(fallback.home, 'HOME'), away: named(fallback.away, 'AWAY') };
}

export function emptyEvent(eventId: string, event: FdEvent | null) {
  const name = String(event?.name ?? '');
  if (!name.includes(' @ ') && !name.includes(' v '))
    return placeholderEvent(String(eventId), 'fanduel', event?.openDate);
  return eventShell(eventId, event, []);
}

export function eventShell(eventId: string, event: FdEvent | null, markets: FdPropsMarket[]) {
  const sides = sidesFromName(String(event?.name ?? ''));
  const open = event?.openDate ? oddsStamp(event.openDate) : oddsStamp(new Date().toISOString());
  return {
    id: String(eventId),
    commence_time: open,
    home_team: sides.home || 'Home',
    away_team: sides.away || 'Away',
    bookmakers: [{ key: 'fanduel', last_update: new Date().toISOString(), markets }],
  };
}

export type FdPropsMarket = { key: string; last_update: string; outcomes: PropOutcome[] };
