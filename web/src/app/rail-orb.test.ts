import { describe, expect, it } from 'vitest';
import { RAIL_GLASS, RAIL_ORB_TINTS, nextOrbTint, orbTintHex, orbTintName } from './rail-orb';

describe('rail orb tints', () => {
  it('starts as glass and walks the neon rainbow back to glass', () => {
    expect(orbTintName(0)).toBe('glass');
    expect(orbTintHex(0)).toBe(RAIL_GLASS);
    let index = 0;
    const seen = [orbTintName(index)];
    for (let step = 0; step < RAIL_ORB_TINTS.length; step += 1) {
      index = nextOrbTint(index);
      seen.push(orbTintName(index));
    }
    expect(seen).toEqual([
      'glass',
      'magenta',
      'red',
      'orange',
      'yellow',
      'lime',
      'green',
      'cyan',
      'blue',
      'violet',
      'glass',
    ]);
    expect(orbTintHex(1)).toBe('#ff2bd6');
  });
});
