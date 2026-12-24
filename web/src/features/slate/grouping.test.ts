import { describe, expect, it } from 'vitest';
import type { RowDto } from '../../../../shared/contracts.js';
import { groupKey, groupRows, type SlateGroup, sortGroups } from './grouping';

type StructuredRow = Extract<RowDto, { legacy: false }>;

function srow(over: Partial<StructuredRow> = {}): StructuredRow {
  return {
    legacy: false,
    id: 'r1',
    eventId: 'e1',
    market: 'moneyline',
    matchup: 'Arsenal @ Chelsea',
    team: 'Arsenal',
    opponent: 'Chelsea',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-01T17:30:00Z',
    kickoffLabel: 'Mon Dec 1, 12:30 PM ET',
    book: 'fanduel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'take',
    actionLabel: 'Take',
    slip: 'Take Arsenal -150',
    comment: '',
    relevance: 0.9,
    verdict: 'supported',
    confidence: 0.9,
    confidenceMeaning: 'verification-confidence',
    eligibility: '',
    evidenceHash: null,
    warning: null,
    ...over,
  };
}

function lrow(over: Partial<Extract<RowDto, { legacy: true }>> = {}): RowDto {
  return {
    legacy: true,
    id: 'legacy-1',
    columns: [],
    cells: [],
    team: 'Arsenal',
    player: null,
    dateText: 'Mon Dec 1',
    lineText: '-150',
    marketText: 'moneyline',
    decisionText: 'Take Arsenal -150',
    slipText: 'Take Arsenal -150',
    commentText: '',
    ...over,
  };
}

describe('groupKey', () => {
  it('uses the event id for a structured row', () => {
    expect(groupKey(srow(), 'Soccer')).toBe('e1');
  });

  it('falls back to matchup, kickoff, and team when the event id is empty', () => {
    const row = srow({ eventId: '' });
    expect(groupKey(row, 'Soccer')).toBe('Arsenal @ Chelsea|2026-12-01T17:30:00Z|Arsenal');
  });

  it('keys a Formula 1 row by kickoff and opponent race', () => {
    const row = srow({ eventId: 'drv-1', team: 'Verstappen', opponent: 'Las Vegas Grand Prix' });
    expect(groupKey(row, 'Formula 1')).toBe('2026-12-01T17:30:00Z|Las Vegas Grand Prix');
  });
});

describe('groupRows', () => {
  it('groups one matchup in moneyline, spread, total order', () => {
    const total = srow({ id: 'r-total', market: 'total', side: 'Over', point: 47.5 });
    const moneyline = srow({ id: 'r-ml' });
    const spread = srow({ id: 'r-spread', market: 'spread', team: 'Chelsea', point: 1.5 });
    const groups = groupRows([total, moneyline, spread], 'Soccer');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.key).toBe('e1');
    expect(groups[0]!.header).toBe(true);
    expect(groups[0]!.rows.map((row) => row.id)).toEqual(['r-ml', 'r-spread', 'r-total']);
    expect(groups[0]!.headerRow?.id).toBe('r-ml');
  });

  it('keeps input order inside the same market', () => {
    const first = srow({ id: 'r-a', market: 'total', side: 'Over', point: 47.5 });
    const second = srow({ id: 'r-b', market: 'total', side: 'Under', point: 47.5 });
    const groups = groupRows([first, second], 'Soccer');
    expect(groups[0]!.rows.map((row) => row.id)).toEqual(['r-a', 'r-b']);
  });

  it('groups Formula 1 drivers of one race together across event ids', () => {
    const verstappen = srow({
      id: 'f1',
      eventId: 'drv-1',
      team: 'Verstappen',
      opponent: 'Las Vegas Grand Prix',
    });
    const norris = srow({
      id: 'f2',
      eventId: 'drv-2',
      team: 'Norris',
      opponent: 'Las Vegas Grand Prix',
    });
    const other = srow({
      id: 'f3',
      eventId: 'drv-3',
      team: 'Leclerc',
      opponent: 'Qatar Grand Prix',
    });
    const groups = groupRows([verstappen, norris, other], 'Formula 1');
    expect(groups).toHaveLength(2);
    expect(groups[0]!.rows.map((row) => row.id)).toEqual(['f1', 'f2']);
    expect((groups[0]!.headerRow as StructuredRow).opponent).toBe('Las Vegas Grand Prix');
    expect(groups[1]!.rows.map((row) => row.id)).toEqual(['f3']);
  });

  it('leaves legacy rows as headerless singletons', () => {
    const groups = groupRows([lrow(), lrow({ id: 'legacy-2', team: 'Chelsea' })], 'Soccer');
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(group.header).toBe(false);
      expect(group.headerRow).toBeNull();
      expect(group.rows).toHaveLength(1);
    }
  });

  it('keeps first-appearance order across groups', () => {
    const b = srow({ id: 'r-b', eventId: 'e2', team: 'Liverpool' });
    const a = srow({ id: 'r-a', eventId: 'e1' });
    const bSpread = srow({
      id: 'r-b2',
      eventId: 'e2',
      market: 'spread',
      team: 'Liverpool',
      point: -1.5,
    });
    const groups = groupRows([b, a, bSpread], 'Soccer');
    expect(groups.map((group) => group.key)).toEqual(['e2', 'e1']);
  });
});

