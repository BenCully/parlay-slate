import { aliasTarget, clubKey, matchKey, nameKey } from '../shared/names.js';
import { easternDay } from '../slate/window.js';
import type { EventResult } from './outcomes/provider.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const SIX_HOURS = 6 * 60 * 60 * 1000;

export type MatchCandidate = {
  team: string;
  opponent: string;
  teamEspnId?: string | null;
  opponentEspnId?: string | null;
  kickoff: string;
  sport?: string | null;
  marketKey?: string | null;
};

export type MatchHit = { method: 'espn-id' | 'name-alias'; event: EventResult } | { method: null; event: null };

export function sameTeam(left: string, right: string) {
  const keys = (name: string) => {
    const folded = matchKey(name);
    const club = clubKey(name);
    const alias = aliasTarget(name);
    const set = new Set([folded, club, nameKey(name), folded.replaceAll(' ', '')]);
    if (alias) {
      set.add(alias);
      set.add(alias.replaceAll(' ', ''));
    }
    return set;
  };
  const a = keys(left);
  for (const key of keys(right)) {
    if (key && a.has(key)) return true;
  }
  return false;
}

export function matchLeg(leg: MatchCandidate, events: EventResult[]): MatchHit {
  if (leg.sport === 'Formula 1' || leg.marketKey === 'win' || leg.marketKey === 'top2' || leg.marketKey === 'podium') {
    const races = events.filter((event) => withinDays(leg.kickoff, event.startAt, 1));
    const [race] = races;
    if (races.length !== 1 || !race) return { method: null, event: null };
    return { method: 'name-alias', event: race };
  }
  if (leg.teamEspnId && leg.opponentEspnId) {
    const hits = events.filter((event) => withinDays(leg.kickoff, event.startAt, 1) && sameIds(leg, event));
    const [hit] = hits;
    if (hits.length === 1 && hit) return { method: 'espn-id', event: hit };
    if (hits.length > 1) return { method: null, event: null };
  }
  const named = events.filter(
    (event) =>
      withinDays(leg.kickoff, event.startAt, 1) &&
      Math.abs(Date.parse(event.startAt) - Date.parse(leg.kickoff)) <= SIX_HOURS &&
      samePair(leg, event),
  );
  const [namedHit] = named;
  if (named.length === 1 && namedHit) return { method: 'name-alias', event: namedHit };
  return { method: null, event: null };
}

function sameIds(leg: MatchCandidate, event: EventResult) {
  const wanted = new Set([leg.teamEspnId, leg.opponentEspnId]);
  const posted = new Set([event.home.espnId, event.away.espnId]);
  return wanted.size === 2 && [...wanted].every((id) => id && posted.has(id));
}

function samePair(leg: MatchCandidate, event: EventResult) {
  const home = event.home.name;
  const away = event.away.name;
  if (!home || !away) return false;
  return (
    (sameTeam(leg.team, home) && sameTeam(leg.opponent, away)) ||
    (sameTeam(leg.team, away) && sameTeam(leg.opponent, home))
  );
}

function withinDays(left: string, right: string, days: number) {
  const a = easternDay(left);
  const b = easternDay(right);
  if (!a || !b) return false;
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) <= days * DAY_MS;
}

export function teamIsHome(team: string, teamEspnId: string | null, event: EventResult) {
  if (teamEspnId && event.home.espnId === teamEspnId) return true;
  if (teamEspnId && event.away.espnId === teamEspnId) return false;
  if (sameTeam(team, event.home.name)) return true;
  if (sameTeam(team, event.away.name)) return false;
  return null;
}
