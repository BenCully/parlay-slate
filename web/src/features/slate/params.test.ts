import { describe, expect, it } from 'vitest';
import type { SlateDto } from '../../../../shared/contracts.js';
import { cleanedParams, paramsForSport, setParam } from './params';
import { nextSearch } from './use-slate-params';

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

  it('chains a sport click and a league click from the same base', () => {
    const football = 'sport=Football&league=NFL';
    const soccer = nextSearch(null, football, (params) => paramsForSport(params, [
      { label: 'Football', leagues: [{ label: 'NFL' }] },
      { label: 'Soccer', leagues: [{ label: 'La Liga' }, { label: 'Premier League' }] },
    ] as SlateDto['sports'], 'Soccer'));
    const liga = nextSearch(soccer, football, (params) => setParam(params, 'league', 'La Liga'));
    const next = new URLSearchParams(liga);
    expect(next.get('sport')).toBe('Soccer');
    expect(next.get('league')).toBe('La Liga');
  });

  it('clears an invalid league and view already in the url', () => {
    const { next, changed } = cleanedParams(new URLSearchParams('sport=Soccer&league=NFL&view=slips'), sports);
    expect(changed).toBe(true);
    expect(next.get('league')).toBeNull();
    expect(next.get('view')).toBeNull();
  });
});
