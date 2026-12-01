import type { Sport } from '../types.js';
import { nbaLeague } from './nba.js';
import { ncaaMenBasketball, ncaaWomenBasketball } from './ncaa.js';

export { realExtra } from './props.js';

export const basketball: Sport = {
  label: 'Basketball',
  kind: 'leagues',
  leagues: [nbaLeague, ncaaMenBasketball, ncaaWomenBasketball],
};
