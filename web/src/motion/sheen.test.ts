import { describe, expect, it } from 'vitest';
import { edgePoint, rimAngle, sheenTravelAllowed } from './sheen';

describe('pointer sheen', () => {
  it('travels when motion is full', () => {
    expect(sheenTravelAllowed({ motion: 'full', paused: 'off' }, true)).toBe(true);
  });

  it('stays put for reduced motion, pause, and the system reduce preference', () => {
    expect(sheenTravelAllowed({ motion: 'reduced', paused: 'off' }, false)).toBe(false);
    expect(sheenTravelAllowed({ motion: 'full', paused: 'on' }, false)).toBe(false);
    expect(sheenTravelAllowed({ motion: 'system', paused: 'off' }, true)).toBe(false);
  });

  it('points the rim at the pointer and lands it on the near edge', () => {
    expect(rimAngle(40, 0)).toBeCloseTo(90);
    expect(rimAngle(0, -30)).toBeCloseTo(0);
    expect(rimAngle(0, 30)).toBeCloseTo(180);
    expect(rimAngle(-40, 0)).toBeCloseTo(-90);
    const right = edgePoint(120, 48, 30, 4);
    expect(right.x).toBeCloseTo(120);
    expect(right.y).toBeGreaterThan(0);
    expect(right.y).toBeLessThan(48);
    expect(edgePoint(80, 40, 0, 0)).toEqual({ x: 40, y: 0 });
  });
});
