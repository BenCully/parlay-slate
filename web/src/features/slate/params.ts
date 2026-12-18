import type { SlateDto } from '../../../../shared/contracts.js';
import { GROUP_SORTS, MARKET_FACETS } from './grouping';
import type { StoredView } from './last-view';

export type SportList = SlateDto['sports'];

/** Desk order. A save can omit a sport. The tab stays, and that board stays empty. */
const SPORT_ORDER = ['Football', 'Soccer', 'Hockey', 'Basketball', 'Baseball', 'Formula 1'] as const;

export function sportChoices(sports: SportList) {
  const extra = sports.map((item) => item.label).filter((label) => !(SPORT_ORDER as readonly string[]).includes(label));
  return [...SPORT_ORDER, ...extra];
}

function knownSport(label: string) {
  return (SPORT_ORDER as readonly string[]).includes(label);
}

export type SmartSelection = { label: string; league: string; view: 'games' };

/**
 * The board a fresh landing opens on: the first league, in DTO sport/league
 * order, with a structured Take row or any ticket; else the first with a
 * structured Lean row; else the first board. Games rows only. Legacy rows
 * carry stored text, not an action, so they never count here.
 */
export function smartSelection(slate: Pick<SlateDto, 'sports'>): SmartSelection {
  const pick = (sportLabel: string, leagueLabel: string): SmartSelection => ({
    label: sportLabel,
    league: leagueLabel,
    view: 'games',
  });
  for (const sport of slate.sports) {
    for (const league of sport.leagues) {
      const hasTake = league.games.rows.some((row) => !row.legacy && row.action === 'take');
      if (hasTake || league.games.tickets.length > 0) return pick(sport.label, league.label);
    }
  }
  for (const sport of slate.sports) {
    for (const league of sport.leagues) {
      if (league.games.rows.some((row) => !row.legacy && row.action === 'lean')) return pick(sport.label, league.label);
    }
  }
  const firstSport = slate.sports[0];
  return pick(firstSport?.label ?? '', firstSport?.leagues[0]?.label ?? '');
}

export type TakeTicketCounts = { takes: number; tickets: number };

/** Structured Take rows and tickets on one league board. Legacy rows never count. */
export function leagueTakeTicketCounts(league: SportList[number]['leagues'][number] | undefined): TakeTicketCounts {
  if (!league) return { takes: 0, tickets: 0 };
  return {
    takes: league.games.rows.filter((row) => !row.legacy && row.action === 'take').length,
    tickets: league.games.tickets.length,
  };
}

/** Structured Take rows and tickets across every league of one sport. */
export function sportTakeTicketCounts(sport: SportList[number] | undefined): TakeTicketCounts {
  if (!sport) return { takes: 0, tickets: 0 };
  return sport.leagues.reduce<TakeTicketCounts>(
    (total, league) => {
      const counts = leagueTakeTicketCounts(league);
      total.takes += counts.takes;
      total.tickets += counts.tickets;
      return total;
    },
    { takes: 0, tickets: 0 },
  );
}

/** Tab suffix such as ` · 1 take · 2 tickets`; empty when the board has neither. */
export function takeTicketSuffix({ takes, tickets }: TakeTicketCounts): string {
  const parts: string[] = [];
  if (takes > 0) parts.push(`${takes} ${takes === 1 ? 'take' : 'takes'}`);
  if (tickets > 0) parts.push(`${tickets} ${tickets === 1 ? 'ticket' : 'tickets'}`);
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

/**
 * Per-field landing resolution for a run page. Each URL param wins only its
 * own field; the stored view for this run (already runId-checked by the
 * caller) fills the rest, then the frozen smart pick, then the first board.
 * A league/view click from a bare landing therefore keeps the sport the
 * user is looking at instead of jumping to the first sport.
 */
export function resolveSelection(
  params: URLSearchParams,
  sports: SportList,
  stored: StoredView | null,
  smart: SmartSelection,
) {
  const sportParam = params.get('sport');
  const found = sports.find((item) => item.label === sportParam);
  const missing = Boolean(sportParam && !found && knownSport(sportParam));
  const storedSport = stored ? sports.find((item) => item.label === stored.sport) : undefined;
  const smartSport = sports.find((item) => item.label === smart.label);
  const sport = found ?? (missing ? undefined : (storedSport ?? smartSport ?? sports[0]));
  const label = sport?.label ?? (missing ? (sportParam ?? '') : (smartSport?.label ?? sports[0]?.label ?? ''));
  const leagueParam = params.get('league');
  let league = sport?.leagues.find((item) => item.label === leagueParam);
  if (!league && sport && storedSport === sport && stored) {
    league = sport.leagues.find((item) => item.label === stored.league);
  }
  if (!league && sport && smartSport === sport) {
    league = sport.leagues.find((item) => item.label === smart.league);
  }
  league ??= sport?.leagues[0];
  const viewParam = params.get('view');
  // The stored view fills the view field only for the sport it was stored
  // on, like the stored league above. A ?sport= link to a different sport
  // opens on Games instead of inheriting whatever view this browser last
  // left that other sport on; a same-sport link keeps the stored view.
  const view =
    viewParam === 'props' || viewParam === 'tickets' || viewParam === 'games'
      ? viewParam
      : stored && storedSport === sport
        ? stored.view
        : 'games';
  return { label, league: league?.label ?? '', view };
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
  const sort = next.get('sort');
  if (sort && !(GROUP_SORTS as readonly string[]).includes(sort)) {
    next.delete('sort');
    changed = true;
  }
  const market = next.get('market');
  if (market && !(MARKET_FACETS as readonly string[]).includes(market)) {
    next.delete('market');
    changed = true;
  }
  // The prop market is board-shaped, so only its format is checked here;
  // SlateView decides whether the value names a market on this board.
  const propMarket = next.get('propMarket');
  if (propMarket && (propMarket.length > 40 || propMarket.trim() === '')) {
    next.delete('propMarket');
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
