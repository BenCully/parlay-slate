import { baseball } from './baseball/index.js';
import { basketball } from './basketball/index.js';
import { football } from './football/index.js';
import { formula1 } from './formula1/index.js';
import { hockey } from './hockey/index.js';
import { soccer } from './soccer/index.js';
import type { Sport } from './types.js';

export type { LeagueDef, Sport } from './types.js';

/** Parent tabs, in screen order. Append a sport here to add one. */
export const SPORTS: Sport[] = [football, soccer, hockey, basketball, baseball, formula1];

export type ScopeLeagueRef = { sport: string; league: string };

/** Short ids for a scoped run (R20). Parent ids expand to every league of that
 *  sport. Add an id here when a league is added; an unlisted league falls back
 *  to a slug of its label, made unique across sports. */
const PARENT_IDS: Record<string, string> = {
  Football: 'football',
  Soccer: 'soccer',
  Hockey: 'hockey',
  Basketball: 'basketball',
  Baseball: 'baseball',
  'Formula 1': 'formula1',
};

const LEAGUE_IDS: Record<string, string> = {
  'Football/NFL': 'nfl',
  'Football/NCAA': 'ncaa',
  'Soccer/Premier League': 'epl',
  'Soccer/Champions League': 'ucl',
  'Soccer/La Liga': 'laliga',
  'Soccer/Serie A': 'seriea',
  'Soccer/Bundesliga': 'bundesliga',
  'Soccer/Ligue 1': 'ligue1',
  'Soccer/MLS': 'mls',
  'Hockey/NHL': 'nhl',
  'Hockey/NCAA Men': 'ncaa-hockey-men',
  'Hockey/NCAA Women': 'ncaa-hockey-women',
  'Basketball/NBA': 'nba',
  'Basketball/NCAA Men': 'ncaa-basketball-men',
  'Basketball/NCAA Women': 'ncaa-basketball-women',
  'Baseball/MLB': 'mlb',
  'Formula 1/F1': 'f1',
};

function slugOf(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parentIdOf(sport: Sport) {
  return PARENT_IDS[sport.label] ?? slugOf(sport.label).replace(/-/g, '');
}

export type SportScopeOption = { id: string; sport: string; league: string; label: string };

function buildOptions(): SportScopeOption[] {
  const dupLabels = new Set<string>();
  const seen = new Set<string>();
  for (const sport of SPORTS) {
    const labels = sport.kind === 'board' ? [sport.label] : sport.leagues.map((league) => league.label);
    for (const label of labels) {
      if (seen.has(label)) dupLabels.add(label);
      seen.add(label);
    }
  }
  const used = new Set<string>();
  const options: SportScopeOption[] = [];
  const add = (sport: string, league: string, short: string | undefined) => {
    let id = LEAGUE_IDS[`${sport}/${league}`] ?? slugOf(league);
    if (used.has(id)) id = `${slugOf(sport)}-${id}`;
    used.add(id);
    const label = dupLabels.has(league) ? `${sport} ${league}` : (short ?? league);
    options.push({ id, sport, league, label });
  };
  for (const sport of SPORTS) {
    if (sport.kind === 'board') add(sport.label, sport.label, undefined);
    else for (const league of sport.leagues) add(sport.label, league.label, league.short);
  }
  return options;
}

/** One checkbox per league, in screen order. */
export const SPORT_SCOPE_OPTIONS: readonly SportScopeOption[] = buildOptions();

export const SPORT_PARENT_OPTIONS: readonly { id: string; sport: string }[] = SPORTS.map((sport) => ({
  id: parentIdOf(sport),
  sport: sport.label,
}));

/** Every id `sports=` accepts: the parent ids, then the league ids, in screen order. */
export const SPORT_SCOPE_IDS: readonly string[] = [
  ...SPORT_PARENT_OPTIONS.map((option) => option.id),
  ...SPORT_SCOPE_OPTIONS.map((option) => option.id),
];

/** Every league in screen order, as `{sport, league}` pairs. */
export function allScopeLeagues(): ScopeLeagueRef[] {
  return SPORT_SCOPE_OPTIONS.map((option) => ({ sport: option.sport, league: option.league }));
}

export function allLeagueIds(): string[] {
  return SPORT_SCOPE_OPTIONS.map((option) => option.id);
}

export function isKnownScopeLeague(sport: string, league: string) {
  return SPORT_SCOPE_OPTIONS.some((option) => option.sport === sport && option.league === league);
}

/** Normalize ids the way the CLI, the launcher settings, and `runSlate` all do:
 *  trim, fold case, drop repeats, and throw naming the valid ids. */
export function canonicalSportIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of ids) {
    const id = raw.trim().toLowerCase();
    if (!id) throw new Error(`sports= needs a sport or league id. Valid ids: ${SPORT_SCOPE_IDS.join(', ')}.`);
    if (!SPORT_SCOPE_IDS.includes(id))
      throw new Error(`Unknown sports id "${raw.trim()}". Valid ids: ${SPORT_SCOPE_IDS.join(', ')}.`);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** Parse the comma list in `sports=...`. An empty list or segment throws. */
export function parseSportsArg(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) throw new Error(`sports= needs at least one id. Valid ids: ${SPORT_SCOPE_IDS.join(', ')}.`);
  return canonicalSportIds(trimmed.split(','));
}

