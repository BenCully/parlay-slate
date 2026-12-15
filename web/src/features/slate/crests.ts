import { aliasTarget, canonName, clubKey, matchKey } from '../../../../shared/names.js';
import catalogJson from './crest-catalog.json';

export type TeamMark = { espnId: string; abbr: string; logo: string | null };

type Entry = [string, string];
type Catalog = Record<string, Record<string, Entry>>;

const CATALOG = catalogJson as unknown as Catalog;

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

export function safeLogo(href: string | null | undefined) {
  if (!href || !href.startsWith('https://a.espncdn.com/i/teamlogos/')) return null;
  if (href.includes('500-dark') || href.includes('/scoreboard/')) return null;
  return href;
}

export function initialsOf(name: string) {
  const words = name.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
}

export type Crest = { name: string; src: string | null; initials: string };

export function resolveCrest(name: string, league: string | null, mark?: TeamMark | null, options?: { formula?: boolean }): Crest {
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
  const parts = label.split(/\s*(?:@|vs|·)\s*/).map((part) => part.trim()).filter(Boolean);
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
  const table = CATALOG[league];
  if (!table || !name.trim()) return null;
  for (const key of keysFor(name, CLUB.has(league))) {
    const hit = table[key];
    const src = hit ? safeLogo(constructedLogo(league, { espnId: hit[0], abbr: hit[1], logo: null })) : null;
    if (src) return src;
  }
  return null;
}

function lookupAny(name: string) {
  const hits = new Set<string>();
  for (const league of Object.keys(CATALOG)) {
    const src = lookup(name, league);
    if (src) hits.add(src);
  }
  return hits.size === 1 ? [...hits][0]! : null;
}
