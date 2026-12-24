import { COLLEGE_BASKETBALL_EVIDENCE, createEvidence } from '../../espn/evidence.js';
import { createPlayers } from '../../espn/players.js';
import { upcomingWindow } from '../../slate/window.js';
import type { LeagueDef } from '../types.js';
import { basketballProfile } from './props.js';

function collegeLeague(options: {
  label: string;
  oddsKey: string;
  path: string;
  query: string;
  scoreboardError: string;
}): LeagueDef {
  const base = `https://site.api.espn.com/apis/site/v2/sports/${options.path}`;
  const evidence = createEvidence(base, COLLEGE_BASKETBALL_EVIDENCE);
  const players = createPlayers({
    rosterBase: base,
    gamelogBase: `https://site.web.api.espn.com/apis/common/v3/sports/${options.path}/athletes`,
    teamPath: evidence.teamPath,
    seasonLabel: '2026-27 season',
  });
  const profile = basketballProfile(options.oddsKey, options.label, {
    loadRosters: players.loadRosters,
    injuryFor: evidence.injuryFor,
    recentStat: players.recentStat,
    teamShort: evidence.teamShort,
    teamMark: evidence.teamMark,
  });
  return {
    label: options.label,
    short: options.label.replace('NCAA ', ''),
    source: {
      oddsKey: options.oddsKey,
      unit: 'points',
      query: options.query,
      threeWay: false,
      shortNames: true,
      scoreboard: `${base}/scoreboard`,
      window: (day) =>
        upcomingWindow(`${base}/scoreboard`, options.label, day, (status) => `${options.scoreboardError} ${status}`),
      getBrief: evidence.getBrief,
      profile,
      propsNote: '',
    },
  };
}

export const ncaaMenBasketball = collegeLeague({
  label: 'NCAA Men',
  oddsKey: 'basketball_ncaab',
  path: 'basketball/mens-college-basketball',
  query: "Which NCAA men's basketball team is very likely to win this game?",
  scoreboardError: "ESPN NCAA men's basketball scoreboard returned",
});

export const ncaaWomenBasketball = collegeLeague({
  label: 'NCAA Women',
  oddsKey: 'basketball_wncaab',
  path: 'basketball/womens-college-basketball',
  query: "Which NCAA women's basketball team is very likely to win this game?",
  scoreboardError: "ESPN NCAA women's basketball scoreboard returned",
});