describe('sortGroups', () => {
  const keys = (groups: SlateGroup[]) => groups.map((group) => group.key);

  it('sorts by kickoff ascending by default', () => {
    const late = groupRows([srow({ id: 'late', eventId: 'e-late', kickoff: '2026-12-02T17:30:00Z' })], 'Soccer');
    const early = groupRows([srow({ id: 'early', eventId: 'e-early' })], 'Soccer');
    expect(keys(sortGroups([...late, ...early]))).toEqual(['e-early', 'e-late']);
    expect(keys(sortGroups([...late, ...early], 'kickoff'))).toEqual(['e-early', 'e-late']);
  });

  it('sorts by implied descending on the moneyline row metric', () => {
    const lowMl = srow({ id: 'a-ml', eventId: 'e-a', implied: 0.55 });
    const aSpread = srow({
      id: 'a-sp',
      eventId: 'e-a',
      market: 'spread',
      implied: 0.95,
      point: -1.5,
    });
    const highMl = srow({ id: 'b-ml', eventId: 'e-b', implied: 0.7 });
    const groups = groupRows([lowMl, aSpread, highMl], 'Soccer');
    // The spread price does not carry the group; the moneyline 0.55 does.
    expect(keys(sortGroups(groups, 'implied'))).toEqual(['e-b', 'e-a']);
  });

  it('falls back to the first row when a group has no moneyline', () => {
    const spreadOnly = groupRows(
      [srow({ id: 'a-sp', eventId: 'e-a', market: 'spread', implied: 0.9, point: -1.5 })],
      'Soccer',
    );
    const moneyline = groupRows([srow({ id: 'b-ml', eventId: 'e-b', implied: 0.6 })], 'Soccer');
    expect(keys(sortGroups([...moneyline, ...spreadOnly], 'implied'))).toEqual(['e-a', 'e-b']);
  });

  it('puts null metrics last, in input order', () => {
    const groups = groupRows(
      [
        srow({ id: 'n1', eventId: 'e-n1', relevance: null }),
        srow({ id: 'v', eventId: 'e-v', relevance: 0.7 }),
        srow({ id: 'n2', eventId: 'e-n2', relevance: null }),
      ],
      'Soccer',
    );
    expect(keys(sortGroups(groups, 'relevance'))).toEqual(['e-v', 'e-n1', 'e-n2']);
  });

  it('sorts confidence by chosen probability over confidence', () => {
    const groups = groupRows(
      [
        srow({ id: 'a', eventId: 'e-a', confidence: 0.8, chosenProbability: undefined }),
        srow({ id: 'b', eventId: 'e-b', confidence: 0.5, chosenProbability: 0.95 }),
      ],
      'Soccer',
    );
    expect(keys(sortGroups(groups, 'confidence'))).toEqual(['e-b', 'e-a']);
  });

  it('keeps legacy singletons last and in board order on a mixed board', () => {
    const structured = groupRows(
      [srow({ id: 's2', eventId: 'e2', kickoff: '2026-12-02T17:30:00Z' }), srow({ id: 's1', eventId: 'e1' })],
      'Soccer',
    );
    const legacy = { key: 'legacy:legacy-1', header: false, headerRow: null, rows: [lrow()] };
    const mixed = [...structured, legacy as SlateGroup];
    expect(sortGroups(mixed, 'kickoff').map((group) => group.key)).toEqual(['e1', 'e2', 'legacy:legacy-1']);
    expect(sortGroups(mixed, 'implied').map((group) => group.key)).toEqual(['e2', 'e1', 'legacy:legacy-1']);
  });

  it('is stable when metrics tie', () => {
    const groups = groupRows(
      [
        srow({ id: 'a', eventId: 'e-a', implied: 0.6 }),
        srow({ id: 'b', eventId: 'e-b', implied: 0.6 }),
        srow({ id: 'c', eventId: 'e-c', implied: 0.6 }),
      ],
      'Soccer',
    );
    expect(keys(sortGroups(groups, 'implied'))).toEqual(['e-a', 'e-b', 'e-c']);
  });
});
