import { describe, expect, it } from 'vitest';
import type { SlateDto } from '../../../../shared/contracts.js';
import {
  cleanedParams,
  leagueTakeTicketCounts,
  paramsForSport,
  resolveSelection,
  setParam,
  smartSelection,
  sportTakeTicketCounts,
  takeTicketSuffix,
} from './params';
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
    const soccer = nextSearch(null, football, (params) =>
      paramsForSport(
        params,
        [
          { label: 'Football', leagues: [{ label: 'NFL' }] },
          { label: 'Soccer', leagues: [{ label: 'La Liga' }, { label: 'Premier League' }] },
        ] as SlateDto['sports'],
        'Soccer',
      ),
    );
    const liga = nextSearch(soccer, football, (params) => setParam(params, 'league', 'La Liga'));
    const next = new URLSearchParams(liga);
    expect(next.get('sport')).toBe('Soccer');
    expect(next.get('league')).toBe('La Liga');
  });

  it('lands on the first league with a structured take', () => {
    const slate = smartSlate([
      leagueBoard('Football', 'NFL', { rows: [structuredRow('pass')] }),
      leagueBoard('Soccer', 'Premier League', { rows: [structuredRow('take')] }),
    ]);
    expect(smartSelection(slate)).toEqual({
      label: 'Soccer',
      league: 'Premier League',
      view: 'games',
    });
  });

  it('counts a ticket league in the same first pass as a take', () => {
    const slate = smartSlate([
      leagueBoard('Football', 'NFL', { tickets: [{}] }),
      leagueBoard('Soccer', 'Premier League', { rows: [structuredRow('take')] }),
    ]);
    expect(smartSelection(slate)).toEqual({ label: 'Football', league: 'NFL', view: 'games' });
  });

  it('prefers a later take or ticket league over an earlier lean', () => {
    const slate = smartSlate([
      leagueBoard('Football', 'NFL', { rows: [structuredRow('lean')] }),
      leagueBoard('Soccer', 'Premier League', {
        rows: [structuredRow('pass'), structuredRow('take')],
      }),
    ]);
    expect(smartSelection(slate).label).toBe('Soccer');
  });

  it('falls back to the first lean league, then the first board', () => {
    const lean = smartSlate([
      leagueBoard('Football', 'NFL', { rows: [structuredRow('pass')] }),
      leagueBoard('Soccer', 'Premier League', { rows: [structuredRow('lean')] }),
    ]);
    expect(smartSelection(lean)).toEqual({
      label: 'Soccer',
      league: 'Premier League',
      view: 'games',
    });

    const plain = smartSlate([
      leagueBoard('Football', 'NFL', { rows: [structuredRow('pass')] }),
      leagueBoard('Soccer', 'Premier League', { rows: [structuredRow('pass')] }),
    ]);
    expect(smartSelection(plain)).toEqual({ label: 'Football', league: 'NFL', view: 'games' });
  });

  it('ignores legacy rows when scanning games', () => {
    const slate = smartSlate([
      leagueBoard('Football', 'NFL', { rows: [legacyRow()] }),
      leagueBoard('Soccer', 'Premier League', { rows: [structuredRow('lean')] }),
    ]);
    expect(smartSelection(slate).label).toBe('Soccer');

    const legacyOnly = smartSlate([leagueBoard('Football', 'NFL', { rows: [legacyRow()] })]);
    expect(smartSelection(legacyOnly)).toEqual({ label: 'Football', league: 'NFL', view: 'games' });
  });

  it('resolves per field so a league or view click keeps the landed sport', () => {
    const twoLeagues = [
      { label: 'Football', leagues: [{ label: 'NFL' }] },
      { label: 'Soccer', leagues: [{ label: 'Premier League' }, { label: 'La Liga' }] },
    ] as SlateDto['sports'];
    const smart = { label: 'Football', league: 'NFL', view: 'games' as const };
    const stored = {
      runId: 'run_x',
      sport: 'Soccer',
      league: 'Premier League',
      view: 'games' as const,
    };
    // League click from a bare stored landing: only the league param is set.
    expect(resolveSelection(new URLSearchParams('league=La+Liga'), twoLeagues, stored, smart)).toEqual({
      label: 'Soccer',
      league: 'La Liga',
      view: 'games',
    });
    // View click from the same landing keeps sport and league.
    expect(resolveSelection(new URLSearchParams('view=props'), twoLeagues, stored, smart)).toEqual({
      label: 'Soccer',
      league: 'Premier League',
      view: 'props',
    });
    // Stored fills every field when no param is present.
    expect(resolveSelection(new URLSearchParams(''), twoLeagues, stored, smart)).toEqual({
      label: 'Soccer',
      league: 'Premier League',
      view: 'games',
    });
    // No stored view: the smart pick fills, per field.
    expect(resolveSelection(new URLSearchParams('view=props'), twoLeagues, null, smart)).toEqual({
      label: 'Football',
      league: 'NFL',
      view: 'props',
    });
    // A known sport this save lacks keeps its empty state over stored/smart.
    expect(resolveSelection(new URLSearchParams('sport=Hockey'), twoLeagues, stored, smart)).toEqual({
      label: 'Hockey',
      league: '',
      view: 'games',
    });
    // A sport param wins its field; the stored league does not cross sports.
    expect(resolveSelection(new URLSearchParams('sport=Football'), twoLeagues, stored, smart)).toEqual({
      label: 'Football',
      league: 'NFL',
      view: 'games',
    });
    // The stored view follows its sport: a link to a different sport opens
    // on Games, while a same-sport link (or a bare landing) keeps it.
    const storedProps = { ...stored, view: 'props' as const };
    expect(resolveSelection(new URLSearchParams('sport=Football'), twoLeagues, storedProps, smart)).toEqual({
      label: 'Football',
      league: 'NFL',
      view: 'games',
    });
    expect(resolveSelection(new URLSearchParams('sport=Soccer'), twoLeagues, storedProps, smart)).toEqual({
      label: 'Soccer',
      league: 'Premier League',
      view: 'props',
    });
    expect(resolveSelection(new URLSearchParams(''), twoLeagues, storedProps, smart)).toEqual({
      label: 'Soccer',
      league: 'Premier League',
      view: 'props',
    });
  });

  it('clears an invalid league and view already in the url', () => {
    const { next, changed } = cleanedParams(new URLSearchParams('sport=Soccer&league=NFL&view=slips'), sports);
    expect(changed).toBe(true);
    expect(next.get('league')).toBeNull();
    expect(next.get('view')).toBeNull();
  });

  it('clears an invalid sort and market already in the url', () => {
    const { next, changed } = cleanedParams(new URLSearchParams('sort=price&market=props'), sports);
    expect(changed).toBe(true);
    expect(next.get('sort')).toBeNull();
    expect(next.get('market')).toBeNull();
  });

  it('keeps a valid sort and market already in the url', () => {
    const { next, changed } = cleanedParams(new URLSearchParams('sort=implied&market=spread'), sports);
    expect(changed).toBe(false);
    expect(next.get('sort')).toBe('implied');
    expect(next.get('market')).toBe('spread');
  });

  it('keeps a prop market value regardless of the board', () => {
    const { next, changed } = cleanedParams(new URLSearchParams('propMarket=player_points'), sports);
    expect(changed).toBe(false);
    expect(next.get('propMarket')).toBe('player_points');
  });

  it('clears an overlong or blank prop market already in the url', () => {
    const long = cleanedParams(new URLSearchParams(`propMarket=${'x'.repeat(41)}`), sports);
    expect(long.changed).toBe(true);
    expect(long.next.get('propMarket')).toBeNull();
    const blank = cleanedParams(new URLSearchParams('propMarket=++'), sports);
    expect(blank.changed).toBe(true);
    expect(blank.next.get('propMarket')).toBeNull();
    const exact = cleanedParams(new URLSearchParams(`propMarket=${'x'.repeat(40)}`), sports);
    expect(exact.changed).toBe(false);
    expect(exact.next.get('propMarket')).toBe('x'.repeat(40));
  });

  it('counts structured takes and tickets per league and sport, ignoring legacy rows', () => {
    const league = leagueBoard('Football', 'NFL', {
      rows: [structuredRow('take'), structuredRow('take'), structuredRow('pass'), legacyRow()],
      tickets: [{}, {}],
    }).leagues[0];
    expect(leagueTakeTicketCounts(league)).toEqual({ takes: 2, tickets: 2 });
    expect(leagueTakeTicketCounts(undefined)).toEqual({ takes: 0, tickets: 0 });

    const sport = {
      label: 'Soccer',
      leagues: [
        leagueBoard('Soccer', 'Premier League', { rows: [structuredRow('take')], tickets: [{}] }).leagues[0],
        leagueBoard('Soccer', 'La Liga', { rows: [structuredRow('lean')] }).leagues[0],
      ],
    } as unknown as SlateDto['sports'][number];
    expect(sportTakeTicketCounts(sport)).toEqual({ takes: 1, tickets: 1 });
    expect(sportTakeTicketCounts(undefined)).toEqual({ takes: 0, tickets: 0 });
  });

  it('suffixes tab labels with the take and ticket counts that are present', () => {
    expect(takeTicketSuffix({ takes: 0, tickets: 0 })).toBe('');
    expect(takeTicketSuffix({ takes: 1, tickets: 0 })).toBe(' · 1 take');
    expect(takeTicketSuffix({ takes: 0, tickets: 2 })).toBe(' · 2 tickets');
    expect(takeTicketSuffix({ takes: 2, tickets: 1 })).toBe(' · 2 takes · 1 ticket');
  });
});

type Row = SlateDto['sports'][number]['leagues'][number]['games']['rows'][number];

function structuredRow(action: string) {
  return { legacy: false, action } as unknown as Row;
}

function legacyRow() {
  return { legacy: true, id: 'legacy-1', decisionText: 'Take Some Team -150' } as unknown as Row;
}

function leagueBoard(sport: string, league: string, over: { rows?: Row[]; tickets?: unknown[] } = {}) {
  return {
    label: sport,
    leagues: [{ label: league, games: { rows: over.rows ?? [], tickets: over.tickets ?? [] } }],
  } as unknown as SlateDto['sports'][number];
}

function smartSlate(list: SlateDto['sports'][number][]) {
  return { sports: list } as unknown as Pick<SlateDto, 'sports'>;
}
