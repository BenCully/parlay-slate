/** Short league names for saved-odds pills. An unknown odds key stays the key. */
const LEAGUE_LABELS: Record<string, string> = {
  americanfootball_nfl: 'NFL',
  americanfootball_ncaaf: 'NCAA',
  soccer_epl: 'Premier League',
  soccer_uefa_champs_league: 'Champions League',
  soccer_spain_la_liga: 'La Liga',
  soccer_italy_serie_a: 'Serie A',
  soccer_germany_bundesliga: 'Bundesliga',
  soccer_france_ligue_one: 'Ligue 1',
  soccer_usa_mls: 'MLS',
  icehockey_nhl: 'NHL',
  icehockey_ncaah: 'NCAA Hockey Men',
  icehockey_wncaah: 'NCAA Hockey Women',
  basketball_nba: 'NBA',
  basketball_ncaab: 'NCAA Basketball Men',
  basketball_wncaab: 'NCAA Basketball Women',
  baseball_mlb: 'MLB',
  motorsport_f1: 'F1',
};

export function leagueLabel(oddsKey: string) {
  return LEAGUE_LABELS[oddsKey] ?? oddsKey;
}