/** Expand parent and league ids to league refs, in screen order, once each. */
export function expandSportIds(ids: readonly string[]): ScopeLeagueRef[] {
  const canonical = canonicalSportIds(ids);
  if (!canonical.length) throw new Error(`sports= needs at least one id. Valid ids: ${SPORT_SCOPE_IDS.join(', ')}.`);
  const wanted = new Set(canonical);
  const parents = new Set(SPORT_PARENT_OPTIONS.filter((option) => wanted.has(option.id)).map((option) => option.sport));
  return SPORT_SCOPE_OPTIONS.filter((option) => wanted.has(option.id) || parents.has(option.sport)).map((option) => ({
    sport: option.sport,
    league: option.league,
  }));
}

/** League ids for a set of selected ids, in screen order. Empty or unknown
 *  input falls back to every league; the settings loader uses this so a bad
 *  saved file never breaks the launcher. */
export function normalizeLeagueIds(ids: readonly string[] | undefined): string[] {
  if (!ids?.length) return allLeagueIds();
  try {
    const refs = expandSportIds(ids);
    const keys = new Set(refs.map((ref) => `${ref.sport}/${ref.league}`));
    return SPORT_SCOPE_OPTIONS.filter((option) => keys.has(`${option.sport}/${option.league}`)).map(
      (option) => option.id,
    );
  } catch {
    return allLeagueIds();
  }
}

/** The run scope for a set of ids. A set covering every league is a full run. */
export function scopeFromSportIds(
  ids: readonly string[],
): { type: 'all' } | { type: 'leagues'; leagues: ScopeLeagueRef[] } {
  const leagues = expandSportIds(ids);
  if (leagues.length === SPORT_SCOPE_OPTIONS.length) return { type: 'all' };
  return { type: 'leagues', leagues };
}

/** The `sports=` value for a set of selected league ids, with a parent id
 *  where every league of that sport is selected. Null when all are selected. */
export function collapsedSportsParam(leagueIds: readonly string[]): string | null {
  const selected = new Set(normalizeLeagueIds([...leagueIds]));
  if (selected.size === SPORT_SCOPE_OPTIONS.length) return null;
  const parts: string[] = [];
  for (const sport of SPORTS) {
    const options = SPORT_SCOPE_OPTIONS.filter((option) => option.sport === sport.label);
    const chosen = options.filter((option) => selected.has(option.id));
    if (!chosen.length) continue;
    if (chosen.length === options.length) parts.push(parentIdOf(sport));
    else parts.push(...chosen.map((option) => option.id));
  }
  return parts.join(',');
}
