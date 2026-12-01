import { describe, expect, it } from 'vitest';
import { sheenTravelAllowed } from './sheen';

describe('pointer sheen', () => {
  it('travels when motion is full', () => {
    expect(sheenTravelAllowed({ motion: 'full', paused: 'off' }, true)).toBe(true);
  });

  it('stays put for reduced motion, pause, and the system reduce preference', () => {
    expect(sheenTravelAllowed({ motion: 'reduced', paused: 'off' }, false)).toBe(false);
    expect(sheenTravelAllowed({ motion: 'full', paused: 'on' }, false)).toBe(false);
    expect(sheenTravelAllowed({ motion: 'system', paused: 'off' }, true)).toBe(false);
  });
});
