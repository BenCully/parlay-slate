// Side-by-side decisions from two saved slates. No network calls.
import { decisionKeyOf } from '../shared/legacy.js';
import { presentScreen, renderTable, wrapParagraph, type ScreenPage } from './table.js';
import { rowsHaveDate, savedOddsDate, savedOddsLabel, sportsOf, type SavedBoard, type SavedLeague, type SavedSlate, type SavedSport } from './screen.js';

const sportShort: Record<string, string> = {
  Football: 'FB',
  Soccer: 'Soc',
  Hockey: 'Hockey',
  Basketball: 'Bask',
  Baseball: 'Base',
  'Formula 1': 'F1',
};

const gameHeaders = ['Team', 'Price', 'Market', 'jev', 'tail-jev', 'Agree', 'Slips'];
const gameHeadersDated = ['Team', 'Date', 'Price', 'Market', 'jev', 'tail-jev', 'Agree', 'Slips'];
const propHeaders = ['Team', 'Player', 'Line', 'jev', 'tail-jev', 'Agree', 'Slips'];
const propHeadersDated = ['Team', 'Date', 'Player', 'Line', 'jev', 'tail-jev', 'Agree', 'Slips'];
const ticketHeaders = ['Hit', 'Payout', 'Ticket', 'Models', 'Agree'];
const gameAligns = ['left', 'right', 'right', 'left', 'left', 'left', 'left'] as const;
const gameAlignsDated = ['left', 'left', 'right', 'right', 'left', 'left', 'left', 'left'] as const;
const propAligns = ['left', 'left', 'left', 'left', 'left', 'left', 'left'] as const;
const propAlignsDated = ['left', 'left', 'left', 'left', 'left', 'left', 'left', 'left'] as const;

function readRow(row: string[] | undefined) {
  if (!row) return { team: '', date: '', cells: [] as string[] };
  if (row.length >= 7) return { team: row[0] ?? '', date: row[1] ?? '', cells: row.slice(2) };
  return { team: row[0] ?? '', date: '', cells: row.slice(1) };
}

function slipCell(left?: string, right?: string) {
  if (!left && !right) return '';
  if (left === right) return left ?? '';
  return `jev ${left || '—'} · tail-jev ${right || '—'}`;
}

const agreedLabel = '🤝 Agreed';
const disagreedLabel = '❌ Disagreed';

function agreeCell(left?: string, right?: string) {
  const jev = left?.trim() ?? '';
  const tail = right?.trim() ?? '';
  if (jev && jev === tail) return agreedLabel;
  return disagreedLabel;
}

function agreeSentence(agreed: number, disagreed: number) {
  return `${agreed} 🤝 agreed, ${disagreed} ❌ disagreed.`;
}

/** Shared keys for one board's flat rows (R14). The decisions array zips with
 *  the flat text rows one to one — the boards build both from the same ordered
 *  list — so each row can carry the same `decisionKeyOf` identity the API
 *  compare joins on. Null keys fall back to the text key. */
function boardKeys(board: SavedBoard | undefined): { groupKeys: string[]; rowKeys: (string | null)[][] } | null {
  const groups = board?.groups ?? [];
  const decisions = board?.decisions;
  const flatCount = groups.reduce((sum, group) => sum + group.length, 0);
  if (!decisions || decisions.length !== flatCount) return null;
  const groupKeys: string[] = [];
  const rowKeys: (string | null)[][] = [];
  let index = 0;
  for (const group of groups) {
    const first = index;
    const keys = group.map((row) => {
      const decision = decisions[index++];
      return decision ? decisionKeyOf(decision) : null;
    });
    rowKeys.push(keys);
    const event = decisions[first]?.eventId;
    groupKeys.push(event ? `event:${event}` : (group[0]?.[0]?.trim() || 'row'));
  }
  return { groupKeys, rowKeys };
}

/** Ticket keys from the saved legs (R14): a ticket meets its partner by its
 *  set of leg event ids, not by the printed slip text, so reordering or a
 *  different price still joins. */
function ticketKeys(board: SavedBoard | undefined): (string | null)[] | null {
  const tickets = board?.tickets;
  const groups = board?.ticketGroups;
  if (!tickets || !groups || tickets.length !== groups.length) return null;
  return tickets.map((ticket) => {
    const ids = ticket.legs.map((leg) => leg.eventId ?? `team:${leg.team}`).sort();
    return ids.length ? `ticket:${ids.join('|')}` : null;
  });
}

/** Shared keys are used only when both boards can produce them: a save
 *  without decisions keeps the text-key alignment on both sides, so a
 *  structured save beside a legacy save still lines up by team (R14). */
function sharedKeys(left: SavedBoard | undefined, right: SavedBoard | undefined) {
  const a = boardKeys(left);
  const b = boardKeys(right);
  return a && b ? { left: a, right: b } : { left: null, right: null };
}

function ticketShared(left: SavedBoard | undefined, right: SavedBoard | undefined) {
  const a = ticketKeys(left);
  const b = ticketKeys(right);
  return a && b ? { groupKeys: a, rowKeys: [] as (string | null)[][] } : null;
}

