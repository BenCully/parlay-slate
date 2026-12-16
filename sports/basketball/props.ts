import { nameKey } from '../../espn/evidence.js';
import type { PropProfile } from '../../props/board.js';

const markets = [
  'player_points',
  'player_rebounds',
  'player_assists',
  'player_threes',
  'player_blocks',
  'player_steals',
];

const core = [
  { market: 'player_points', label: 'Points', phrase: 'points', stat: 'points' },
  { market: 'player_rebounds', label: 'Rebounds', phrase: 'rebounds', stat: 'totalRebounds' },
  { market: 'player_assists', label: 'Assists', phrase: 'assists', stat: 'assists' },
  {
    market: 'player_threes',
    label: 'Threes',
    phrase: 'threes',
    stat: 'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
  },
];

const extra = [
  { market: 'player_blocks', label: 'Blocks', phrase: 'blocks', stat: 'blocks' },
  { market: 'player_steals', label: 'Steals', phrase: 'steals', stat: 'steals' },
];

type ExtraOption = {
  market: string;
  side: 'Over' | 'Under' | 'Yes';
  posted: { point: number | null };
  ref: { name: string; pos: string };
};

export function realExtra(option: ExtraOption) {
  const point = option.posted.point ?? 0;
  if (option.market !== 'player_blocks' && option.market !== 'player_steals') return false;
  if (option.side === 'Under') return false;
  return point >= 0.5;
}

function featureExtra(option: { ref: { name: string } }, featured: Set<string>) {
  return featured.has(nameKey(option.ref.name));
}

export function basketballProfile(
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
    note: 'Each team has points, rebounds, assists, and threes. The last row is blocks or steals, chosen from the short prices and kept on a player already in that team block. It skips a tiny under such as a backup staying under 0.5 blocks. Verify reads that player’s ESPN game log. A slip is filled in only when the log supports the side. These rows are not parlay legs.',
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
