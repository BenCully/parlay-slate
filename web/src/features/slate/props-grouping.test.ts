import { describe, expect, it } from 'vitest';
import type { RowDto } from '../../../../shared/contracts.js';
import { sortGroups } from './grouping';
import { groupPropRows, partitionPropGroups, propPlaceholderStats } from './props-grouping';

type StructuredRow = Extract<RowDto, { legacy: false }>;

function propRow(over: Partial<StructuredRow> = {}): StructuredRow {
  return {
    legacy: false,
    id: 'evt:player_points:alice:over',
    eventId: 'evt',
    market: 'prop',
    matchup: 'Alpha vs Beta',
    team: 'Alpha',
    opponent: 'Beta',
    player: 'Alice',
    side: 'Over',
    point: 10.5,
    kickoff: '2026-12-01T17:30:00Z',
    kickoffLabel: 'Mon Dec 1, 12:30 PM ET',
    book: 'fanduel',
    americanPrice: -110,
    priceText: '-110',
    implied: 0.52,
    action: 'pass',
    actionLabel: 'Pass 0.40',
    slip: 'Pass',
    comment: '',
    relevance: null,
    verdict: 'unsupported',
    confidence: 0.4,
    confidenceMeaning: 'verification-confidence',
    eligibility: '',
    evidenceHash: null,
    warning: null,
    ...over,
  };
}

/** A placeholder row exactly as the prop board paints one: no player, side, or point. */
function missingRow(over: Partial<StructuredRow> = {}): StructuredRow {
  const team = over.team ?? 'Alpha';
  return propRow({
    id: `${team}:Rebounds:missing`,
    matchup: team,
    opponent: '',
    player: null,
    side: null,
    point: null,
    book: null,
    americanPrice: null,
    priceText: null,
    implied: null,
    action: 'no-line',
    actionLabel: 'No line',
    verdict: null,
    confidence: null,
    confidenceMeaning: 'not-recorded',
    ...over,
    team,
  });
}

function legacyRow(over: Partial<Extract<RowDto, { legacy: true }>> = {}): RowDto {
  return {
    legacy: true,
    id: 'legacy-1',
    columns: [],
    cells: [],
    team: 'Alpha',
    player: 'Alice',
    dateText: null,
    lineText: null,
    marketText: null,
    decisionText: 'Pass',
    slipText: 'Pass',
    commentText: '',
    ...over,
  };
}

