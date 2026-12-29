import { oddsSourceLabel } from '../odds/cache.js';
import { staleHours } from '../odds/history.js';
import { rowsHaveDate, type SavedBoard, type SavedSlate, sportsOf } from '../shared/saved-slate.js';
import { stalePriceLabel } from '../shared/time.js';
import { easternDay } from '../slate/window.js';
import { SPORTS } from '../sports/index.js';
import { headerText, presentScreen, renderTable, type ScreenFilter, type ScreenPage, wrapParagraph } from './table.js';

export type {
  SavedBoard,
  SavedLeague,
  SavedSlate,
  SavedSport,
} from '../shared/saved-slate.js';
export { rowsHaveDate, sportsOf } from '../shared/saved-slate.js';
export type { ScreenFilter } from './table.js';

const slateAligns = ['left', 'right', 'right', 'left', 'left', 'left'] as const;
const slateAlignsDated = ['left', 'left', 'right', 'right', 'left', 'left', 'left'] as const;
const propAligns = ['left', 'left', 'left', 'left', 'left', 'left'] as const;
const propAlignsDated = ['left', 'left', 'left', 'left', 'left', 'left', 'left'] as const;

/**
 * The FI-11 filter over one board's match groups. A group survives whole
 * (its moneyline/spread/total rows stay together) when it passes both
 * tests: the text appears in any cell of the group, case-insensitive (or
 * the text is empty), and — with Take only — any row's Slip cell (the cell
 * before Comment) starts with `Take`. No filter keeps every group.
 */
function filterGroups(groups: string[][][], filter?: ScreenFilter): string[][][] {
  if (!filter || (!filter.text && !filter.takeOnly)) return groups;
  const needle = filter.text.toLowerCase();
  return groups.filter((group) => {
    const textOk = !needle || group.some((row) => row.some((cell) => cell.toLowerCase().includes(needle)));
    const takeOk = !filter.takeOnly || group.some((row) => (row.at(-2) ?? '').startsWith('Take'));
    return textOk && takeOk;
  });
}

function filterActive(filter?: ScreenFilter) {
  return Boolean(filter && (filter.text || filter.takeOnly));
}

function titleLines(title: string, oddsAt: string | undefined, width: number) {
  const lines = [...wrapParagraph(title, width)];
  const stale = stalePriceLabel(oddsAt, Date.now(), staleHours());
  if (stale) lines.push(...wrapParagraph(stale, width));
  lines.push('');
  return lines;
}

export function renderBoard(board: SavedBoard, width: number, filter?: ScreenFilter) {
  const lines = titleLines(board.title, board.oddsAt, width);
  const groups = filterGroups(board.groups, filter);
  if (groups.length) {
    const dated = rowsHaveDate(groups);
    lines.push(
      ...renderTable(
        dated
          ? ['Team', 'Date', 'Price', 'Market', 'Decision', 'Slip', 'Comment']
          : ['Team', 'Price', 'Market', 'Decision', 'Slip', 'Comment'],
        groups,
        [...(dated ? slateAlignsDated : slateAligns)],
        width,
      ),
    );
  } else if (filterActive(filter)) {
    lines.push(...wrapParagraph('0 rows match', width));
  }
  if (board.note) lines.push('', ...wrapParagraph(board.note, width));
  if (board.ticketGroups?.length) {
    lines.push(
      '',
      ...renderTable(
        ['Hit', 'Payout', 'Ticket', 'Comment'],
        board.ticketGroups,
        ['right', 'right', 'left', 'left'],
        width,
      ),
    );
  }
  return lines;
}

function renderProps(props: SavedBoard | undefined, width: number, filter?: ScreenFilter) {
  if (!props) {
    return wrapParagraph(
      'No props in this save. Run npm start to load anytime touchdowns, yardage, and one other likely stat for each team.',
      width,
    );
  }
  const lines = titleLines(props.title, props.oddsAt, width);
  const groups = filterGroups(props.groups, filter);
  if (groups.length) {
    const dated = rowsHaveDate(groups);
    lines.push(
      ...renderTable(
        dated
          ? ['Team', 'Date', 'Player', 'Line', 'Decision', 'Slip', 'Comment']
          : ['Team', 'Player', 'Line', 'Decision', 'Slip', 'Comment'],
        groups,
        [...(dated ? propAlignsDated : propAligns)],
        width,
      ),
    );
  } else if (filterActive(filter)) {
    lines.push(...wrapParagraph('0 rows match', width));
  }
  if (props.note) lines.push('', ...wrapParagraph(props.note, width));
  return lines;
}

function gamesPage(board: SavedBoard): ScreenPage {
  return { label: 'Games', render: (width, filter) => renderBoard(board, width, filter) };
}

function propsPage(props: SavedBoard | undefined): ScreenPage {
  return { label: 'Props', render: (width, filter) => renderProps(props, width, filter) };
}

type OriginMark = { fromSavedAt?: string; fromRunId?: string };

/** A retained section of a scoped save names the run that built it (R20), so
 *  an older board never reads as part of the run that kept it. */
