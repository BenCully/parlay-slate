import { beforeAll, describe, expect, it } from 'vitest';
import { crestsInLabel, initialsOf, loadAllLeagues, resolveCrest } from './crests';

beforeAll(async () => {
  await loadAllLeagues();
});

describe('team crests', () => {
  it('uses the ESPN href for a known NCAA name and builds an NCAA crest from the team id', () => {
    expect(resolveCrest('Boise State Broncos', 'NCAA', null).src).toBe(
      'https://a.espncdn.com/i/teamlogos/ncaa/500/68.png',
    );
    const built = resolveCrest('Hoosiers', 'NCAA', { espnId: '84', abbr: 'IND', logo: null });
    expect(built.src).toBe('https://a.espncdn.com/i/teamlogos/ncaa/500/84.png');
    expect(built.src).not.toContain('/ind.png');
    expect(resolveCrest('Duke Blue Devils', 'NCAA Men', { espnId: '150', abbr: 'DUKE', logo: null }).src).toBe(
      'https://a.espncdn.com/i/teamlogos/ncaa/500/150.png',
    );
    expect(resolveCrest('Wisconsin Badgers', 'NCAA Women', { espnId: '275', abbr: 'WISC', logo: null }).src).toBe(
      'https://a.espncdn.com/i/teamlogos/ncaa/500/275.png',
    );
  });

  it('follows the name aliases and leaves an unknown name as initials', () => {
    expect(resolveCrest('Los Angeles Clippers', 'NBA', null).src).toContain('/nba/500/lac.png');
    expect(resolveCrest('Montréal Canadiens', 'NHL', null).src).toContain('/nhl/500/mtl.png');
    const miss = resolveCrest('Not A Real Club', 'NCAA', null);
    expect(miss.src).toBeNull();
    expect(miss.initials).toBe('NA');
  });

  it('does not invent a Formula 1 club badge', () => {
    const driver = resolveCrest(
      'Charles Leclerc',
      'F1',
      { espnId: '106922', abbr: 'FER', logo: null },
      { formula: true },
    );
    expect(driver.src).toBeNull();
    expect(driver.initials).toBe('CL');
    const stored = resolveCrest(
      'Ferrari',
      'F1',
      { espnId: '1', abbr: 'FER', logo: 'https://a.espncdn.com/i/teamlogos/f1/500/ferrari.png' },
      { formula: true },
    );
    expect(stored.src).toContain('ferrari.png');
  });

  it('reads two crests from a matchup label and initials from a name it does not know', () => {
    const pair = crestsInLabel('San Diego State Aztecs @ Boise State Broncos · total');
    expect(pair.map((crest) => crest.src)).toEqual([
      'https://a.espncdn.com/i/teamlogos/ncaa/500/21.png',
      'https://a.espncdn.com/i/teamlogos/ncaa/500/68.png',
    ]);
    expect(crestsInLabel('Mystery Driver · podium')[0]?.src).toBeNull();
    expect(initialsOf('D.C. United')).toBe('DC');
  });
});
