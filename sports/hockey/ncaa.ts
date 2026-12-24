import { COLLEGE_HOCKEY_EVIDENCE, createEvidence } from '../../espn/evidence.js';
import { upcomingWindow } from '../../slate/window.js';
import type { LeagueDef } from '../types.js';

const PROPS_NOTE = 'US books are not posting college hockey player props, so this tab makes no prop request.';

function collegeLeague(options: {
  label: string;
  oddsKey: string;
  path: string;
  query: string;
  scoreboardError: string;
}): LeagueDef {
  const base = `https://site.api.espn.com/apis/site/v2/sports/${options.path}`;
  const evidence = createEvidence(base, COLLEGE_HOCKEY_EVIDENCE);
  return {
    label: options.label,
    short: options.label.replace('NCAA ', ''),
    source: {
      oddsKey: options.oddsKey,
      unit: 'goals',
      query: options.query,
      threeWay: false,
      shortNames: true,
      scoreboard: `${base}/scoreboard`,
      window: (day) =>
        upcomingWindow(`${base}/scoreboard`, options.label, day, (status) => `${options.scoreboardError} ${status}`),
      getBrief: evidence.getBrief,
      profile: null,
      propsNote: PROPS_NOTE,
    },
  };
}

export const ncaaMenHockey = collegeLeague({
  label: 'NCAA Men',
  oddsKey: 'icehockey_ncaah',
  path: 'hockey/mens-college-hockey',
  query: "Which NCAA men's hockey team is very likely to win this game?",
  scoreboardError: "ESPN NCAA men's hockey scoreboard returned",
});

export const ncaaWomenHockey = collegeLeague({
  label: 'NCAA Women',
  oddsKey: 'icehockey_wncaah',
  path: 'hockey/womens-college-hockey',
  query: "Which NCAA women's hockey team is very likely to win this game?",
  scoreboardError: "ESPN NCAA women's hockey scoreboard returned",
});
