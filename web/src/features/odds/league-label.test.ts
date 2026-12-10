import { describe, expect, it } from 'vitest';
import { leagueLabel } from './league-label';

describe('leagueLabel', () => {
  it('uses the slate league name and keeps an unknown key', () => {
    expect(leagueLabel('americanfootball_ncaaf')).toBe('NCAA');
    expect(leagueLabel('soccer_uefa_champs_league')).toBe('Champions League');
    expect(leagueLabel('icehockey_wncaah')).toBe('NCAA Hockey Women');
    expect(leagueLabel('basketball_ncaab')).toBe('NCAA Basketball Men');
    expect(leagueLabel('icehockey_ncaah')).toBe('NCAA Hockey Men');
    expect(leagueLabel('basketball_wncaab')).toBe('NCAA Basketball Women');
    expect(leagueLabel('motorsport_f1')).toBe('F1');
    expect(leagueLabel('soccer_unknown')).toBe('soccer_unknown');
  });
});
