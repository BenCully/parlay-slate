import type { SlateDto } from '../../../../shared/contracts.js';

export type SportList = SlateDto['sports'];

/** Desk order. A save can omit a sport. The tab stays, and that board stays empty. */
export const SPORT_ORDER = ['Football', 'Soccer', 'Hockey', 'Basketball', 'Baseball', 'Formula 1'] as const;

export function sportChoices(sports: SportList) {
  const extra = sports
    .map((item) => item.label)
    .filter((label) => !(SPORT_ORDER as readonly string[]).includes(label));
  return [...SPORT_ORDER, ...extra];
}

function knownSport(label: string) {
  return (SPORT_ORDER as readonly string[]).includes(label);
}

export function selectionFromParams(params: URLSearchParams, sports: SportList) {
  const requested = params.get('sport');
  const found = sports.find((item) => item.label === requested);
  const missing = Boolean(requested && !found && knownSport(requested));
  const sport = found ?? (missing ? undefined : sports[0]);
  const league = sport?.leagues.find((item) => item.label === params.get('league')) ?? sport?.leagues[0];
  const viewParam = params.get('view');
  const view = viewParam === 'props' || viewParam === 'tickets' ? viewParam : 'games';
  const label = sport?.label ?? (missing ? requested ?? '' : sports[0]?.label ?? '');
  return { sport, league, view, label };
}

/** Changing sport drops a league that does not belong to it. */
export function paramsForSport(params: URLSearchParams, sports: SportList, sportLabel: string) {
  const next = new URLSearchParams(params);
  next.set('sport', sportLabel);
  const names = sports.find((item) => item.label === sportLabel)?.leagues.map((item) => item.label) ?? [];
  const league = next.get('league');
  if (league && !names.includes(league)) next.delete('league');
  return next;
}

export function cleanedParams(params: URLSearchParams, sports: SportList) {
  const next = new URLSearchParams(params);
  let changed = false;
  const sportParam = next.get('sport');
  if (sportParam && !sports.some((item) => item.label === sportParam) && !knownSport(sportParam)) {
    next.delete('sport');
    changed = true;
  }
  const sport = sports.find((item) => item.label === next.get('sport')) ?? sports[0];
  const league = next.get('league');
  const names = sport?.leagues.map((item) => item.label) ?? [];
  if (league && !names.includes(league)) {
    next.delete('league');
    changed = true;
  }
  const view = next.get('view');
  if (view && view !== 'games' && view !== 'props' && view !== 'tickets') {
    next.delete('view');
    changed = true;
  }
  return { next, changed };
}

export function setParam(params: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}
