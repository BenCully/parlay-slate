import { paintScreen, runPaint, type ScreenClose, schedulePaint, theme, withAltScreen } from './term.js';

type Align = 'left' | 'right';

// Terminal columns, not string length. ❌ is one code unit and two columns. 🤝 is two code units and two columns.
function wide(code: number) {
  if (code >= 0x1f300 && code <= 0x1faff) return true;
  return code === 0x274c || code === 0x274e;
}

function charWidth(char: string) {
  const code = char.codePointAt(0) ?? 0;
  if (code === 0x200b || code === 0x200d || code === 0xfe0f || code === 0xfe0e) return 0;
  if (code >= 0x0300 && code <= 0x036f) return 0;
  return wide(code) ? 2 : 1;
}

/** Visible terminal width of a string (ANSI codes count as zero only after
 *  `visibleText` strips them; callers strip first when needed). Exported for
 *  the width-contract tests. */
export function cellWidth(text: string) {
  let width = 0;
  for (const char of text) width += charWidth(char);
  return width;
}

function clip(text: string, width: number) {
  let out = '';
  let used = 0;
  for (const char of text) {
    const size = charWidth(char);
    if (used + size > width) break;
    out += char;
    used += size;
  }
  return out;
}

function wrapText(text: string, width: number): string[] {
  const limit = Math.max(1, width);
  const indent = text.match(/^ +/)?.[0] ?? '';
  const words = [...text.slice(indent.length).matchAll(/\S+/g)].map((match) => match[0]);
  const lines: string[] = [];
  let current = '';
  const push = (word: string) => {
    const prefix = current ? '' : indent;
    const next = prefix + word;
    if (!current) current = cellWidth(next) <= limit ? next : word;
    else if (cellWidth(current) + 1 + cellWidth(word) <= limit) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  };
  const pieces = (word: string) => {
    if (cellWidth(word) <= limit) return [word];
    const parts: string[] = [];
    let part = '';
    for (const char of word) {
      if (part && cellWidth(part) + charWidth(char) > limit) {
        parts.push(part);
        part = '';
      }
      part += char;
    }
    if (part) parts.push(part);
    return parts;
  };
  for (const word of words) {
    for (const piece of pieces(word)) push(piece);
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function pad(text: string, width: number, align: Align) {
  const clipped = clip(text, width);
  const spaces = ' '.repeat(Math.max(0, width - cellWidth(clipped)));
  return align === 'right' ? spaces + clipped : clipped + spaces;
}

/**
 * Meaningful per-column floors (R17), by header meaning. A column is never
 * squeezed below its floor in table mode — the table stacks instead. The
 * floors keep a Decision (`Dropped 0.62`), a Price (`-1100`, `+145`) and a
 * Date (`Nov 21, 6:00 PM` after its weekday wraps) readable instead of the
 * old header-width minimums that left Slip four characters wide at 80 cols.
 */
const COLUMN_FLOORS: Record<string, number> = {
  Team: 10,
  Date: 13,
  Price: 6,
  Market: 8,
  Player: 10,
  Line: 7,
  Decision: 12,
  Slip: 10,
  Comment: 12,
  Hit: 6,
  Payout: 6,
  Ticket: 10,
  Models: 6,
  Agree: 12,
  Slips: 10,
  jev: 8,
  'tail-jev': 8,
};

/**
 * The effective floor for one column: the semantic floor, but never more
 * than the widest cell (or header) actually present — a column of `Pass`
 * slips needs no 10-wide padding, and padding it would steal width from
 * the columns that do wrap. When a long cell is present the full semantic
 * floor applies.
 */
function columnFloors(headers: string[], rows: string[][]) {
  return headers.map((header, index) => {
    const widest = Math.max(cellWidth(header), ...rows.map((row) => cellWidth(row[index] ?? '')), 1);
    return Math.max(cellWidth(header), Math.min(COLUMN_FLOORS[header] ?? 0, widest));
  });
}

/** Shrink rank: lower is cut first when the budget is tight. Team/Player/
 *  Ticket/Date give up width before Market/Line, and the action columns
 *  (Slip, Decision, Price) are cut last, so they never fragment into
 *  mid-word pieces while a long comment or team name keeps a wide column. */
const SHRINK_RANK: Record<string, number> = {
  Team: 0,
  Player: 1,
  Ticket: 2,
  Date: 3,
  Market: 4,
  Line: 5,
  Hit: 6,
  Payout: 7,
  Models: 8,
  jev: 9,
  'tail-jev': 9,
  Agree: 10,
  Slips: 11,
  Slip: 12,
  Decision: 13,
  Price: 14,
  Comment: 15,
};

function shrinkRank(header: string) {
  return SHRINK_RANK[header] ?? 8;
}

function fitWidths(preferred: number[], budget: number, mins: number[], ranks: number[] = []) {
  const widths = preferred.map((width, index) => Math.max(mins[index] ?? 0, width));
  let overflow = widths.reduce((sum, width) => sum + width, 0) - budget;
  // Cut lowest-priority columns first; ties cut the rightmost column first.
  const order = widths.map((_, index) => index).sort((a, b) => (ranks[a] ?? 8) - (ranks[b] ?? 8) || b - a);
  for (let pass = 0; pass < 2 && overflow > 0; pass++) {
    const floor = pass === 0 ? mins : widths.map(() => 1);
    for (const index of order) {
      if (overflow <= 0) break;
      const currentWidth = widths[index] ?? 0;
      const cut = Math.min(Math.max(0, currentWidth - (floor[index] ?? 1)), overflow);
      widths[index] = currentWidth - cut;
      overflow -= cut;
    }
  }
  return widths;
}

function columnWidths(headers: string[], rows: string[][], width: number) {
  const chrome = headers.length * 3 + 1;
  const budget = Math.max(headers.length, width - chrome);
  const natural = headers.map((header, index) => {
    const cells = rows.map((row) => row[index] ?? '');
    return Math.max(cellWidth(header), ...cells.map((cell) => cellWidth(cell)), 1);
  });
  // Slip is uncapped (a prop slip can run to 35 chars): capping it at 22 and
  // then cutting it first was the 80-column fragmentation. Other non-last
  // columns keep the 22 cap so one long cell cannot starve the rest.
  const caps = natural.map((size, index) =>
    index === natural.length - 1 || headers[index] === 'Slip' ? size : Math.min(size, 22),
  );
  const floors = columnFloors(headers, rows);
  const ranks = headers.map((header) => shrinkRank(header));
  const lastFloor = floors.at(-1) ?? 1;
  const fixed = fitWidths(caps.slice(0, -1), Math.max(budget - lastFloor, 1), floors.slice(0, -1), ranks.slice(0, -1));
  const comment = budget - fixed.reduce((sum, size) => sum + size, 0);
  return fitWidths([...fixed, Math.max(lastFloor, comment)], budget, floors, ranks);
}

export function renderTable(headers: string[], groups: string[][][], aligns: Align[], width: number): string[] {
  const rows = groups.flat();
  if (!rows.length) return [];
  const chrome = headers.length * 3 + 1;
  const floors = columnFloors(headers, rows);
  // Stack earlier (R17): when the meaningful floors plus the border chrome
  // do not fit, the stacked layout replaces a fragmented table.
  if (width < chrome + floors.reduce((sum, size) => sum + size, 0)) return renderStacked(headers, groups, width);

  const widths = columnWidths(headers, rows, width);
  const lineWidth = widths.reduce((sum, size) => sum + size, 0) + chrome;
  const headerFits = widths.every(
    (size, index) => index === widths.length - 1 || size >= cellWidth(headers[index] ?? ''),
  );
  const floorsFit = widths.every((size, index) => size >= (floors[index] ?? 1));
  // Action completeness for slate-shaped tables (Games/Props carry Decision,
  // Price and Slip): those three columns must hold their widest cell whole,
  // or the table stacks. Compare tables (Price beside `Slips`) and ticket
  // tables (Hit/Payout/Ticket) keep wrapping those columns, as before.
  const actionComplete = (() => {
    if (!headers.includes('Decision') || !headers.includes('Slip')) return true;
    return headers.every((header, index) => {
      if (header !== 'Decision' && header !== 'Price' && header !== 'Slip') return true;
      const widest = Math.max(0, ...rows.map((row) => cellWidth(row[index] ?? '')));
      return (widths[index] ?? 0) >= widest;
    });
  })();
  if (lineWidth > width || !headerFits || !floorsFit || !actionComplete) return renderStacked(headers, groups, width);

  const border = (left: string, mid: string, right: string) =>
    left + widths.map((size) => '─'.repeat(size + 2)).join(mid) + right;

  const paint = (cells: string[]) => {
    const wrapped = cells.map((cell, index) => wrapText(cell, widths[index] ?? 0));
    const height = Math.max(...wrapped.map((lines) => lines.length));
    const out: string[] = [];
    for (let line = 0; line < height; line++) {
      const parts = wrapped.map((lines, index) => pad(lines[line] ?? '', widths[index] ?? 0, aligns[index] ?? 'left'));
      out.push(`│ ${parts.join(' │ ')} │`);
    }
    return out;
  };

  const rendered = [border('┌', '┬', '┐'), ...paint(headers), border('├', '┼', '┤')];
  groups.forEach((group, index) => {
    for (const row of group) rendered.push(...paint(row));
    rendered.push(index === groups.length - 1 ? border('└', '┴', '┘') : border('├', '┼', '┤'));
  });
  return rendered;
}

function renderStacked(headers: string[], groups: string[][][], width: number): string[] {
  const lines: string[] = [];
  const rule = '─'.repeat(Math.max(1, Math.min(width, 24)));
  groups.forEach((group, groupIndex) => {
    for (const row of group) {
      lines.push(...wrapText(row[0] ?? '', width));
      const meta = headers
        .slice(1, -1)
        .map((header, index) => `${header} ${row[index + 1] ?? ''}`.trim())
        .join('   ');
      if (meta) lines.push(...wrapText(meta, width));
      const comment = row.at(-1) ?? '';
      if (comment) lines.push(...wrapText(comment, width));
      lines.push('');
    }
    if (groupIndex !== groups.length - 1) lines.push(rule, '');
  });
  return lines;
}

export function wrapParagraph(text: string, width: number) {
  return wrapText(text, Math.max(1, width));
}

function scrollbarColumn(height: number, total: number, scroll: number) {
  if (height <= 0) return [];
  if (total <= height) return Array(height).fill('█');
  const thumb = Math.max(1, Math.min(height, Math.round((height / total) * height)));
  const travel = height - thumb;
  const maxScroll = total - height;
  const top = travel === 0 || maxScroll <= 0 ? 0 : Math.round((scroll / maxScroll) * travel);
  return Array.from({ length: height }, (_, index) => (index >= top && index < top + thumb ? '█' : '░'));
}

/** The FI-11 screen filter: free text plus a Take-only toggle. Passed to
 *  every leaf render by `presentScreen`; pages that do not filter (compare,
 *  launcher views) simply ignore the second argument. */
export type ScreenFilter = { text: string; takeOnly: boolean };

const noFilter: ScreenFilter = { text: '', takeOnly: false };

/** Filter input state for `presentScreen`. While `open`, the buffer is the
 *  one-line search box in the status row and `text` tracks it live, so the
 *  board filters as the person types; Enter keeps that text, Esc clears it. */
export type FilterUiState = {
  open: boolean;
  buffer: string;
  text: string;
  takeOnly: boolean;
};

export function initialFilterUiState(): FilterUiState {
  return { open: false, buffer: '', text: '', takeOnly: false };
}

/**
 * Pure key reducer for the filter (FI-11), extracted so the focus isolation
 * is testable without a terminal. Returns `handled: true` when the key was
 * consumed by the filter and must not reach screen navigation:
 *
 * - Input open: every key routes to the input. Printable characters append
 *   to the buffer (so `q`, `[`, `1`, `t`, `/` type as text), Backspace
 *   deletes, Enter keeps the typed filter and closes, Esc clears the buffer
 *   and closes (Take only stays; a second Esc while closed clears it),
 *   arrows/Tab/escape sequences are consumed without navigating.
 *   Ctrl-C never reaches this reducer in `presentScreen` — it is handled
 *   first, so the terminal restores even mid-typing.
 * - Input closed: `/` opens the input seeded with the kept text, `t`
 *   toggles Take only, and Esc clears an active filter. Every other key
 *   (including Esc with no filter, preserving the old no-op) is passed
 *   through to the existing navigation handling.
 */
export function reduceFilterKey(state: FilterUiState, key: string): { state: FilterUiState; handled: boolean } {
  if (state.open) {
    if (key === '\x1b') {
      return { state: { open: false, buffer: '', text: '', takeOnly: state.takeOnly }, handled: true };
    }
    if (key === '\r' || key === '\n') {
      return { state: { ...state, open: false }, handled: true };
    }
    if (key === '\x7f' || key === '\b') {
      const buffer = state.buffer.slice(0, -1);
      return { state: { ...state, buffer, text: buffer }, handled: true };
    }
    if (key.length === 1 && key >= ' ' && key <= '~') {
      const buffer = state.buffer + key;
      return { state: { ...state, buffer, text: buffer }, handled: true };
    }
    return { state, handled: true };
  }
  if (key === '/') {
    return { state: { ...state, open: true, buffer: state.text }, handled: true };
  }
  if (key === 't') {
    return { state: { ...state, takeOnly: !state.takeOnly }, handled: true };
  }
  if (key === '\x1b' && (state.text || state.takeOnly)) {
    return { state: { open: false, buffer: '', text: '', takeOnly: false }, handled: true };
  }
  return { state, handled: false };
}

/** The status-row text for one painted frame, clipped to `width` visible
 *  columns. Pure so the filter/input/hint rendering is unit-testable. While
 *  the input is open the typed buffer comes first; with a kept filter the
 *  filter summary comes before the navigation hints so it survives narrow
 *  terminals. */
export function screenStatusLine(state: FilterUiState, hintParts: string[], width: number): string {
  const room = Math.max(1, width);
  if (state.open) return clip(`/${state.buffer}  Enter keeps · Esc clears`, room);
  const parts = [...hintParts];
  if (state.text || state.takeOnly) {
    const bits: string[] = [];
    if (state.text) bits.push(`Filter: "${state.text}"`);
    if (state.takeOnly) bits.push('Take only');
    parts.unshift(`${bits.join(' · ')} (Esc clears)`);
  } else {
    parts.push('/ filter', 't take-only');
  }
  return clip(parts.join(' · '), room);
}

export type ScreenPage = {
  label: string;
  short?: string;
  render?: (width: number, filter?: ScreenFilter) => string[];
  children?: ScreenPage[];
};

type TabRow = { nodes: ScreenPage[]; index: number; depth: number };

function tabRows(pages: ScreenPage[], indexes: number[]): TabRow[] {
  const rows: TabRow[] = [];
  let nodes = pages;
  let depth = 0;
  while (nodes.length) {
    const index = Math.max(0, Math.min(nodes.length - 1, indexes[depth] ?? 0));
    const branched = nodes.some((node) => node.children?.length);
    if (nodes.length > 1 || branched) rows.push({ nodes, index, depth });
    const node = nodes[index];
    if (!node?.children?.length) break;
    nodes = node.children;
    depth += 1;
  }
  return rows;
}

function leafPage(pages: ScreenPage[], indexes: number[]): ScreenPage | undefined {
  let nodes = pages;
  let depth = 0;
  let node: ScreenPage | undefined;
  while (nodes.length) {
    const index = Math.max(0, Math.min(nodes.length - 1, indexes[depth] ?? 0));
    node = nodes[index];
    if (!node?.children?.length) return node;
    nodes = node.children;
    depth += 1;
  }
  return node;
}

function leaves(
  pages: ScreenPage[],
  prefix: string[] = [],
): { heading: string; render: (width: number, filter?: ScreenFilter) => string[] }[] {
  const out: { heading: string; render: (width: number, filter?: ScreenFilter) => string[] }[] = [];
  for (const page of pages) {
    const heading = [...prefix, page.label];
    if (page.children?.length) out.push(...leaves(page.children, heading));
    else if (page.render) out.push({ heading: heading.join(' / '), render: page.render });
  }
  return out;
}

function usedWidth(labels: string[]) {
  return labels.reduce((sum, label, index) => sum + label.length + 2 + (index === 0 ? 0 : 1), 0);
}

const closeButton = ' x ';
const modelGap = '  ';

function modelTitle(name: string) {
  const titled = name.replace(/(^|[^A-Za-z])([a-z])/g, (_, sep: string, letter: string) => sep + letter.toUpperCase());
  return `Model: ${titled}`;
}

function cornerLabel(pieces: string[], width: number) {
  const label = `${pieces.join(modelGap)}${modelGap}`;
  if (label.length + closeButton.length > width) return '';
  return label;
}

function cornerPieces(model?: string, oddsSource?: string, oddsDate?: string) {
  const name = (model ?? '').replace(/\s+/g, ' ').trim();
  const source = (oddsSource ?? '').replace(/\s+/g, ' ').trim();
  const date = (oddsDate ?? '').replace(/\s+/g, ' ').trim();
  return [name ? modelTitle(name) : '', source ? `Odds Source: ${source}` : '', date ? `Odds: ${date}` : ''].filter(
    Boolean,
  );
}

function corner(
  model: string | undefined,
  oddsSource: string | undefined,
  oddsDate: string | undefined,
  close: boolean,
  width: number,
) {
  if (!close) return { label: '', button: '', span: 0 };
  const pieces = cornerPieces(model, oddsSource, oddsDate);
  const label = pieces.length ? cornerLabel(pieces, width) : '';
  if (!label) return { label: '', button: closeButton, span: Math.min(closeButton.length, width) };
  return { label, button: closeButton, span: label.length + closeButton.length };
}

function rowFits(nodes: ScreenPage[], width: number, reserved: number) {
  if (!nodes.length) return true;
  return usedWidth(fitLabels(nodes, width, reserved)) <= Math.max(0, width - reserved);
}

/**
 * Drop the odds source, then the odds date, before hiding a sport. The model
 * stays. When even the short labels cannot all fit after those drops, the
 * caller falls back to a windowed tab row (see `windowTabs`) — the active
 * tab is always shown, ahead of model/source/date in the priority order.
 */
function chooseMarks(
  nodes: ScreenPage[],
  model: string | undefined,
  oddsSource: string | undefined,
  oddsDate: string | undefined,
  width: number,
) {
  const options: [string | undefined, string | undefined][] = [
    [oddsSource, oddsDate],
    [undefined, oddsDate],
    [oddsSource, undefined],
    [undefined, undefined],
  ];
  for (const [source, date] of options) {
    const pieces = cornerPieces(model, source, date);
    const mark = corner(model, source, date, true, width);
    if (pieces.length && !mark.label) continue;
    if (rowFits(nodes, width, mark.span)) return { source, date };
  }
  return { source: undefined, date: undefined };
}

function fitLabels(nodes: ScreenPage[], width: number, reserved: number) {
  const room = Math.max(0, width - reserved);
  const full = nodes.map((node) => node.label);
  if (usedWidth(full) <= room) return full;
  return nodes.map((node) => node.short || node.label);
}

/**
 * The contiguous tab window that fits `room`, always containing the active
 * index (R17: at 40 columns the active MLS league tab used to be clipped off
 * the end of the row). Expansion alternates left/right so the window stays
 * roughly centred on the active tab; tabs outside it are reached by cycling
 * or clicking a visible neighbour. A single active label wider than the
 * room is returned alone and clipped by the painter.
 */
function windowTabs(labels: string[], active: number, room: number) {
  if (!labels.length) return { start: 0, end: 0 };
  const current = Math.max(0, Math.min(labels.length - 1, active));
  if (usedWidth(labels) <= room) return { start: 0, end: labels.length };
  let lo = current;
  let hi = current + 1;
  let used = (labels[current] ?? '').length + 2;
  if (used > room) return { start: lo, end: hi };
  for (;;) {
    let grew = false;
    if (lo > 0) {
      const step = (labels[lo - 1] ?? '').length + 3;
      if (used + step <= room) {
        lo -= 1;
        used += step;
        grew = true;
      }
    }
    if (hi < labels.length) {
      const step = (labels[hi] ?? '').length + 3;
      if (used + step <= room) {
        hi += 1;
        used += step;
        grew = true;
      }
    }
    if (!grew) break;
  }
  return { start: lo, end: hi };
}

function paintHeader(
  labels: string[],
  active: number,
  width: number,
  close: boolean,
  model?: string,
  oddsSource?: string,
  oddsDate?: string,
) {
  const mark = corner(model, oddsSource, oddsDate, close, width);
  const room = Math.max(0, width - mark.span);
  const win = windowTabs(labels, active, room);
  const hits: { start: number; end: number; node: number }[] = [];
  let column = 1;
  let line = theme;
  for (let index = win.start; index < win.end; index++) {
    let text = ` ${labels[index] ?? ''} `;
    const gap = index === win.start ? 0 : 1;
    const avail = room - (column - 1) - gap;
    if (avail <= 0) break;
    if (cellWidth(text) > avail) text = clip(text, avail);
    if (!text) break;
    if (gap) {
      line += ' ';
      column += 1;
    }
    hits.push({ start: column, end: column + cellWidth(text) - 1, node: index });
    line += index === active ? `\x1b[7m${text}\x1b[27m${theme}` : text;
    column += cellWidth(text);
  }
  const visible = column - 1;
  const target = close ? room : width;
  if (visible < target) line += ' '.repeat(target - visible);
  if (close) line += `${mark.label}\x1b[7m${mark.button}\x1b[27m${theme}`;
  return { line, hits };
}

export function visibleText(line: string) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI color codes is the point.
  return line.replace(/\x1b\[[0-9;]*m/g, '');
}

function headerLine(
  nodes: ScreenPage[],
  index: number,
  width: number,
  close: boolean,
  model?: string,
  oddsSource?: string,
  oddsDate?: string,
) {
  const marks = close ? chooseMarks(nodes, model, oddsSource, oddsDate, width) : { source: undefined, date: undefined };
  const reserved = corner(model, marks.source, marks.date, close, width).span;
  return paintHeader(fitLabels(nodes, width, reserved), index, width, close, model, marks.source, marks.date);
}

export function headerText(
  pages: ScreenPage[],
  width: number,
  indexes: number[] = [],
  model?: string,
  oddsSource?: string,
  oddsDate?: string,
) {
  const rows = tabRows(pages, indexes);
  const lines = rows.length
    ? rows.map((row, index) => headerLine(row.nodes, row.index, width, index === 0, model, oddsSource, oddsDate).line)
    : [headerLine([], 0, width, true, model, oddsSource, oddsDate).line];
  return lines.map(visibleText);
}

export function presentScreen(
  input: ScreenPage[] | ((width: number) => string[]),
  options?: { model?: string; oddsSource?: string; oddsDate?: string; fromLauncher?: boolean },
): Promise<ScreenClose> {
  const model = options?.model;
  const oddsSource = options?.oddsSource;
  const oddsDate = options?.oddsDate;
  // The `q` hint names the launcher only when the caller says the screen was
  // opened from it; the default (`q exits`) is right for `npm run view` and
  // direct runs, whose callers have no launcher to return to.
  const fromLauncher = options?.fromLauncher ?? false;
  const pages: ScreenPage[] = typeof input === 'function' ? [{ label: 'View', render: input }] : input;
  if (!pages.length) return Promise.resolve('quit');

  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    const width = Math.max(20, process.stdout.columns || 100);
    const items = leaves(pages);
    for (const item of items) {
      if (items.length > 1) console.log(`# ${item.heading}`);
      for (const line of item.render(width, noFilter)) console.log(line);
      console.log('');
    }
    return Promise.resolve('quit');
  }

  let reason: ScreenClose = 'quit';
  return withAltScreen((session) => {
    let scroll = 0;
    let sport = 0;
    let league = 0;
    let leaf = 0;
    let totalLines = 0;
    let viewHeight = 1;
    let bodyTop = 1;
    let screenWidth = 80;
    let headerCount = 1;
    let rows: TabRow[] = [];
    let rowHits: { start: number; end: number; node: number }[][] = [];
    // One filter for the whole screen (FI-11): it persists across the tabs of
    // the slate and dies with the screen. Resize redraws through `draw`, so
    // the kept filter re-renders at the new width with no extra state.
    let filterUi: FilterUiState = initialFilterUiState();

    const nestedNow = () => {
      const node = pages[Math.max(0, Math.min(pages.length - 1, sport))];
      return Boolean(node?.children?.some((child) => child.children?.length));
    };

    const cursor = () => (nestedNow() ? [sport, league, leaf] : [sport, leaf]);

    const restore = (next: ScreenClose) => {
      reason = next;
      session.restore();
    };

    const select = (depth: number, index: number) => {
      const nested = nestedNow();
      const current = nested ? [sport, league, leaf] : [sport, leaf];
      if (current[depth] === index) return;
      if (depth === 0) sport = index;
      else if (nested && depth === 1) league = index;
      else leaf = index;
      scroll = 0;
      refresh();
    };

    const cycle = (depth: number, delta: number) => {
      const row = tabRows(pages, cursor()).find((item) => item.depth === depth);
      if (!row || row.nodes.length < 2) return;
      select(depth, (row.index + delta + row.nodes.length) % row.nodes.length);
    };

    const jumpTo = (row: number) => {
      const maxScroll = Math.max(0, totalLines - viewHeight);
      const span = Math.max(1, viewHeight - 1);
      scroll = Math.round(((row - 1) / span) * maxScroll);
    };

    const draw = () => {
      const width = Math.max(20, (process.stdout.columns || 80) - 1);
      rows = tabRows(pages, cursor());
      headerCount = Math.max(1, rows.length);
      const height = Math.max(headerCount + 2, process.stdout.rows || 24);
      const body = height - headerCount - 1;
      const contentWidth = Math.max(10, width - 1);
      screenWidth = width;
      viewHeight = body;
      bodyTop = headerCount + 1;
      const page = leafPage(pages, cursor());
      const activeFilter: ScreenFilter = { text: filterUi.text, takeOnly: filterUi.takeOnly };
      const lines = (page?.render?.(contentWidth, activeFilter) ?? ['']).flatMap((line) =>
        cellWidth(line) <= contentWidth ? [line] : wrapText(line, contentWidth),
      );
      totalLines = lines.length;
      const maxScroll = Math.max(0, lines.length - body);
      scroll = Math.max(0, Math.min(scroll, maxScroll));
      const view = lines.slice(scroll, scroll + body);
      while (view.length < body) view.push('');
      const bar = scrollbarColumn(body, lines.length, scroll);
      const hintParts = [fromLauncher ? 'q returns to launcher' : 'q exits', 'wheel scrolls'];
      const leafRow = rows.at(-1);
      if (leafRow && leafRow.nodes.length > 1) hintParts.push('tab games');
      if (rows[0] && rows[0].nodes.length > 1) hintParts.push('[ ] sport');
      const leagueRow = rows.find((row) => row.depth === 1);
      if (leagueRow && leagueRow.nodes.length > 1 && rows.some((row) => row.depth === 2)) hintParts.push(', . league');
      const shownHint = screenStatusLine(filterUi, hintParts, width);
      const status = `${shownHint}${' '.repeat(Math.max(0, width - cellWidth(shownHint)))}`;
      const headers = rows.length
        ? rows.map((row, index) => headerLine(row.nodes, row.index, width, index === 0, model, oddsSource, oddsDate))
        : [headerLine([], 0, width, true, model, oddsSource, oddsDate)];
      rowHits = headers.map((header) => header.hits);
      const bodyLines = view.map((line, index) => pad(line, contentWidth, 'left') + bar[index]);
      paintScreen([...headers.map((header) => header.line), ...bodyLines, status]);
    };

    const refresh = schedulePaint(session, draw);

    const onMouse = (pb: number, x: number, y: number, release: boolean) => {
      // While the filter input is open, mouse reports are ignored entirely:
      // a click, drag, or wheel flick must not navigate away mid-typing
      // (FI-11 focus isolation). With the input closed, mouse behaviour is
      // the pre-filter behaviour below, unchanged. Ctrl-C still exits.
      if (filterUi.open) return;
      if ((pb & 64) !== 0 && !release) {
        scroll += (pb & 1) === 0 ? -3 : 3;
        refresh();
        return;
      }
      const motion = (pb & 32) !== 0;
      const left = (pb & 67) === 0;
      if (!left) return;
      if (release) {
        return;
      }
      if (!motion && y >= 1 && y <= headerCount) {
        if (y === 1 && x >= screenWidth - 2) {
          restore('quit');
          return;
        }
        const row = rows[y - 1];
        if (!row) return;
        const hit = rowHits[y - 1]?.findIndex((tab) => x >= tab.start && x <= tab.end) ?? -1;
        const node = hit >= 0 ? rowHits[y - 1]?.[hit]?.node : undefined;
        if (node !== undefined) select(row.depth, node);
        return;
      }
      const statusRow = bodyTop + viewHeight;
      if (x === screenWidth && y >= bodyTop && y < statusRow) {
        jumpTo(y - bodyTop + 1);
        refresh();
      }
    };

    const onKey = (key: string) => {
      const page = Math.max(1, viewHeight - 1);
      const current = tabRows(pages, cursor());
      const leafRow = current.at(-1);
      if (key === '\u0003') {
        restore('interrupt');
        return;
      }
      // FI-11 filter keys (`/`, `t`, Esc-with-filter) and, while the input is
      // open, every key: the reducer consumes them so navigation below never
      // sees `q`/`[`/`1`/`t` typed into the search box.
      const reduced = reduceFilterKey(filterUi, key);
      if (reduced.handled) {
        if (reduced.state.text !== filterUi.text || reduced.state.takeOnly !== filterUi.takeOnly) scroll = 0;
        filterUi = reduced.state;
        refresh();
        return;
      }
      if (key === 'q' || key === 'Q') {
        restore('quit');
        return;
      }
      if (leafRow && leafRow.nodes.length > 1 && (key === '\t' || key === '\x1b[C')) {
        cycle(leafRow.depth, 1);
        return;
      }
      if (leafRow && leafRow.nodes.length > 1 && (key === '\x1b[Z' || key === '\x1b[D')) {
        cycle(leafRow.depth, -1);
        return;
      }
      if (leafRow && /^[1-9]$/.test(key)) {
        const index = Number(key) - 1;
        if (index < leafRow.nodes.length) select(leafRow.depth, index);
        return;
      }
      if (key === '[' || key === ']') {
        const sportRow = current[0];
        if (sportRow && sportRow.nodes.length > 1) cycle(sportRow.depth, key === ']' ? 1 : -1);
        return;
      }
      if ((key === ',' || key === '.') && current.length >= 3) {
        const leagueRow = current[1];
        if (leagueRow) cycle(leagueRow.depth, key === '.' ? 1 : -1);
        return;
      }
      if (key === '\x1b[A' || key === 'k') scroll -= 1;
      else if (key === '\x1b[B' || key === 'j') scroll += 1;
      else if (key === '\x1b[5~') scroll -= page;
      else if (key === '\x1b[6~' || key === ' ') scroll += page;
      else if (key === 'g') scroll = 0;
      else if (key === 'G') scroll = Number.MAX_SAFE_INTEGER;
      else return;
      refresh();
    };

    return {
      draw: () => runPaint(session, draw),
      onKey,
      onMouse: (mouse) => onMouse(mouse.button, mouse.x, mouse.y, mouse.release),
    };
  }).then(() => reason);
}