function withOrigin(page: ScreenPage, mark: OriginMark | undefined): ScreenPage {
  if (!mark?.fromSavedAt) return page;
  const render = page.render;
  const at = mark.fromSavedAt;
  return {
    ...page,
    render: (width: number, filter?: ScreenFilter) => [
      ...wrapParagraph(`From an earlier run (saved ${at}).`, width),
      '',
      ...(render?.(width, filter) ?? []),
    ],
  };
}

const sportShort: Record<string, string> = {
  Football: 'FB',
  Soccer: 'Soc',
  Hockey: 'Hockey',
  Basketball: 'Bask',
  Baseball: 'Base',
  'Formula 1': 'F1',
};

const STATUS_WORDS: Record<string, string> = {
  running: 'the run is still going',
  partial: 'the run is partial',
  failed: 'the run failed',
  cancelled: 'the run was cancelled',
  interrupted: 'the run was interrupted',
};

/** What a reopened partial, cancelled, or interrupted save says at the top of
 *  every page (R21): the status, and the leagues this save has no board for. */
export function statusLines(saved: SavedSlate, width: number): string[] {
  const status = saved.status;
  if (!status || status === 'succeeded') return [];
  const lines = [`Run status: ${STATUS_WORDS[status] ?? status}.`];
  if (saved.schemaVersion === 1) {
    // Only a current save is known to walk every league, so only it can name
    // the leagues that never got a board. A league that answered empty is
    // present and is not named.
    const savedSports = sportsOf(saved);
    const missing: string[] = [];
    for (const sport of SPORTS) {
      if (sport.kind === 'board') {
        const entry = savedSports.find((item) => item.label === sport.label);
        if (!entry?.games || entry.games.availability === 'failed') missing.push(sport.label);
        continue;
      }
      for (const league of sport.leagues) {
        const entry = savedSports.find((item) => item.label === sport.label);
        const savedLeague = entry?.leagues?.find((item) => item.label === league.label);
        if (!savedLeague || savedLeague.games.availability === 'failed') missing.push(league.label);
      }
    }
    if (missing.length) lines.push(`No board in this save: ${missing.join(', ')}.`);
  }
  return lines.flatMap((line) => wrapParagraph(line, width));
}

/** The screen only renders a page that has no children, so the status banner
 *  has to sit on Games and Props. A parent render is never called. */
function withStatus(saved: SavedSlate, page: ScreenPage): ScreenPage {
  if (page.children?.length) {
    return { ...page, children: page.children.map((child) => withStatus(saved, child)) };
  }
  const render = page.render;
  return {
    ...page,
    render: (width: number, filter?: ScreenFilter) => [
      ...statusLines(saved, width),
      ...(render?.(width, filter) ?? []),
    ],
  };
}

export function slatePages(saved: SavedSlate): ScreenPage[] {
  return slatePagesBase(saved).map((page) => withStatus(saved, page));
}

function slatePagesBase(saved: SavedSlate): ScreenPage[] {
  const sports = sportsOf(saved);
  return sports.map((sport) => {
    const short = sportShort[sport.label];
    if (sport.leagues?.length) {
      return {
        label: sport.label,
        short,
        children: sport.leagues.map((league) => ({
          label: league.label,
          short: league.short,
          children: [
            withOrigin(gamesPage(league.games), league.fromSavedAt ? league : sport),
            withOrigin(propsPage(league.props), league.fromSavedAt ? league : sport),
          ],
        })),
      };
    }
    return {
      label: sport.label,
      short,
      children: [
        withOrigin(gamesPage(sport.games ?? { title: sport.label, groups: [], note: 'No games in this save.' }), sport),
        withOrigin(propsPage(sport.props), sport),
      ],
    };
  });
}

/** Display names for the header. One name when every save used the same source. */
export function savedOddsLabel(...sources: (string | undefined)[]) {
  const names: string[] = [];
  for (const source of sources) {
    const name = oddsSourceLabel(source);
    if (name && !names.includes(name)) names.push(name);
  }
  return names.join(' · ');
}

/** Eastern day the prices were saved. A replay uses that day. An older save uses `savedAt`. */
export function oddsDayOf(saved: Pick<SavedSlate, 'savedAt' | 'oddsDay' | 'oddsAt'>) {
  if (saved.oddsDay) return saved.oddsDay;
  return easternDay(saved.oddsAt || saved.savedAt);
}

/** One day when every save shares it. A compare with two days shows both. */
export function savedOddsDate(...saves: Pick<SavedSlate, 'savedAt' | 'oddsDay' | 'oddsAt'>[]) {
  const days: string[] = [];
  for (const saved of saves) {
    const day = oddsDayOf(saved);
    if (day && !days.includes(day)) days.push(day);
  }
  return days.join(' · ');
}

export function showSlate(saved: SavedSlate, options?: { fromLauncher?: boolean }) {
  return presentScreen(slatePages(saved), {
    model: saved.model,
    oddsSource: savedOddsLabel(saved.oddsSource),
    oddsDate: savedOddsDate(saved),
    fromLauncher: options?.fromLauncher ?? false,
  });
}

export function slateHeaders(saved: SavedSlate, width: number, indexes: number[] = []) {
  return headerText(
    slatePages(saved),
    width,
    indexes,
    saved.model,
    savedOddsLabel(saved.oddsSource),
    savedOddsDate(saved),
  );
}
