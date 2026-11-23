import { describe, expect, it } from 'vitest';
import { sportId } from './sport-id';

describe('sportId', () => {
  it('maps the six slate labels', () => {
    expect(sportId('Football')).toBe('football');
    expect(sportId('Soccer')).toBe('soccer');
    expect(sportId('Hockey')).toBe('hockey');
    expect(sportId('Basketball')).toBe('basketball');
    expect(sportId('Baseball')).toBe('baseball');
    expect(sportId('Formula 1')).toBe('f1');
  });
});
