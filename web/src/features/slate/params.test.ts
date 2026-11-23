import { describe, expect, it } from 'vitest';
import type { SlateDto } from '../../../../shared/contracts.js';
import { cleanedParams, paramsForSport } from './params';

const sports = [
  { label: 'Football', leagues: [{ label: 'NFL' }, { label: 'NCAA' }] },
  { label: 'Soccer', leagues: [{ label: 'Premier League' }] },
] as SlateDto['sports'];

describe('slate url params', () => {
  it('drops a league that the new sport does not have', () => {
    const next = paramsForSport(new URLSearchParams('sport=Football&league=NFL'), sports, 'Soccer');
    expect(next.get('sport')).toBe('Soccer');
    expect(next.get('league')).toBeNull();
  });

  it('keeps a league that still belongs to the sport', () => {
    const next = paramsForSport(new URLSearchParams('league=NCAA'), sports, 'Football');
    expect(next.get('league')).toBe('NCAA');
  });

  it('clears an invalid league and view already in the url', () => {
    const { next, changed } = cleanedParams(new URLSearchParams('sport=Soccer&league=NFL&view=slips'), sports);
    expect(changed).toBe(true);
    expect(next.get('league')).toBeNull();
    expect(next.get('view')).toBeNull();
  });
});
