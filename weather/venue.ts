// Match a game to the ESPN event venue. Neutral sites use the event venue,
// never the home team's stadium. A miss is unavailable, never a guess.
import { assertNetworkAllowed, OfflineError } from '../core/network.js';
import { matchKey, nameKey } from '../shared/names.js';
import { weatherGet } from './http.js';
import type { VenueEntry, WeatherGameRef } from './types.js';
import { venueById } from './venues.js';

const KICKOFF_TOLERANCE_MS = 3 * 60 * 60 * 1000;

export type VenueAddress = {
  city: string;
  state: string;
  country: string;
};

export type ResolvedPlace = {
  eventId: string;
  venueId: string | null;
  venueName: string | null;
  address: VenueAddress | null;
  indoor: boolean;
  neutralSite: boolean;
  entry: VenueEntry | null;
  coordsSource: 'table' | 'city' | null;
  lat: number | null;
  lon: number | null;
  tz: string | null;
  country: string | null;
  reason: 'venue-not-found' | 'no-coordinates' | 'fetch-failed' | 'offline' | null;
};

type EspnTeam = { displayName?: unknown; shortDisplayName?: unknown; name?: unknown; location?: unknown };
type EspnEvent = {
  id?: unknown;
  date?: unknown;
  competitions?: Array<{
    neutralSite?: unknown;
    venue?: {
      id?: unknown;
      fullName?: unknown;
      indoor?: unknown;
      address?: { city?: unknown; state?: unknown; country?: unknown };
    };
    competitors?: Array<{ homeAway?: unknown; team?: EspnTeam }>;
  }>;
};

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function sameName(left: string, right: string) {
  if (!left || !right) return false;
  return matchKey(left) === matchKey(right) || nameKey(left) === nameKey(right);
}

function teamNames(team: EspnTeam | undefined) {
  const display = text(team?.displayName);
  const short = text(team?.shortDisplayName);
  const location = text(team?.location);
  const name = text(team?.name);
  const joined = [location, name].filter(Boolean).join(' ');
  return [display, short, joined].filter(Boolean);
}

function eventTeams(event: EspnEvent) {
  const competition = event.competitions?.[0];
  const competitors = competition?.competitors ?? [];
  const home = competitors.find((row) => row.homeAway === 'home') ?? competitors[0];
  const away = competitors.find((row) => row.homeAway === 'away') ?? competitors[1];
  return { home: teamNames(home?.team), away: teamNames(away?.team), competition };
}

function namesHit(wanted: string, candidates: string[]) {
  return candidates.some((candidate) => sameName(wanted, candidate));
}

function scoreboardUrl(base: string, day?: string) {
  const url = new URL(base);
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) url.searchParams.set('dates', day.replaceAll('-', ''));
  return url.toString();
}