function keyedGroups(groups: string[][][], shared: { groupKeys: (string | null)[]; rowKeys: (string | null)[][] } | null) {
  const counts = new Map<string, number>();
  const out = new Map<string, { rows: string[][]; rowKeys: (string | null)[] }>();
  const order: string[] = [];
  groups.forEach((group, index) => {
    const base = shared?.groupKeys[index] || group[0]?.[0]?.trim() || 'row';
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    const key = seen ? `${base}#${seen}` : base;
    order.push(key);
    out.set(key, { rows: group, rowKeys: shared?.rowKeys[index] ?? [] });
  });
  return { order, out };
}

function keyedRows(entries: { rows: string[][]; rowKeys: (string | null)[] }, keyOf: (row: string[]) => string) {
  const counts = new Map<string, number>();
  const out = new Map<string, string[]>();
  const order: string[] = [];
  entries.rows.forEach((row, index) => {
    const base = entries.rowKeys[index] || keyOf(row);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    const key = seen ? `${base}#${seen}` : base;
    order.push(key);
    out.set(key, row);
  });
  return { order, out };
}

function alignGroups(
  left: string[][][],
  right: string[][][],
  leftKeys: { groupKeys: (string | null)[]; rowKeys: (string | null)[][] } | null,
  rightKeys: { groupKeys: (string | null)[]; rowKeys: (string | null)[][] } | null,
  rowKey: (row: string[]) => string,
  join: (left?: string[], right?: string[]) => string[],
) {
  const a = keyedGroups(left, leftKeys);
  const b = keyedGroups(right, rightKeys);
  const keys = [...a.order];
  for (const key of b.order) if (!a.out.has(key)) keys.push(key);
  return keys.map((key) => {
    const leftRows = keyedRows(a.out.get(key) ?? { rows: [], rowKeys: [] }, rowKey);
    const rightRows = keyedRows(b.out.get(key) ?? { rows: [], rowKeys: [] }, rowKey);
    const rowKeys = [...leftRows.order];
    for (const rowKeyName of rightRows.order) if (!leftRows.out.has(rowKeyName)) rowKeys.push(rowKeyName);
    return rowKeys.map((rowKeyName) => join(leftRows.out.get(rowKeyName), rightRows.out.get(rowKeyName)));
  });
}

function gameRowKey(row: string[]) {
  const name = row[0]?.trim() ?? '';
  if (name === 'Over' || name === 'Under') return 'total';
  return name;
}

function propRowKey(row: string[]) {
  const read = readRow(row);
  const line = read.cells[1] ?? '';
  const label = line.split(/\s+(?:over|under)\s+/i)[0]?.replace(/\s+[+-]?\d.*$/, '') ?? line;
  return `${read.team}|${read.cells[0] ?? ''}|${label}`;
}

function gameJoin(left?: string[], right?: string[], withDate = false) {
  const a = readRow(left);
  const b = readRow(right);
  // A cell the two saves read differently shows both values (R14): a moved
  // price or line is not silently taken from one side.
  const both = (aCell?: string, bCell?: string) => {
    if (aCell && bCell && aCell !== bCell) return `${aCell} / ${bCell}`;
    return aCell || bCell || '';
  };
  return [
    a.team || b.team,
    ...(withDate ? [a.date || b.date] : []),
    both(a.cells[0], b.cells[0]),
    both(a.cells[1], b.cells[1]),
    a.cells[2] ?? '—',
    b.cells[2] ?? '—',
    // Agreement reads the decision cell, not the slip text (R14): a moved
    // price prints a different slip for the same call.
    agreeCell(a.cells[2], b.cells[2]),
    slipCell(a.cells[3], b.cells[3]),
  ];
}

function ticketJoin(left?: string[], right?: string[]) {
  const where = left && right ? 'both' : left ? 'jev only' : 'tail-jev only';
  return [
    left?.[0] || right?.[0] || '',
    left?.[1] || right?.[1] || '',
    left?.[2] || right?.[2] || '',
    where,
    left && right ? agreedLabel : disagreedLabel,
  ];
}

function agreeCounts(groups: string[][][], agreeIndex: number) {
  let agreed = 0;
  let disagreed = 0;
  for (const group of groups) {
    for (const row of group) {
      if (row[agreeIndex] === agreedLabel) agreed += 1;
      else if (row[agreeIndex] === disagreedLabel) disagreed += 1;
    }
  }
  return { agreed, disagreed };
}

function stamp(saved: SavedSlate, name: string) {
  const odds = saved.oddsDay ? `, odds saved ${saved.oddsDay}` : '';
  return `${name} ${saved.savedAt}${odds}`;
}

function notes(left: SavedBoard | undefined, right: SavedBoard | undefined, width: number) {
  if (!left?.note && !right?.note) return [];
  if (left?.note === right?.note) return ['', ...wrapParagraph(left?.note ?? '', width)];
  const lines: string[] = [];
  if (left?.note) lines.push('', ...wrapParagraph(`jev: ${left.note}`, width));
  if (right?.note) lines.push('', ...wrapParagraph(`tail-jev: ${right.note}`, width));
  return lines;
}

