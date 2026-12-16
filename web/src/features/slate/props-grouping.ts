import type { RowDto } from '../../../../shared/contracts.js';
import { isPlaceholderProp } from '../format';
import type { SlateGroup } from './grouping';

type StructuredRow = Extract<RowDto, { legacy: false }>;

function propGroupKey(row: StructuredRow): string {
  return row.eventId ? row.eventId : `${row.kickoff}|${row.team}`;
}

/**
 * One game's prop rows, ordered for the board: team blocks in
 * first-appearance order; inside a team, player clusters in
 * first-appearance order with missing (playerless) rows last in input
 * order; rows inside a cluster keep input order.
 */
function orderPropRows(rows: readonly StructuredRow[]): StructuredRow[] {
  const teamBlocks = new Map<string, StructuredRow[]>();
  for (const row of rows) {
    const block = teamBlocks.get(row.team) ?? [];
    block.push(row);
    teamBlocks.set(row.team, block);
  }
  const ordered: StructuredRow[] = [];
  for (const block of teamBlocks.values()) {
    const byPlayer = new Map<string, StructuredRow[]>();
    const missing: StructuredRow[] = [];
    for (const row of block) {
      if (!row.player) {
        missing.push(row);
        continue;
      }
      const cluster = byPlayer.get(row.player) ?? [];
      cluster.push(row);
      byPlayer.set(row.player, cluster);
    }
    for (const cluster of byPlayer.values()) ordered.push(...cluster);
    ordered.push(...missing);
  }
  return ordered;
}

/**
 * Groups prop rows by game. Structured rows join on `eventId` (an empty
 * event id falls back to kickoff and team), so priced and missing rows of
 * one game share a group. Legacy rows stay headerless singletons.
 * Each structured group carries a `headerLabel` of its distinct teams,
 * a `subheadBefore` entry for the first row of every team block, and
 * `placeholderTeams` naming the team blocks with zero priced rows.
 */
export function groupPropRows(rows: readonly RowDto[]): SlateGroup[] {
  const groups: SlateGroup[] = [];
  const byKey = new Map<string, SlateGroup>();
  for (const row of rows) {
    if (row.legacy) {
      groups.push({ key: `legacy:${row.id}`, header: false, headerRow: null, rows: [row] });
      continue;
    }
    const key = propGroupKey(row);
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
    const structured = group.rows.filter((row): row is StructuredRow => !row.legacy);
    const teams: string[] = [];
    for (const row of structured) {
      if (row.team && !teams.includes(row.team)) teams.push(row.team);
    }
    group.headerLabel = teams.join(' vs ');
    group.rows = orderPropRows(structured);
    group.headerRow = group.rows[0] ?? null;
    const subheadBefore: Record<string, string> = {};
    const blocks = new Map<string, StructuredRow[]>();
    let previousTeam: string | null = null;
    for (const row of group.rows) {
      if (row.legacy) continue;
      if (row.team !== previousTeam) subheadBefore[row.id] = row.team;
      previousTeam = row.team;
      const block = blocks.get(row.team) ?? [];
      block.push(row);
      blocks.set(row.team, block);
    }
    group.subheadBefore = subheadBefore;
    const placeholderTeams = new Set<string>();
    for (const [team, block] of blocks) {
      if (block.every((row) => isPlaceholderProp(row))) placeholderTeams.add(team);
    }
    if (placeholderTeams.size) group.placeholderTeams = placeholderTeams;
  }
  return groups;
}

export type PropPlaceholderStats = {
  priced: number;
  missing: number;
  /** Distinct team labels with a (game, team) block holding zero priced rows. */
  missingTeams: string[];
};

/**
 * Priced and placeholder counts over a props board, plus the teams whose
 * block the collapse would hide. Legacy rows count as priced (they are
 * never placeholders) and never name a missing team.
 */
export function propPlaceholderStats(rows: readonly RowDto[]): PropPlaceholderStats {
  return propStatsFromGroups(rows, groupPropRows(rows));
}

/** The same counts, taken from groups the caller already built for the same rows. */
export function propStatsFromGroups(rows: readonly RowDto[], groups: readonly SlateGroup[]): PropPlaceholderStats {
  let priced = 0;
  let missing = 0;
  for (const row of rows) {
    if (isPlaceholderProp(row)) missing += 1;
    else priced += 1;
  }
  const missingTeams: string[] = [];
  for (const group of groups) {
    for (const team of group.placeholderTeams ?? []) {
      if (team && !missingTeams.includes(team)) missingTeams.push(team);
    }
  }
  return { priced, missing, missingTeams };
}

export type PropPartition = {
  groups: SlateGroup[];
  /** Rows removed with the placeholder blocks. */
  hiddenRows: number;
  /** (game, team) blocks removed. */
  hiddenTeamBlocks: number;
};

/**
 * Drops placeholder team blocks from prop groups. Priced blocks stay whole,
 * missing rows included. A group left with no rows drops out; a group that
 * keeps rows keeps its full header label, since the header names the
 * matchup. Legacy singletons never hide. Returned groups have their
 * `placeholderTeams` consumed.
 */
export function partitionPropGroups(groups: readonly SlateGroup[]): PropPartition {
  const visible: SlateGroup[] = [];
  let hiddenRows = 0;
  let hiddenTeamBlocks = 0;
  for (const group of groups) {
    if (!group.header || !group.placeholderTeams?.size) {
      visible.push(group);
      continue;
    }
    const hidden = group.placeholderTeams;
    const kept = group.rows.filter((row) => row.legacy || !hidden.has(row.team));
    hiddenRows += group.rows.length - kept.length;
    hiddenTeamBlocks += hidden.size;
    if (!kept.length) continue;
    visible.push({ ...group, rows: kept, headerRow: kept[0] ?? null, placeholderTeams: undefined });
  }
  return { groups: visible, hiddenRows, hiddenTeamBlocks };
}
