import type { Sport } from '../types.js';
import { ncaaMenHockey, ncaaWomenHockey } from './ncaa.js';
import { nhlLeague } from './nhl.js';

export { realExtra } from './props.js';

export const hockey: Sport = {
  label: 'Hockey',
  kind: 'leagues',
  leagues: [nhlLeague, ncaaMenHockey, ncaaWomenHockey],
};
