import type { RowDto } from '../../../../shared/contracts.js';

export const GROUP_SORTS = ['kickoff', 'implied', 'relevance', 'confidence'] as const;
export type GroupSort = (typeof GROUP_SORTS)[number];

export const MARKET_FACETS = ['moneyline', 'spread', 'total'] as const;
export type MarketFacet = (typeof MARKET_FACETS)[number];

export type SlateGroup = {
  key: string;
  /** False only for legacy singletons, which render with no group header. */
  header: boolean;
  /** First row after within-group ordering; null on legacy singletons. */
  headerRow: RowDto | null;
  rows: RowDto[];
  /** Props only: distinct team shorts in appearance order, joined with ` vs `. */
  headerLabel?: string;
  /** Props only: row id to team label for the first row of each team block. */
  subheadBefore?: Readonly<Record<string, string>>;
  /**
   * Props only: team labels whose (game, team) block holds zero priced rows.
   * The placeholder collapse hides those blocks; priced blocks stay whole.
   * Games groups omit this.
   */
  placeholderTeams?: ReadonlySet<string>;
};

type StructuredRow = Extract<RowDto, { legacy: false }>;

const MARKET_RANK: Record<string, number> = { moneyline: 0, spread: 1, total: 2 };

/**
 * The matchup a row belongs to. Formula 1 groups one race's drivers by
 * kickoff and opponent, since each driver row carries its own event. A
 * structured row with no event id falls back to matchup, kickoff, and team.
 * Legacy rows never share: each is its own group.
 */
export function groupKey(row: RowDto, sport: string): string {
  if (row.legacy) return `legacy:${row.id}`;
  if (sport === 'Formula 1') return `${row.kickoff}|${row.opponent}`;
  if (row.eventId) return row.eventId;
  return `${row.matchup}|${row.kickoff}|${row.team}`;
}

/**
 * Groups in first-appearance order. Within a group the order is fixed:
 * moneyline, spread, total, then anything else in input order.
 */
export function groupRows(rows: readonly RowDto[], sport: string): SlateGroup[] {
  const groups: SlateGroup[] = [];
  const byKey = new Map<string, SlateGroup>();
  for (const row of rows) {
    if (row.legacy) {
      groups.push({ key: groupKey(row, sport), header: false, headerRow: null, rows: [row] });
      continue;
    }
    const key = groupKey(row, sport);
    let group = byKey.get(key);
    if (!group) {
      group = { key, header: true, headerRow: null, rows: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  for (const group of groups) {
    if (!group.header) continue;
    group.rows = group.rows
      .map((row, index) => ({ row, index }))
      .sort((a, b) => marketRank(a.row) - marketRank(b.row) || a.index - b.index)
      .map((entry) => entry.row);
    group.headerRow = group.rows[0] ?? null;
  }
  return groups;
}

function marketRank(row: RowDto): number {
  if (row.legacy) return 3;
  return MARKET_RANK[row.market] ?? 3;
}

/**
 * Orders groups by the moneyline row's metric, else the first row's.
 * Kickoff ascends; the rest descend. Null keys stay last in input order,
 * which keeps legacy singletons in board order under every sort. Legacy
 * rows carry no structured kickoff/metric to sort by, so on a mixed board
 * they always trail the structured groups, even under kickoff order; this
 * is pinned by grouping.test.ts ("keeps legacy singletons last").
 */
export function sortGroups(groups: readonly SlateGroup[], sort: GroupSort = 'kickoff'): SlateGroup[] {
  return groups
    .map((group, index) => ({ group, index, key: groupSortKey(group, sort) }))
    .sort((a, b) => {
      if (a.key == null && b.key == null) return a.index - b.index;
      if (a.key == null) return 1;
      if (b.key == null) return -1;
      const cmp =
        typeof a.key === 'string' || typeof b.key === 'string'
          ? String(a.key) < String(b.key)
            ? -1
            : String(a.key) > String(b.key)
              ? 1
              : 0
          : a.key - b.key;
      if (cmp === 0) return a.index - b.index;
      return sort === 'kickoff' ? cmp : -cmp;
    })
    .map((entry) => entry.group);
}

function groupSortKey(group: SlateGroup, sort: GroupSort): string | number | null {
  if (!group.header) return null;
  const lead =
    group.rows.find((row): row is StructuredRow => !row.legacy && row.market === 'moneyline') ??
    group.rows.find((row): row is StructuredRow => !row.legacy);
  if (!lead) return null;
  switch (sort) {
    case 'implied':
      return lead.implied;
    case 'relevance':
      return lead.relevance;
    case 'confidence':
      return lead.chosenProbability ?? lead.confidence;
    case 'kickoff':
    default:
      return lead.kickoff || null;
  }
}
