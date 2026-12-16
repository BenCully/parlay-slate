import { nameKey } from '../../espn/evidence.js';
import type { PropProfile } from '../../props/board.js';

const goalYes = {
  slip: (who: string, price: string) => `Take ${who} anytime goal ${price}`,
  thing: 'anytime goal',
  claim: (player: string, opponent: string, when: string) => `${player} scores a goal against ${opponent} on ${when}.`,
};

const markets = [
  'player_goal_scorer_anytime',
  'player_points',
  'player_shots_on_goal',
  'player_assists',
  'player_total_saves',
  'player_power_play_points',
];

const core = [
  {
    market: 'player_goal_scorer_anytime',
    label: 'Anytime goal',
    phrase: 'goals',
    stat: 'goals',
    yes: goalYes,
  },
  { market: 'player_points', label: 'Points', phrase: 'points', stat: 'points' },
  { market: 'player_shots_on_goal', label: 'Shots', phrase: 'shots on goal', stat: 'shotsTotal' },
  { market: 'player_assists', label: 'Assists', phrase: 'assists', stat: 'assists' },
];

const extra = [
  { market: 'player_total_saves', label: 'Saves', phrase: 'saves', stat: 'saves' },
  {
    market: 'player_power_play_points',
    label: 'PP points',
    phrase: 'power-play points',
    stat: 'powerPlayPoints',
  },
];

type ExtraOption = {
  market: string;
  side: 'Over' | 'Under' | 'Yes';
  posted: { point: number | null };
  ref: { name: string; pos: string };
};

export function realExtra(option: ExtraOption) {
  const point = option.posted.point ?? 0;
  if (option.market === 'player_total_saves') return point >= 18.5;
  if (option.market === 'player_power_play_points') return option.side === 'Over' && point >= 0.5;
  return false;
}

function featureExtra(option: { market: string; ref: { name: string; pos: string } }, featured: Set<string>) {
  if (featured.has(nameKey(option.ref.name))) return true;
  return option.ref.pos === 'G' && option.market === 'player_total_saves';
}

export function hockeyProfile(
  sport: string,
  logLabel: string,
  tools: {
    loadRosters: PropProfile['loadRosters'];
    injuryFor: PropProfile['injuryFor'];
    recentStat: PropProfile['recentStat'];
    teamShort?: PropProfile['teamShort'];
    teamMark?: PropProfile['teamMark'];
  },
): PropProfile {
  return {
    sport,
    markets,
    core,
    extra,
    title: 'Player props for every team still to play. The last row on each team is a likely extra stat.',
    note: 'Each team has an anytime goal, points, shots on goal, and assists. The last row is goalie saves or power-play points, chosen from the short prices and kept on a player already in that team block, or the goalie. Verify reads that player’s ESPN game log. A slip is filled in only when the log supports the side. These rows are not parlay legs.',
    logLabel,
    allowOneSide: true,
    loadRosters: tools.loadRosters,
    injuryFor: tools.injuryFor,
    recentStat: tools.recentStat,
    teamShort: tools.teamShort,
    teamMark: tools.teamMark,
    realExtra,
    featureExtra,
  };
}