describe('groupPropRows', () => {
  it('joins priced and missing rows of one event into a single game group', () => {
    const groups = groupPropRows([
      propRow({ id: 'p1' }),
      missingRow({ id: 'Alpha:Rebounds:missing' }),
      missingRow({ id: 'Beta:Points:missing', team: 'Beta', opponent: '' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.key).toBe('evt');
    expect(groups[0]!.header).toBe(true);
    expect(groups[0]!.headerLabel).toBe('Alpha vs Beta');
    // Alpha's priced row clusters before its missing row; Beta follows.
    expect(groups[0]!.rows.map((row) => row.id)).toEqual(['p1', 'Alpha:Rebounds:missing', 'Beta:Points:missing']);
    expect(groups[0]!.headerRow!.id).toBe('p1');
  });

  it('clusters by team block, then player, with missing rows last in the team', () => {
    const groups = groupPropRows([
      propRow({ id: 'b2', team: 'Beta', player: 'Bob', matchup: 'Beta vs Alpha' }),
      propRow({ id: 'a1', player: 'Alice' }),
      propRow({ id: 'b1', team: 'Beta', player: 'Bree', matchup: 'Beta vs Alpha' }),
      propRow({ id: 'a2', player: 'Ava' }),
      propRow({ id: 'a1b', player: 'Alice', point: 5.5 }),
      missingRow({ id: 'Beta:Assists:missing', team: 'Beta' }),
      missingRow({ id: 'Alpha:Threes:missing' }),
      propRow({ id: 'b2b', team: 'Beta', player: 'Bob', point: 2.5, matchup: 'Beta vs Alpha' }),
    ]);
    expect(groups).toHaveLength(1);
    // Beta appeared first; Bob before Bree; Alice's rows stay together.
    expect(groups[0]!.rows.map((row) => row.id)).toEqual([
      'b2',
      'b2b',
      'b1',
      'Beta:Assists:missing',
      'a1',
      'a1b',
      'a2',
      'Alpha:Threes:missing',
    ]);
    expect(groups[0]!.headerLabel).toBe('Beta vs Alpha');
  });

  it('marks the first row of every team block as a subhead, first block included', () => {
    const groups = groupPropRows([
      propRow({ id: 'a1' }),
      propRow({ id: 'b1', team: 'Beta', player: 'Bob', matchup: 'Beta vs Alpha' }),
      propRow({ id: 'a2', player: 'Ava' }),
    ]);
    expect(groups[0]!.subheadBefore).toEqual({ a1: 'Alpha', b1: 'Beta' });
  });

  it('recovers both teams of a missing-only game for the header label', () => {
    const groups = groupPropRows([
      missingRow({ id: 'Gamma:Points:missing', team: 'Gamma', eventId: 'evt-2' }),
      missingRow({ id: 'Delta:Points:missing', team: 'Delta', eventId: 'evt-2', opponent: '' }),
      missingRow({ id: 'Gamma:Rebounds:missing', team: 'Gamma', eventId: 'evt-2' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.headerLabel).toBe('Gamma vs Delta');
    expect([...(groups[0]!.placeholderTeams ?? [])].sort()).toEqual(['Delta', 'Gamma']);
  });

  it('falls back to kickoff and team when the event id is empty', () => {
    const groups = groupPropRows([
      propRow({ id: 'a1', eventId: '' }),
      propRow({ id: 'b1', eventId: '', team: 'Beta', player: 'Bob', opponent: 'Alpha' }),
      propRow({ id: 'a2', eventId: '', player: 'Ava' }),
    ]);
    expect(groups.map((group) => group.key)).toEqual(['2026-12-01T17:30:00Z|Alpha', '2026-12-01T17:30:00Z|Beta']);
    expect(groups[0]!.rows.map((row) => row.id)).toEqual(['a1', 'a2']);
  });

  it('keeps legacy rows as headerless singletons in place', () => {
    const groups = groupPropRows([propRow({ id: 'p1' }), legacyRow(), propRow({ id: 'p2', player: 'Ava' })]);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.rows.map((row) => row.id)).toEqual(['p1', 'p2']);
    expect(groups[1]).toMatchObject({ key: 'legacy:legacy-1', header: false, headerRow: null });
    expect(groups[1]!.headerLabel).toBeUndefined();
    expect(groups[1]!.placeholderTeams).toBeUndefined();
  });

  it('groups nothing from no rows', () => {
    expect(groupPropRows([])).toEqual([]);
  });
});

describe('propPlaceholderStats', () => {
  it('reports an all-missing board as fully placeholder', () => {
    const stats = propPlaceholderStats([
      missingRow({ id: 'Gamma:Points:missing', team: 'Gamma', eventId: 'e2' }),
      missingRow({ id: 'Delta:Points:missing', team: 'Delta', eventId: 'e2', opponent: '' }),
    ]);
    expect(stats).toEqual({ priced: 0, missing: 2, missingTeams: ['Gamma', 'Delta'] });
  });

  it('counts a majority-missing board and names only zero-priced teams', () => {
    const stats = propPlaceholderStats([
      propRow({ id: 'p1' }),
      missingRow({ id: 'Alpha:Rebounds:missing' }),
      missingRow({ id: 'Beta:Points:missing', team: 'Beta', eventId: 'evt', opponent: '' }),
    ]);
    // 2 of 3 rows are missing, so the collapse trigger (>= 0.5) fires; the
    // priced Alpha block is not a placeholder block, only Beta is.
    expect(stats.priced).toBe(1);
    expect(stats.missing).toBe(2);
    expect(stats.missingTeams).toEqual(['Beta']);
  });

  it('counts a mostly priced board below the collapse trigger', () => {
    const stats = propPlaceholderStats([
      propRow({ id: 'p1' }),
      propRow({ id: 'p2', player: 'Ava' }),
      propRow({ id: 'p3', team: 'Beta', player: 'Bob', matchup: 'Beta vs Alpha' }),
      missingRow({ id: 'Alpha:Rebounds:missing' }),
    ]);
    // 1 of 4 rows missing: under 0.5, so no collapse, and no team block is
    // placeholder-only because Alpha also has priced rows.
    expect(stats).toEqual({ priced: 3, missing: 1, missingTeams: [] });
  });

  it('counts nothing from no rows', () => {
    expect(propPlaceholderStats([])).toEqual({ priced: 0, missing: 0, missingTeams: [] });
  });
});

describe('partitionPropGroups', () => {
  it('drops a fully missing game and keeps missing rows inside a priced block', () => {
    const groups = groupPropRows([
      propRow({ id: 'p1' }),
      missingRow({ id: 'Alpha:Rebounds:missing' }),
      missingRow({ id: 'Gamma:Points:missing', team: 'Gamma', eventId: 'e2' }),
      missingRow({ id: 'Delta:Points:missing', team: 'Delta', eventId: 'e2', opponent: '' }),
    ]);
    const partitioned = partitionPropGroups(groups);
    expect(partitioned.hiddenRows).toBe(2);
    expect(partitioned.hiddenTeamBlocks).toBe(2);
    expect(partitioned.groups.map((group) => group.key)).toEqual(['evt']);
    expect(partitioned.groups[0]!.rows.map((row) => row.id)).toEqual(['p1', 'Alpha:Rebounds:missing']);
  });

  it('hides only the placeholder team of a partly priced game, keeping its header', () => {
    const groups = groupPropRows([
      propRow({ id: 'p1' }),
      missingRow({ id: 'Beta:Points:missing', team: 'Beta', opponent: '' }),
    ]);
    const partitioned = partitionPropGroups(groups);
    expect(partitioned.hiddenRows).toBe(1);
    expect(partitioned.hiddenTeamBlocks).toBe(1);
    expect(partitioned.groups).toHaveLength(1);
    expect(partitioned.groups[0]!.headerLabel).toBe('Alpha vs Beta');
    expect(partitioned.groups[0]!.rows.map((row) => row.id)).toEqual(['p1']);
    expect(partitioned.groups[0]!.placeholderTeams).toBeUndefined();
  });

  it('never hides legacy singletons', () => {
    const groups = groupPropRows([legacyRow(), missingRow({})]);
    const partitioned = partitionPropGroups(groups);
    expect(partitioned.hiddenRows).toBe(1);
    expect(partitioned.groups.map((group) => group.key)).toEqual(['legacy:legacy-1']);
  });

  it('keys a partly hidden game by its priced block when partitioned before sorting', () => {
    const groups = groupPropRows([
      // Game A: placeholder Alpha block first, priced Beta block (implied .9) second.
      missingRow({ id: 'Alpha:Points:missing', team: 'Alpha', eventId: 'evt-a' }),
      propRow({
        id: 'a-priced',
        eventId: 'evt-a',
        team: 'Beta',
        player: 'Bob',
        opponent: 'Alpha',
        matchup: 'Beta vs Alpha',
        implied: 0.9,
      }),
      // Game B: priced .6.
      propRow({
        id: 'b-priced',
        eventId: 'evt-b',
        team: 'Gamma',
        player: 'Gus',
        opponent: 'Delta',
        matchup: 'Gamma vs Delta',
        implied: 0.6,
      }),
    ]);
    const partitioned = partitionPropGroups(groups);
    expect(partitioned.groups.map((group) => group.key)).toEqual(['evt-a', 'evt-b']);
    // Partition first, then sort: A's key is its priced .9 row, so A leads.
    const sorted = sortGroups(partitioned.groups, 'implied');
    expect(sorted.map((group) => group.key)).toEqual(['evt-a', 'evt-b']);
  });
});