function renderGames(left: SavedBoard | undefined, right: SavedBoard | undefined, jev: SavedSlate, tail: SavedSlate, width: number) {
  const dated = rowsHaveDate(left?.groups ?? []) || rowsHaveDate(right?.groups ?? []);
  const shared = sharedKeys(left, right);
  const groups = alignGroups(left?.groups ?? [], right?.groups ?? [], shared.left, shared.right, gameRowKey, (a, b) => gameJoin(a, b, dated));
  const ticketSides = { left: ticketShared(left, right), right: ticketShared(left, right) };
  // Each ticket group holds exactly one row, so the row key is constant: the
  // group's shared leg-event-id key does the matching (R14).
  const tickets = alignGroups(left?.ticketGroups ?? [], right?.ticketGroups ?? [], ticketSides.left, ticketSides.right, () => 'ticket', ticketJoin);
  const calls = agreeCounts(groups, dated ? 6 : 5);
  const lines = [
    ...wrapParagraph(left?.title || right?.title || 'Games', width),
    '',
    ...wrapParagraph(`${stamp(jev, 'jev')} · ${stamp(tail, 'tail-jev')}. ${agreeSentence(calls.agreed, calls.disagreed)}`, width),
    '',
  ];
  if (groups.length) lines.push(...renderTable(dated ? gameHeadersDated : gameHeaders, groups, [...(dated ? gameAlignsDated : gameAligns)], width));
  lines.push(...notes(left, right, width));
  if (tickets.length) {
    lines.push('', ...renderTable(ticketHeaders, tickets, ['right', 'right', 'left', 'left', 'left'], width));
  }
  return lines;
}

function renderProps(left: SavedBoard | undefined, right: SavedBoard | undefined, width: number) {
  const dated = rowsHaveDate(left?.groups ?? []) || rowsHaveDate(right?.groups ?? []);
  const shared = sharedKeys(left, right);
  const groups = alignGroups(left?.groups ?? [], right?.groups ?? [], shared.left, shared.right, propRowKey, (a, b) => gameJoin(a, b, dated));
  const calls = agreeCounts(groups, dated ? 6 : 5);
  const title = left?.title || right?.title || 'Player props';
  const lines = [
    ...wrapParagraph(title, width),
    '',
    ...wrapParagraph(agreeSentence(calls.agreed, calls.disagreed), width),
    '',
  ];
  if (groups.length) lines.push(...renderTable(dated ? propHeadersDated : propHeaders, groups, [...(dated ? propAlignsDated : propAligns)], width));
  lines.push(...notes(left, right, width));
  return lines;
}

function leaguePages(left: SavedLeague | undefined, right: SavedLeague | undefined, jev: SavedSlate, tail: SavedSlate): ScreenPage {
  const label = left?.label ?? right?.label ?? 'League';
  return {
    label,
    short: left?.short ?? right?.short,
    children: [
      { label: 'Games', render: (width) => renderGames(left?.games, right?.games, jev, tail, width) },
      { label: 'Props', render: (width) => renderProps(left?.props, right?.props, width) },
    ],
  };
}

function boardPages(left: SavedSport | undefined, right: SavedSport | undefined, jev: SavedSlate, tail: SavedSlate): ScreenPage[] {
  return [
    { label: 'Games', render: (width) => renderGames(left?.games, right?.games, jev, tail, width) },
    { label: 'Props', render: (width) => renderProps(left?.props, right?.props, width) },
  ];
}

function ordered<T extends { label: string }>(left: T[] | undefined, right: T[] | undefined) {
  const labels: string[] = [];
  for (const item of left ?? []) if (!labels.includes(item.label)) labels.push(item.label);
  for (const item of right ?? []) if (!labels.includes(item.label)) labels.push(item.label);
  const leftBy = new Map((left ?? []).map((item) => [item.label, item]));
  const rightBy = new Map((right ?? []).map((item) => [item.label, item]));
  return labels.map((label) => ({ label, left: leftBy.get(label), right: rightBy.get(label) }));
}

export function comparisonPages(jev: SavedSlate, tail: SavedSlate): ScreenPage[] {
  return ordered(sportsOf(jev), sportsOf(tail)).map(({ label, left, right }) => {
    const leagues = left?.leagues?.length || right?.leagues?.length
      ? ordered(left?.leagues, right?.leagues).map((pair) => leaguePages(pair.left, pair.right, jev, tail))
      : boardPages(left, right, jev, tail);
    return { label, short: sportShort[label], children: leagues };
  });
}

export function showComparison(jev: SavedSlate, tail: SavedSlate) {
  const left = jev.model?.trim() || 'jev';
  const right = tail.model?.trim() || 'tail-jev';
  const model = left === right ? left : `${left} · ${right}`;
  return presentScreen(comparisonPages(jev, tail), {
    model,
    oddsSource: savedOddsLabel(jev.oddsSource, tail.oddsSource),
    oddsDate: savedOddsDate(jev, tail),
  });
}
