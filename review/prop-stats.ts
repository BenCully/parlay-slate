export type PlayerStatLine = {
  espnId: string | null;
  name: string;
  teamEspnId: string | null;
  played: boolean;
  stats: Record<string, number>;
};

type StatSpec = { keys: string[]; made?: boolean; sumMissingAsZero?: boolean };

/** Market key → ESPN box-score keys. Anytime TD is rushing plus receiving only. */
export const PROP_STAT_MAP: Record<string, StatSpec> = {
  player_anytime_td: { keys: ['rushingTouchdowns', 'receivingTouchdowns'], sumMissingAsZero: true },
  player_pass_yds: { keys: ['passingYards'] },
  player_reception_yds: { keys: ['receivingYards'] },
  player_rush_yds: { keys: ['rushingYards'] },
  player_receptions: { keys: ['receptions'] },
  player_pass_tds: { keys: ['passingTouchdowns'] },
  player_pass_completions: { keys: ['completions/passingAttempts'], made: true },
  player_rush_attempts: { keys: ['rushingAttempts'] },
  player_kicking_points: { keys: ['totalKickingPoints'] },
  player_field_goals: { keys: ['fieldGoalsMade/fieldGoalAttempts'], made: true },
  player_goal_scorer_anytime: { keys: ['totalGoals', 'goals'], sumMissingAsZero: true },
  player_shots: { keys: ['totalShots'] },
  player_shots_on_target: { keys: ['shotsOnTarget'] },
  player_assists: { keys: ['assists', 'goalAssists'] },
  player_to_receive_card: { keys: ['yellowCards', 'redCards'], sumMissingAsZero: true },
  player_points: { keys: ['points', 'goals', 'assists'] },
  player_rebounds: { keys: ['rebounds', 'totalRebounds'] },
  player_threes: { keys: ['threePointFieldGoalsMade-threePointFieldGoalsAttempted'], made: true },
  player_blocks: { keys: ['blocks'] },
  player_steals: { keys: ['steals'] },
  player_shots_on_goal: { keys: ['shotsTotal'] },
  player_total_saves: { keys: ['saves'] },
  player_power_play_points: { keys: ['powerPlayPoints', 'powerPlayGoals', 'powerPlayAssists'] },
  batter_hits: { keys: ['hits'] },
  batter_home_runs: { keys: ['homeRuns'] },
  batter_rbis: { keys: ['RBIs'] },
  pitcher_strikeouts: { keys: ['strikeouts'] },
  batter_total_bases: { keys: ['totalBases'] },
  batter_stolen_bases: { keys: ['stolenBases'] },
};

export function statFor(marketKey: string, player: PlayerStatLine | null, published: Set<string>) {
  const spec = PROP_STAT_MAP[marketKey];
  if (!spec) return { known: false, played: player?.played ?? false, value: null as number | null };
  if (!player || !player.played) return { known: true, played: false, value: null as number | null };
  if (marketKey === 'player_anytime_td') {
    return {
      known: true,
      played: true,
      value: (player.stats.rushingTouchdowns ?? 0) + (player.stats.receivingTouchdowns ?? 0),
    };
  }
  if (marketKey === 'player_to_receive_card') {
    if (
      player.stats.yellowCards == null &&
      player.stats.redCards == null &&
      !published.has('yellowCards') &&
      !published.has('redCards')
    ) {
      return { known: false, played: true, value: null };
    }
    return {
      known: true,
      played: true,
      value: (player.stats.yellowCards ?? 0) + (player.stats.redCards ?? 0),
    };
  }
  if (
    marketKey === 'player_points' &&
    player.stats.points == null &&
    (player.stats.goals != null || player.stats.assists != null)
  ) {
    return {
      known: true,
      played: true,
      value: (player.stats.goals ?? 0) + (player.stats.assists ?? 0),
    };
  }
  if (marketKey === 'player_power_play_points') {
    if (player.stats.powerPlayPoints != null) return { known: true, played: true, value: player.stats.powerPlayPoints };
    if (player.stats.powerPlayGoals != null || player.stats.powerPlayAssists != null) {
      return {
        known: true,
        played: true,
        value: (player.stats.powerPlayGoals ?? 0) + (player.stats.powerPlayAssists ?? 0),
      };
    }
    return { known: false, played: true, value: null };
  }
  for (const key of spec.keys) {
    const value = player.stats[key];
    if (value != null) return { known: true, played: true, value };
  }
  if (spec.keys.some((key) => published.has(key))) return { known: true, played: true, value: 0 };
  return { known: false, played: true, value: null };
}
