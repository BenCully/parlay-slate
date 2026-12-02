import { describe, expect, it } from 'vitest';
import { formatRailClock } from './rail-clock';

describe('formatRailClock', () => {
  it('pads the viewer local time to HH:MM:SS', () => {
    expect(formatRailClock(new Date(2026, 0, 2, 9, 5, 3))).toBe('09:05:03');
    expect(formatRailClock(new Date(2026, 0, 2, 0, 0, 0))).toBe('00:00:00');
    expect(formatRailClock(new Date(2026, 0, 2, 23, 59, 59))).toBe('23:59:59');
  });
});