export async function loadScoreboard(base: string, day?: string): Promise<unknown> {
  assertNetworkAllowed('espn');
  const response = await fetch(scoreboardUrl(base, day), {
    signal: AbortSignal.timeout(8_000),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`ESPN scoreboard returned ${response.status}.`);
  return (await response.json()) as unknown;
}

function eventsOf(body: unknown): EspnEvent[] {
  if (!body || typeof body !== 'object') return [];
  const events = (body as { events?: unknown }).events;
  return Array.isArray(events) ? (events as EspnEvent[]) : [];
}

function addressOf(venue: NonNullable<EspnEvent['competitions']>[0]['venue']): VenueAddress | null {
  if (!venue?.address) return null;
  return {
    city: text(venue.address.city),
    state: text(venue.address.state),
    country: text(venue.address.country),
  };
}

type PickedEvent = { event: EspnEvent; swapped: boolean };

/** Closest scoreboard event whose teams match, within three hours of kickoff. */
function bestScoreboardEvent(events: EspnEvent[], game: WeatherGameRef): PickedEvent | undefined {
  const kickoff = Date.parse(game.commence);
  let best: { event: EspnEvent; delta: number; swapped: boolean } | undefined;
  for (const event of events) {
    const when = Date.parse(text(event.date));
    if (!Number.isFinite(kickoff) || !Number.isFinite(when)) continue;
    const delta = Math.abs(when - kickoff);
    if (delta > KICKOFF_TOLERANCE_MS) continue;
    const teams = eventTeams(event);
    const homeHit = namesHit(game.home, teams.home);
    const awayHit = namesHit(game.away, teams.away);
    const swappedNames = namesHit(game.home, teams.away) && namesHit(game.away, teams.home);
    if (!((homeHit && awayHit) || swappedNames)) continue;
    if (!best || delta < best.delta) best = { event, delta, swapped: !(homeHit && awayHit) };
  }
  return best ? { event: best.event, swapped: best.swapped } : undefined;
}

export type EspnEventMatch = {
  /** Odds event id from the game ref, not the ESPN id. */
  eventId: string;
  espnEventId: string;
  home: string;
  away: string;
  /** True when the ESPN home team is this game's away team. */
  swapped: boolean;
};

/** Pair each game with an ESPN event id. A miss is left out. The venue matcher uses the same pairing. */
export function matchEspnEvents(body: unknown, games: WeatherGameRef[]): EspnEventMatch[] {
  const events = eventsOf(body);
  const matches: EspnEventMatch[] = [];
  for (const game of games) {
    if (!game.eventId) continue;
    const picked = bestScoreboardEvent(events, game);
    const espnEventId = text(picked?.event.id);
    if (!picked || !espnEventId) continue;
    matches.push({
      eventId: game.eventId,
      espnEventId,
      home: game.home,
      away: game.away,
      swapped: picked.swapped,
    });
  }
  return matches;
}

/** Pair each game with the scoreboard venue. `reason` is set when the venue could not be read. */
export function matchVenues(body: unknown, games: WeatherGameRef[]): ResolvedPlace[] {
  const events = eventsOf(body);
  return games.map((game) => {
    const picked = bestScoreboardEvent(events, game);
    if (!picked) {
      return empty(game.eventId, 'venue-not-found');
    }
    const competition = picked.event.competitions?.[0];
    const venue = competition?.venue;
    const venueId = text(venue?.id) || null;
    const entry = venueById(venueId);
    const address = addressOf(venue);
    return {
      eventId: game.eventId,
      venueId,
      venueName: text(venue?.fullName) || entry?.name || null,
      address,
      indoor: venue?.indoor === true,
      neutralSite: competition?.neutralSite === true,
      entry: entry ?? null,
      coordsSource: entry ? 'table' : null,
      lat: entry?.lat ?? null,
      lon: entry?.lon ?? null,
      tz: entry?.tz ?? null,
      country: entry?.country ?? null,
      reason: venueId || venue?.fullName ? null : 'venue-not-found',
    };
  });
}

function empty(eventId: string, reason: ResolvedPlace['reason']): ResolvedPlace {
  return {
    eventId,
    venueId: null,
    venueName: null,
    address: null,
    indoor: false,
    neutralSite: false,
    entry: null,
    coordsSource: null,
    lat: null,
    lon: null,
    tz: null,
    country: null,
    reason,
  };
}

export function placesFromFailure(games: WeatherGameRef[], error: unknown): ResolvedPlace[] {
  const reason = error instanceof OfflineError ? 'offline' : 'fetch-failed';
  return games.map((game) => empty(game.eventId, reason));
}

const COUNTRY_CODE: Record<string, string> = {
  usa: 'US',
  us: 'US',
  'united states': 'US',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'united kingdom': 'GB',
  spain: 'ES',
  germany: 'DE',
  italy: 'IT',
  france: 'FR',
  austria: 'AT',
  slovakia: 'SK',
  canada: 'CA',
  mexico: 'MX',
  netherlands: 'NL',
  portugal: 'PT',
  belgium: 'BE',
  monaco: 'MC',
};

function countryCode(country: string) {
  return COUNTRY_CODE[country.trim().toLowerCase()] ?? '';
}

const US_STATE = new Set(
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' ',
  ),
);

/** Time zones that belong to the United States. Canadian and Mexican zones stay off this list. */
function usTimezone(tz: string) {
  if (tz === 'Pacific/Honolulu') return true;
  if (!tz.startsWith('America/')) return false;
  const zone = tz.slice('America/'.length);
  if (zone.startsWith('Indiana/') || zone.startsWith('Kentucky/') || zone.startsWith('North_Dakota/')) return true;
  return (
    zone === 'New_York' ||
    zone === 'Chicago' ||
    zone === 'Denver' ||
    zone === 'Los_Angeles' ||
    zone === 'Phoenix' ||
    zone === 'Anchorage' ||
    zone === 'Adak' ||
    zone === 'Boise' ||
    zone === 'Detroit' ||
    zone === 'Juneau' ||
    zone === 'Menominee' ||
    zone === 'Metlakatla' ||
    zone === 'Nome' ||
    zone === 'Sitka' ||
    zone === 'Yakutat'
  );
}

function wantedCountry(address: VenueAddress) {
  return countryCode(address.country) || (US_STATE.has(address.state.trim().toUpperCase()) ? 'US' : '');
}

type GeoHit = {
  name?: unknown;
  country_code?: unknown;
  admin1?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  timezone?: unknown;
};

/** City geocode for an unknown venue id. Accurate to a few kilometers, which is enough for a forecast. */
export async function geocodeCity(address: VenueAddress): Promise<{
  lat: number;
  lon: number;
  tz: string | null;
  country: string;
} | null> {
  if (!address.city) return null;
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(address.city)}&count=8&language=en&format=json`;
  const body = (await weatherGet(url)) as { results?: GeoHit[] };
  const results = Array.isArray(body?.results) ? body.results : [];
  const wanted = wantedCountry(address);
  const ranked = results.filter((hit) => {
    if (!wanted) return true;
    const code = text(hit.country_code).toUpperCase();
    // A hit that omits country_code still counts when the address already names the country.
    return code === '' || code === wanted;
  });
  const state = address.state.toLowerCase();
  const city = matchKey(address.city);
  const pick =
    ranked.find(
      (hit) => matchKey(text(hit.name)) === city && (!state || text(hit.admin1).toLowerCase().includes(state)),
    ) ??
    ranked.find((hit) => matchKey(text(hit.name)) === city) ??
    ranked[0];
  if (!pick || typeof pick.latitude !== 'number' || typeof pick.longitude !== 'number') return null;
  const tz = typeof pick.timezone === 'string' ? pick.timezone : '';
  const country = text(pick.country_code).toUpperCase() || wanted || (usTimezone(tz) ? 'US' : '');
  return {
    lat: pick.latitude,
    lon: pick.longitude,
    tz: tz || null,
    country,
  };
}
