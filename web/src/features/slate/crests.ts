import { useSyncExternalStore } from 'react';
import { aliasTarget, canonName, clubKey, matchKey } from '../../../../shared/names.js';

export type TeamMark = { espnId: string; abbr: string; logo: string | null };

type Entry = [string, string];
type LeagueTable = Record<string, Entry>;
type LeagueModule = { default: LeagueTable };

const LEAGUE_SLUGS: Record<string, string> = {
  NFL: 'nfl',
  NCAA: 'ncaa',
  'Premier League': 'premier-league',
  'Champions League': 'champions-league',
  'La Liga': 'la-liga',
  'Serie A': 'serie-a',
  Bundesliga: 'bundesliga',
  'Ligue 1': 'ligue-1',
  MLS: 'mls',
  NHL: 'nhl',
  NBA: 'nba',
  MLB: 'mlb',
};

const GLOB_LOADERS = import.meta.glob<LeagueModule>('./crest-leagues/*.json');

const LEAGUE_LOADERS: Record<string, () => Promise<LeagueModule>> = {};
for (const [league, slug] of Object.entries(LEAGUE_SLUGS)) {
  const loader = GLOB_LOADERS[`./crest-leagues/${slug}.json`];
  if (loader) LEAGUE_LOADERS[league] = loader;
}

const tables = new Map<string, LeagueTable>();
const inflight = new Map<string, Promise<void>>();
let version = 0;
// League-less lookup is only meaningful once every league has loaded;
// answering from a partially loaded set can pick the wrong league's crest.
let allLoaded = false;
const listeners = new Set<() => void>();

function subscribe(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

function getVersion() {
  return version;
}

export function useCrestVersion(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}

export function loadLeague(league: string): Promise<void> {
  const loader = LEAGUE_LOADERS[league];
  if (!loader) return Promise.resolve();
  if (tables.has(league)) return Promise.resolve();
  const pending = inflight.get(league);
  if (pending) return pending;
  const promise = (async () => {
    try {
      const mod = await loader();
      tables.set(league, mod.default);
      version += 1;
      for (const listener of [...listeners]) listener();
    } catch {
      // Leave the league unloaded so the initials fallback shows; clearing
      // the in-flight entry in `finally` lets a later effect retry.
    } finally {
      inflight.delete(league);
    }
  })();
  inflight.set(league, promise);
  return promise;
}

export function loadAllLeagues(): Promise<void> {
  return Promise.all(Object.keys(LEAGUE_LOADERS).map((league) => loadLeague(league))).then(() => {
    if (Object.keys(LEAGUE_LOADERS).every((league) => tables.has(league))) allLoaded = true;
  });
}

const CLUB = new Set(['Premier League', 'Champions League', 'La Liga', 'Serie A', 'Bundesliga', 'Ligue 1', 'MLS']);

/** Paths confirmed on one ESPN team in each league. NCAA and soccer use the team id. The US leagues use the abbreviation. */
function constructedLogo(league: string, mark: TeamMark) {
  if (league === 'NCAA' || league === 'NCAA Men' || league === 'NCAA Women') return idLogo('ncaa', mark.espnId);
  if (CLUB.has(league)) return idLogo('soccer', mark.espnId);
  if (league === 'NFL') return abbrLogo('nfl', mark.abbr);
  if (league === 'NHL') return abbrLogo('nhl', mark.abbr);
  if (league === 'NBA') return abbrLogo('nba', mark.abbr);
  if (league === 'MLB') return abbrLogo('mlb', mark.abbr);
  return null;
}

function abbrLogo(sport: string, abbr: string) {
  const code = abbr.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!code) return null;
  return `https://a.espncdn.com/i/teamlogos/${sport}/500/${code}.png`;
}

function idLogo(sport: string, id: string) {
  if (!/^\d+$/.test(id)) return null;
  return `https://a.espncdn.com/i/teamlogos/${sport}/500/${id}.png`;
}

function safeLogo(href: string | null | undefined) {
  if (!href?.startsWith('https://a.espncdn.com/i/teamlogos/')) return null;
  if (href.includes('500-dark') || href.includes('/scoreboard/')) return null;
  return href;
}

export function initialsOf(name: string) {
  const words = name
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '?';
  const [firstWord = '', secondWord = ''] = words;
  if (words.length === 1) return firstWord.slice(0, 2).toUpperCase();
  return `${firstWord[0] ?? ''}${secondWord[0] ?? ''}`.toUpperCase();
}

export type Crest = { name: string; src: string | null; initials: string };

export function resolveCrest(
  name: string,
  league: string | null,
  mark?: TeamMark | null,
  options?: { formula?: boolean },
): Crest {
  const initials = initialsOf(name);
  const stored = safeLogo(mark?.logo);
  if (stored) return { name, src: stored, initials };
  if (options?.formula) return { name, src: null, initials };
  if (mark && league) {
    const built = constructedLogo(league, mark);
    if (built) return { name, src: built, initials };
  }
  const src = league ? lookup(name, league) : lookupAny(name);
  return { name, src, initials };
}

export function crestsInLabel(label: string): Crest[] {
  const parts = label
    .split(/\s*(?:@|vs|·)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const found: Crest[] = [];
  for (const part of parts) {
    const crest = resolveCrest(part, null, null);
    if (!crest.src) continue;
    found.push(crest);
    if (found.length === 2) break;
  }
  if (found.length) return found;
  const lead = parts[0] ?? label;
  return [resolveCrest(lead, null, null, { formula: true })];
}

function keysFor(name: string, club: boolean) {
  const keys = [matchKey(name)];
  if (club) keys.push(canonName(name), clubKey(name));
  const alias = aliasTarget(name);
  if (alias) keys.push(alias);
  const canonAlias = club ? aliasTarget(canonName(name)) : undefined;
  if (canonAlias) keys.push(canonAlias);
  return [...new Set(keys.filter(Boolean))];
}

function lookup(name: string, league: string) {
  const table = tables.get(league);
  if (!table || !name.trim()) return null;
  for (const key of keysFor(name, CLUB.has(league))) {
    const hit = table[key];
    const src = hit ? safeLogo(constructedLogo(league, { espnId: hit[0], abbr: hit[1], logo: null })) : null;
    if (src) return src;
  }
  return null;
}

// League-less lookup considers only loaded leagues, so a hit requires exactly
// one loaded league to resolve the name. It answers only after loadAllLeagues
// has loaded every league (Compare does this), which preserves the previous
// all-leagues behavior there; before that it returns no crest.
function lookupAny(name: string) {
  if (!allLoaded) return null;
  const hits = new Set<string>();
  for (const league of tables.keys()) {
    const src = lookup(name, league);
    if (src) hits.add(src);
  }
  return hits.size === 1 ? ([...hits][0] ?? null) : null;
}
