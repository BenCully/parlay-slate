import { describe, expect, it } from 'vitest';
import { formatRailClock, railClockName } from './rail-clock';

describe('formatRailClock', () => {
  it('pads the clock and names the zone', () => {
    expect(formatRailClock(new Date('2026-01-02T14:05:03Z'), 'America/New_York')).toBe('09:05:03 EST');
    expect(formatRailClock(new Date('2026-01-02T05:00:00Z'), 'America/New_York')).toBe('00:00:00 EST');
    expect(formatRailClock(new Date('2026-07-02T14:05:03Z'), 'America/Chicago')).toBe('09:05:03 CDT');
    expect(railClockName('America/New_York', new Date('2026-01-02T14:05:03Z'))).toBe('Eastern');
    expect(railClockName('America/Chicago', new Date('2026-07-02T14:05:03Z'))).toBe('Central');
  });
});
