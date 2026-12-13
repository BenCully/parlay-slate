import { createEvidence, BASKETBALL_EVIDENCE } from '../../espn/evidence.js';
import { createPlayers } from '../../espn/players.js';
import type { LeagueDef } from '../types.js';
import { upcomingWindow } from '../../slate/window.js';
import { basketballProfile } from './props.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const SCOREBOARD = `${BASE}/scoreboard`;

const evidence = createEvidence(BASE, BASKETBALL_EVIDENCE);
const players = createPlayers({
  rosterBase: BASE,
  gamelogBase: 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes',
  teamPath: evidence.teamPath,
  seasonLabel: '2026-27 season',
});

const profile = basketballProfile('basketball_nba', 'NBA', {
  loadRosters: players.loadRosters,
  injuryFor: evidence.injuryFor,
  recentStat: players.recentStat,
  teamMark: evidence.teamMark,
});

export const nbaLeague: LeagueDef = {
  label: 'NBA',
  short: 'NBA',
  source: {
    oddsKey: 'basketball_nba',
    unit: 'points',
    query: 'Which NBA team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: (day) => upcomingWindow(SCOREBOARD, 'NBA', day, (status) => `ESPN NBA scoreboard returned ${status}`),
    getBrief: evidence.getBrief,
    profile,
    propsNote: '',
    scoreboard: SCOREBOARD,
  },
};
