import { createEvidence, HOCKEY_EVIDENCE } from '../../espn/evidence.js';
import { createPlayers } from '../../espn/players.js';
import type { LeagueDef } from '../types.js';
import { upcomingWindow } from '../../slate/window.js';
import { hockeyProfile } from './props.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl';
const SCOREBOARD = `${BASE}/scoreboard`;

const evidence = createEvidence(BASE, HOCKEY_EVIDENCE);
const players = createPlayers({
  rosterBase: BASE,
  gamelogBase: 'https://site.web.api.espn.com/apis/common/v3/sports/hockey/nhl/athletes',
  teamPath: evidence.teamPath,
  seasonLabel: '2026-27 season',
});

const profile = hockeyProfile('icehockey_nhl', 'NHL', {
  loadRosters: players.loadRosters,
  injuryFor: evidence.injuryFor,
  recentStat: players.recentStat,
  teamMark: evidence.teamMark,
});

export const nhlLeague: LeagueDef = {
  label: 'NHL',
  short: 'NHL',
  source: {
    oddsKey: 'icehockey_nhl',
    unit: 'goals',
    query: 'Which NHL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: (day) => upcomingWindow(SCOREBOARD, 'NHL', day, (status) => `ESPN NHL scoreboard returned ${status}`),
    getBrief: evidence.getBrief,
    profile,
    propsNote: '',
    scoreboard: SCOREBOARD,
  },
};
