import { SPORTS } from '../sports/index.js';
import type { BoardSource } from '../sports/types.js';

export type LeagueHit = {
  sport: string;
  league: string;
  short: string;
  oddsKey: string;
  source: BoardSource;
};

export function leagueCatalog(): LeagueHit[] {
  const rows: LeagueHit[] = [];
  for (const sport of SPORTS) {
    const leagues =
      sport.kind === 'leagues' ? sport.leagues : [{ label: sport.label, short: sport.label, source: sport.source }];
    for (const league of leagues) {
      rows.push({
        sport: sport.label,
        league: league.label,
        short: league.short ?? league.label,
        oddsKey: league.source.oddsKey,
        source: league.source,
      });
    }
  }
  return rows;
}

const ALIASES: Record<string, { sport: string; league: string }> = {
  nfl: { sport: 'Football', league: 'NFL' },
  'american football': { sport: 'Football', league: 'NFL' },
  ncaaf: { sport: 'Football', league: 'NCAA' },
  'college football': { sport: 'Football', league: 'NCAA' },
  nba: { sport: 'Basketball', league: 'NBA' },
  ncaab: { sport: 'Basketball', league: 'NCAA Men' },
  'college basketball': { sport: 'Basketball', league: 'NCAA Men' },
  wncaab: { sport: 'Basketball', league: 'NCAA Women' },
  nhl: { sport: 'Hockey', league: 'NHL' },
  ncaah: { sport: 'Hockey', league: 'NCAA Men' },
  'college hockey': { sport: 'Hockey', league: 'NCAA Men' },
  mlb: { sport: 'Baseball', league: 'MLB' },
  epl: { sport: 'Soccer', league: 'Premier League' },
  'premier league': { sport: 'Soccer', league: 'Premier League' },
  ucl: { sport: 'Soccer', league: 'Champions League' },
  'champions league': { sport: 'Soccer', league: 'Champions League' },
  'la liga': { sport: 'Soccer', league: 'La Liga' },
  laliga: { sport: 'Soccer', league: 'La Liga' },
  'serie a': { sport: 'Soccer', league: 'Serie A' },
  bundesliga: { sport: 'Soccer', league: 'Bundesliga' },
  'ligue 1': { sport: 'Soccer', league: 'Ligue 1' },
  mls: { sport: 'Soccer', league: 'MLS' },
  f1: { sport: 'Formula 1', league: 'F1' },
  'formula 1': { sport: 'Formula 1', league: 'F1' },
  'formula one': { sport: 'Formula 1', league: 'F1' },
};

function fold(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Match a book league label to a slate league. NCAA Men needs the sport so hockey and basketball stay apart. */
export function identifyLeague(input: {
  sport?: string | null;
  league?: string | null;
  oddsKey?: string | null;
}): LeagueHit | null {
  const rows = leagueCatalog();
  if (input.oddsKey) {
    const hit = rows.find((row) => row.oddsKey === input.oddsKey);
    if (hit) return hit;
  }
  const sport = fold(input.sport ?? '');
  const league = fold(input.league ?? '');
  const alias = ALIASES[league] ?? ALIASES[sport] ?? ALIASES[`${sport} ${league}`.trim()];
  if (alias) {
    const hit = rows.find((row) => row.sport === alias.sport && row.league === alias.league);
    if (hit) return hit;
  }
  const sportHint = sport.includes('hockey')
    ? 'Hockey'
    : sport.includes('basket')
      ? 'Basketball'
      : sport.includes('football')
        ? 'Football'
        : sport.includes('soccer')
          ? 'Soccer'
          : sport.includes('baseball')
            ? 'Baseball'
            : '';
  const matches = rows.filter((row) => {
    const names = [fold(row.league), fold(row.short), fold(row.sport)];
    const leagueHit = league && names.includes(league);
    const sportHit = !sportHint || row.sport === sportHint;
    return leagueHit && sportHit;
  });
  if (matches.length !== 1) return null;
  return matches[0] ?? null;
}
