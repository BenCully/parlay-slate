import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BoardDto, RowDto, SlateDto } from '../../../shared/contracts.js';
import { Badge, type BadgeTone } from '../components/Badge';
import { Button } from '../components/Button';
import { DataNotice } from '../components/DataNotice';
import { DetailDialog } from '../components/DetailDialog';
import { StateView } from '../components/StateView';
import { SegmentedControl } from '../components/SegmentedControl';
import { SportIcon } from '../components/SportIcon';
import shell from '../styles/ui.module.css';
import { TabBar } from '../components/TabBar';
import { sportId } from './sport-id';
import { SPORT_ACCENT } from './sport-accent';
import {
  displayTimeZone,
  kickoffText,
  marketKeyOf,
  matchesAction,
  matchesQuery,
  propMarketName,
  savedClock,
} from './format';
import { DecisionDetail, DecisionHeadMeta, DecisionTitle } from './slate/DecisionDetail';
import { DecisionList } from './slate/DecisionList';
import { loadLeague } from './slate/crests';
import { GROUP_SORTS, MARKET_FACETS, groupRows, sortGroups, type GroupSort } from './slate/grouping';
import { groupPropRows, partitionPropGroups, propStatsFromGroups } from './slate/props-grouping';
import { splitWarnings } from './slate/notices';
import { sportChoices } from './slate/params';
import { TicketPanel } from './slate/TicketPanel';
import styles from './slate/slate.module.css';
import { useMinWidth } from './slate/use-min-width';

const CRITICAL_STATUS = new Set(['partial', 'failed', 'cancelled', 'interrupted']);

// Stable empty rows so memoized derivations keyed on boardRows do not bust
// on every render of a board-less view.
const EMPTY_ROWS: RowDto[] = [];

export function SlateView({
  slate,
  sport,
  league,
  view,
  query,
  action,
  sort = 'kickoff',
  market = '',
  propMarket = '',
  onSport,
  onLeague,
  onView,
  onQuery,
  onAction,
  onSort,
  onMarket,
  onPropMarket,
  actions,
  zoneLabel = 'Eastern time',
  serverTime,
}: {
  slate: SlateDto;
  sport: string;
  league: string;
  view: string;
  query: string;
  action: string;
  sort?: string;
  market?: string;
  propMarket?: string;
  onSport: (value: string) => void;
  onLeague: (value: string) => void;
  onView: (value: string) => void;
  onQuery: (value: string) => void;
  onAction: (value: string) => void;
  onSort?: (value: string) => void;
  onMarket?: (value: string) => void;
  onPropMarket?: (value: string) => void;
  actions?: ReactNode;
  zoneLabel?: string;
  serverTime?: string;
}) {
  // A sport the save does not have stays empty so the "not in this save" state can run.
  // The first sport is the fallback only when nothing was requested.
  const selectedSport = slate.sports.find((item) => item.label === sport) ?? (sport ? undefined : slate.sports[0]);
  const selectedLeague = selectedSport?.leagues.find((item) => item.label === league) ?? selectedSport?.leagues[0];
  useEffect(() => {
    const label = selectedLeague?.label;
    if (label) void loadLeague(label);
  }, [selectedLeague?.label]);
  // Placeholder collapse on Props. Local only; reset on a board change below.
  const [placeholdersOpen, setPlaceholdersOpen] = useState(false);
  const board = view === 'props' ? selectedLeague?.props : view === 'tickets' ? null : selectedLeague?.games;
  const boardRows = board?.rows ?? EMPTY_ROWS;
  const onGames = view === 'games';
  const onProps = view === 'props';
  const marketFacet = onGames && (MARKET_FACETS as readonly string[]).includes(market) ? market : '';
  // Prop markets are whatever this board priced, in first-appearance order.
  // A URL value naming none of them behaves like an unknown games facet:
  // it sanitizes to no facet, filters nothing, and is not an active filter.
  const propMarketOptions = useMemo(() => {
    const options: { key: string; label: string }[] = [];
    if (onProps) {
      for (const row of boardRows) {
        const key = marketKeyOf(row);
        if (!key || options.some((option) => option.key === key)) continue;
        options.push({ key, label: propMarketName(row) ?? key });
      }
    }
    return options;
  }, [onProps, boardRows]);
  const propMarketFacet = onProps && propMarketOptions.some((option) => option.key === propMarket) ? propMarket : '';
  const sortKey: GroupSort = (GROUP_SORTS as readonly string[]).includes(sort) ? (sort as GroupSort) : 'kickoff';
  const filterActive = query.trim() !== '' || action !== '' || marketFacet !== '' || propMarketFacet !== '';
  const filtered = filterActive;
  const rows = useMemo(() => {
    const queried = boardRows.filter((row) => matchesQuery(row, query) && matchesAction(row, action));
    const gamesRows = marketFacet ? queried.filter((row) => !row.legacy && row.market === marketFacet) : queried;
    return propMarketFacet ? gamesRows.filter((row) => marketKeyOf(row) === propMarketFacet) : gamesRows;
  }, [boardRows, query, action, marketFacet, propMarketFacet]);
  // Placeholder collapse (props only): zero-priced team blocks hide when the
  // board is mostly placeholders. Any filter lifts it; sort does not. The
  // board's own grouping is built once and shared by the stats and (while no
  // filter is on) the display rows, instead of regrouping on every render.
  const boardPropGroups = useMemo(() => (onProps ? groupPropRows(boardRows) : undefined), [onProps, boardRows]);
  const propStats = useMemo(
    () => (onProps && boardPropGroups ? propStatsFromGroups(boardRows, boardPropGroups) : null),
    [onProps, boardRows, boardPropGroups],
  );
  const propTotal = propStats ? propStats.priced + propStats.missing : 0;
  const collapseTrigger = Boolean(
    propStats &&
      propStats.missing > 0 &&
      (propStats.priced === 0 || (propTotal > 0 && propStats.missing / propTotal >= 0.5)),
  );
  // Partition before sorting so a partly hidden game's sort key comes from
  // its priced block, not from a placeholder first block (null metric).
  const groupedProps = useMemo(() => {
    if (!onProps) return undefined;
    return filterActive ? groupPropRows(rows) : boardPropGroups;
  }, [onProps, filterActive, rows, boardPropGroups]);
  const partitionedProps = useMemo(
    () => (onProps ? partitionPropGroups(groupedProps ?? []) : null),
    [onProps, groupedProps],
  );
  const hiddenPlaceholderRows = partitionedProps?.hiddenRows ?? 0;
  const collapseActive = collapseTrigger && !filterActive && !placeholdersOpen && hiddenPlaceholderRows > 0;
  const groups = useMemo(() => {
    if (onGames) return sortGroups(groupRows(rows, sport || selectedSport?.label || ''), sortKey);
    if (onProps)
      return sortGroups(collapseActive && partitionedProps ? partitionedProps.groups : (groupedProps ?? []), sortKey);
    return undefined;
  }, [onGames, onProps, rows, sortKey, sport, selectedSport?.label, collapseActive, partitionedProps, groupedProps]);
  const visibleCount = groups ? groups.reduce((count, group) => count + group.rows.length, 0) : rows.length;
  const showPlaceholderHead = onProps && collapseTrigger && !filterActive && hiddenPlaceholderRows > 0;
  const placeholderHeadText = !propStats
    ? ''
    : propStats.priced === 0
      ? `Books posted no priced props for ${selectedLeague?.label ?? league} in this run — ${hiddenPlaceholderRows} placeholder rows ${placeholdersOpen ? 'shown' : 'hidden'}`
      : `No priced props for ${propStats.missingTeams.length} ${propStats.missingTeams.length === 1 ? 'team' : 'teams'} in this run — ${hiddenPlaceholderRows} placeholder rows ${placeholdersOpen ? 'shown' : 'hidden'}`;
  const tickets = selectedLeague?.games.tickets ?? [];
  const ticketQuery = query.trim().toLowerCase();
  const matchedTickets = tickets.filter((ticket) => {
    if (!ticketQuery) return true;
    const haystack = [ticket.summary, ...ticket.legs.map((leg) => leg.team)].join(' ').toLowerCase();
    return haystack.includes(ticketQuery);
  });
  const searchId = useId();
  const titleId = useId();
  const propsListId = useId().replace(/:/g, '');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The dialog holds the row id, not the clicked object, so a refreshed slate
  // updates the open dialog and a row that left the board closes it.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Tickets have no board of their own: a leg opens its games row.
  const lookupRows = view === 'tickets' ? (selectedLeague?.games.rows ?? []) : boardRows;
  const selected = selectedId == null ? null : (lookupRows.find((row) => row.id === selectedId) ?? null);
  // A new board starts with placeholders collapsed again.
  useEffect(() => {
    setPlaceholdersOpen(false);
  }, [sport, league, view]);
  // A filter, a sport, a league, or a shorter tab can leave the scroller parked
  // below the new rows, so the board looks empty. Start it at the top again.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    window.scrollTo(0, 0);
    const main = document.getElementById('content');
    if (main) main.scrollTop = 0;
  }, [sport, league, view, query, action, sort, market, propMarket]);
  const closeDetail = useCallback(() => {
    const trigger = triggerRef.current;
    setSelectedId(null);
    trigger?.focus();
  }, []);
  const openRow = useCallback((row: RowDto, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    setSelectedId(row.id);
  }, []);

  // `/` moves focus to search from anywhere that is not a field. j, k, the arrows, Home, and End
  // walk the board rows; Enter on a focused row opens it through the button's own click.
  useEffect(() => {
    const inField = (el: HTMLElement | null) => {
      if (!el) return false;
      return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === '/') {
        if (selected != null || inField(event.target as HTMLElement | null)) return;
        const field = searchRef.current;
        if (!field) return;
        event.preventDefault();
        field.focus();
        return;
      }
      if (!['j', 'k', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      if (selected != null || inField(event.target as HTMLElement | null)) return;
      const target = event.target as HTMLElement | null;
      const nodes = Array.from(boardRef.current?.querySelectorAll<HTMLElement>('[data-decision-row]') ?? []);
      if (!nodes.length) return;
      const fromRow = target ? nodes.findIndex((node) => node === target) : -1;
      // On another control, such as a tab, the control keeps its own arrow keys.
      if (fromRow < 0 && target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
      const next = (() => {
        if (event.key === 'Home') return nodes[0];
        if (event.key === 'End') return nodes[nodes.length - 1];
        if (event.key === 'j' || event.key === 'ArrowDown')
          return nodes[fromRow < 0 ? 0 : Math.min(fromRow + 1, nodes.length - 1)];
        return nodes[fromRow < 0 ? nodes.length - 1 : Math.max(fromRow - 1, 0)];
      })();
      if (!next) return;
      event.preventDefault();
      next.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  const notices = splitWarnings([
    ...slate.warnings,
    `Records: ${slate.provenance === 'legacy' ? 'Stored text' : slate.provenance === 'mixed' ? 'Mixed records' : 'Structured'}`,
    `Times: ${zoneLabel}`,
  ]);
  // The board the source-health strip and the sticky bar describe: props on
  // the Props view, games otherwise (Tickets read the games board).
  const sourceBoard = view === 'props' ? selectedLeague?.props : selectedLeague?.games;
  const contextBits = [
    `Model ${slate.modelLabel ?? 'Not recorded'}`,
    slate.oddsSourceLabel ?? 'Not recorded',
    slate.oddsDay ? `${slate.oddsDay} Eastern` : 'Not recorded',
    sourceBoard?.quoteAge ? `Odds ${sourceBoard.quoteAge}` : 'Not recorded',
    slate.status,
  ];
  const phoneMeta = [
    slate.modelLabel ?? 'Model not recorded',
    slate.oddsSourceLabel ?? 'Source not recorded',
    slate.oddsDay ? `${slate.oddsDay} Eastern` : null,
    selectedLeague?.games.quoteAge ? `Odds ${selectedLeague.games.quoteAge}` : null,
    slate.status,
  ].filter((part): part is string => Boolean(part));

  return (
    <div className={styles.board} ref={boardRef}>
      <div className={styles.mast}>
        <header className={styles.summary}>
          <div className={styles.titleBlock}>
            <h1 key={sport || 'slate'} className={`${styles.title} ${shell.pageLine}`}>
              <span className={styles.kicker}>Slate</span>
              <span className={styles.sportName}>
                {sport || 'Saved'}
                {selectedLeague ? ` · ${selectedLeague.label}` : ''}
              </span>
            </h1>
            <p className={styles.phoneMeta}>
              {phoneMeta.map((part, index) => (
                <span key={`${index}-${part}`} className={styles.phoneBit}>
                  {index > 0 ? `· ${part}` : part}
                </span>
              ))}
            </p>
          </div>
          <div className={styles.summaryAside}>
            <CountStrip slate={slate} action={action} onAction={onAction} />
            {actions ? <div className={styles.tools}>{actions}</div> : null}
          </div>
          <dl className={styles.meta} data-pane="">
            <div>
              <dt>Odds source</dt>
              <dd>{slate.oddsSourceLabel ?? 'Not recorded'}</dd>
            </div>
            <div>
              <dt>Odds day</dt>
              <dd>{slate.oddsDay ? `${slate.oddsDay} Eastern` : 'Not recorded'}</dd>
            </div>
            <div>
              <dt>Run saved</dt>
              <dd>{slate.savedAt ? savedClock(slate.savedAt, displayTimeZone()) : 'Not recorded'}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{slate.status}</dd>
            </div>
            <div>
              <dt>Odds captured</dt>
              <dd>{selectedLeague?.games.quoteAge ?? 'Not recorded'}</dd>
            </div>
          </dl>
        </header>
        <SourceStrip slate={slate} board={sourceBoard} />
        {CRITICAL_STATUS.has(slate.status) ? (
          <p className={styles.status} role="status">
            This run is {slate.status}. Completed boards stay visible. It was not marked complete.
          </p>
        ) : null}
      </div>
      <div className={styles.contextBar} data-pane="" data-sticky="" aria-label="Run context">
        {contextBits.map((bit, index) => (
          <Fragment key={`${index}-${bit}`}>
            {index > 0 ? (
              <span className={styles.contextSep} aria-hidden="true">
                ·
              </span>
            ) : null}
            <span className={styles.contextBit}>{bit}</span>
          </Fragment>
        ))}
      </div>
      <div className={styles.mast}>
        <div className={styles.notice}>
          <DataNotice warnings={notices.all} critical={notices.critical} />
        </div>
        <nav className={styles.chooser} aria-label="Board">
          <div className={styles.sportBand}>
            <TabBar
              label="Sports"
              variant="sport"
              value={sport || selectedSport?.label || ''}
              options={sportChoices(slate.sports).map((label) => ({
                value: label,
                label,
                accent: SPORT_ACCENT[sportId(label)],
              }))}
              onChange={onSport}
              renderLabel={(option) => {
                const id = sportId(option.label);
                return (
                  <>
                    <SportIcon sport={id} style={{ color: SPORT_ACCENT[id] }} />
                    <span>{option.label}</span>
                  </>
                );
              }}
            />
          </div>
          {selectedSport ? (
            <div className={styles.boardBand} key={selectedSport.label}>
              {selectedSport.leagues.length > 1 ? (
                <TabBar
                  label="Leagues"
                  variant="league"
                  value={selectedLeague?.label ?? ''}
                  options={selectedSport.leagues.map((item) => ({
                    value: item.label,
                    label: item.label,
                    accent: SPORT_ACCENT[sportId(selectedSport.label)],
                  }))}
                  onChange={onLeague}
                />
              ) : selectedLeague ? (
                <p className={styles.leagueLabel}>{selectedLeague.label}</p>
              ) : null}
              <SegmentedControl
                label="View"
                value={view === 'props' || view === 'tickets' ? view : 'games'}
                options={[
                  { value: 'games', label: 'Games' },
                  { value: 'props', label: 'Props' },
                  { value: 'tickets', label: 'Tickets' },
                ]}
                onChange={onView}
              />
            </div>
          ) : null}
        </nav>
        {selectedSport ? (
          <form className={styles.filters} role="search" onSubmit={(event) => event.preventDefault()}>
            <label htmlFor={searchId}>
              Search
              <input
                id={searchId}
                ref={searchRef}
                data-glass="sunken"
                value={query}
                onChange={(event) => onQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  if (!query && !action) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onQuery('');
                  onAction('');
                  event.currentTarget.blur();
                }}
                placeholder="Team or player"
              />
            </label>
            {view === 'tickets' ? null : (
              <label>
                Action
                <select
                  data-glass="sunken"
                  value={action}
                  onChange={(event) => onAction(event.target.value)}
                  aria-label="Action"
                >
                  <option value="">Any action</option>
                  <option value="take">Take</option>
                  <option value="lean">Lean</option>
                  <option value="pass">Pass</option>
                  <option value="no-call">No call</option>
                </select>
              </label>
            )}
            {view === 'tickets' ? null : (
              <label>
                Sort
                <select
                  data-glass="sunken"
                  value={sortKey}
                  onChange={(event) => onSort?.(event.target.value)}
                  aria-label="Sort"
                >
                  <option value="kickoff">Kickoff</option>
                  <option value="implied">Implied</option>
                  <option value="relevance">Relevance</option>
                  <option value="confidence">Confidence</option>
                </select>
              </label>
            )}
            {onGames ? (
              <label>
                Market
                <select
                  data-glass="sunken"
                  value={marketFacet}
                  onChange={(event) => onMarket?.(event.target.value)}
                  aria-label="Market"
                >
                  <option value="">All markets</option>
                  <option value="moneyline">Moneyline</option>
                  <option value="spread">Spread</option>
                  <option value="total">Total</option>
                </select>
              </label>
            ) : null}
            {onProps ? (
              <label>
                Market
                <select
                  data-glass="sunken"
                  value={propMarketFacet}
                  onChange={(event) => onPropMarket?.(event.target.value)}
                  aria-label="Market"
                >
                  <option value="">All markets</option>
                  {propMarketOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {query || action || marketFacet || propMarketFacet ? (
              <Button
                variant="ghost"
                onClick={() => {
                  onQuery('');
                  onAction('');
                  onMarket?.('');
                  onPropMarket?.('');
                }}
              >
                Reset filters
              </Button>
            ) : null}
            <span className={styles.shown} aria-live="polite">
              {view === 'tickets'
                ? `${matchedTickets.length} ${matchedTickets.length === 1 ? 'ticket' : 'tickets'}`
                : filtered
                  ? `${rows.length} of ${boardRows.length} shown`
                  : collapseActive
                    ? `${visibleCount} shown · ${hiddenPlaceholderRows} placeholders hidden`
                    : `${rows.length} shown`}
            </span>
          </form>
        ) : null}
        {board &&
        (board.note || board.booksFailed?.length || (board.kind === 'props' && board.availability === 'failed')) ? (
          <BoardNote
            note={board.note}
            booksFailed={board.booksFailed}
            availability={board.availability}
            kind={board.kind}
          />
        ) : null}
      </div>
      <div className={styles.scroll} ref={scrollRef}>
        {!selectedSport ? (
          <StateView kind="empty" title={`${sport} is not in this save`} heading="p">
            <p>This run did not record a {sport} board. Nothing here was invented to fill the gap.</p>
          </StateView>
        ) : null}
        {selectedSport && view === 'tickets' ? (
          <TicketPanel
            tickets={matchedTickets}
            league={selectedLeague?.label ?? ''}
            sport={sport}
            onLegOpen={(decisionId, trigger) => {
              triggerRef.current = trigger;
              setSelectedId(decisionId);
            }}
            onShowTakes={() => {
              onView('games');
              onAction('take');
            }}
          />
        ) : null}
        {selectedSport && view !== 'tickets' ? (
          <>
            {!rows.length ? (
              <StateView kind="empty" title={filtered ? 'Nothing matches' : 'Nothing is listed'} heading="p">
                <p>
                  {filtered
                    ? 'Nothing in this view matches the filter. A slate with no tickets can still be a normal result.'
                    : `${selectedLeague?.label ?? selectedSport.label} has nothing on ${view === 'props' ? 'Props' : 'Games'}.`}
                </p>
              </StateView>
            ) : null}
            {showPlaceholderHead ? (
              <div className={styles.placeholderHead}>
                <p className={styles.placeholderText}>{placeholderHeadText}</p>
                <Button
                  variant="ghost"
                  aria-expanded={placeholdersOpen}
                  aria-controls={propsListId}
                  onClick={() => setPlaceholdersOpen((open) => !open)}
                >
                  {placeholdersOpen ? 'Hide placeholders' : `Show ${hiddenPlaceholderRows} placeholders`}
                </Button>
              </div>
            ) : null}
            <DecisionList
              id={onProps ? propsListId : undefined}
              label={view === 'props' ? 'Props' : 'Games'}
              rows={rows}
              groups={groups}
              propsMode={onProps && groups !== undefined}
              selectedId={selected?.id ?? null}
              staggerKey={`${selectedSport?.label ?? ''}|${selectedLeague?.label ?? ''}|${view}`}
              league={selectedLeague?.label ?? ''}
              sport={sport}
              query={query}
              onOpen={openRow}
            />
          </>
        ) : null}
        {serverTime ? (
          <p className={styles.server}>Server time at load: {savedClock(serverTime, displayTimeZone())}</p>
        ) : null}
      </div>
      <DetailDialog
        open={selected != null}
        titleId={titleId}
        title={
          selected ? (
            <DecisionTitle row={selected} titleId={titleId} league={selectedLeague?.label ?? ''} sport={sport} />
          ) : null
        }
        meta={selected && !selected.legacy ? <DecisionHeadMeta row={selected} /> : null}
        onClose={closeDetail}
      >
        {selected ? <DecisionDetail row={selected} league={selectedLeague?.label ?? ''} sport={sport} /> : null}
      </DetailDialog>
    </div>
  );
}

function FailedBookChips({ books }: { books: readonly string[] }) {
  return (
    <ul className={styles.failedBooks} aria-label="Books that didn't answer">
      {books.map((book) => (
        <li key={book}>
          <span className={styles.bookChip}>{book}</span>
        </li>
      ))}
    </ul>
  );
}

/** Which books answered this board. Hidden until the save recorded coverage. */
function SourceStrip({ slate, board }: { slate: SlateDto; board: BoardDto | undefined }) {
  if (!board || board.sourceHealth !== 'recorded') return null;
  const answered = board.booksAnswered ?? [];
  const failed = board.booksFailed ?? [];
  const empty = board.booksEmpty ?? [];
  const unsupported = board.booksUnsupported ?? [];
  const prefix =
    answered.length === 1 && board.sourceUsed === 'fanduel' && slate.oddsSource !== 'fanduel' ? 'FanDuel only · ' : '';
  const answeredText = answered.length ? `${answered.join(', ')} answered` : 'No book answered';
  return (
    <div className={styles.sourceStrip}>
      <span>
        {prefix}
        {answeredText}
      </span>
      {failed.length ? <FailedBookChips books={failed} /> : null}
      {empty.map((book) => (
        <span key={`empty-${book}`} className={styles.sourceSeg}>{`${book}: empty`}</span>
      ))}
      {unsupported.map((book) => (
        <span key={`unsupported-${book}`} className={styles.sourceSeg}>{`${book}: no market`}</span>
      ))}
    </div>
  );
}

function BoardNote({
  note,
  booksFailed,
  availability,
  kind,
}: {
  note: string | null;
  booksFailed?: readonly string[] | null;
  availability?: BoardDto['availability'];
  kind: BoardDto['kind'];
}) {
  const wide = useMinWidth(730);
  const failed = booksFailed ?? [];
  // A headline is state-derived only: failed books, or a props load that
  // failed. Otherwise the note renders exactly as it did.
  const headline = failed.length
    ? `${failed.join(', ')} didn't answer`
    : kind === 'props' && availability === 'failed'
      ? 'Props failed to load'
      : null;
  const fold = !note ? null : wide ? (
    <p className={styles.note}>{note}</p>
  ) : (
    <details className={styles.noteFold}>
      <summary className={styles.noteSummary}>
        <span className={styles.noteClamp}>{note}</span>
        <span className={styles.noteMore} />
      </summary>
    </details>
  );
  if (!headline) return fold;
  // The source strip above already chips the failed books; the headline
  // names them here without repeating the chips.
  return (
    <div className={styles.noteWrap}>
      <p className={styles.noteHeadline}>{headline}</p>
      {fold}
    </div>
  );
}

function CountStrip({
  slate,
  action,
  onAction,
}: {
  slate: SlateDto;
  action: string;
  onAction: (value: string) => void;
}) {
  if (slate.counts.legacy) return <p className={styles.unknown}>Run-wide counts: Not recorded</p>;
  const items = [
    ['Take', slate.counts.take, 'take'],
    ['Lean', slate.counts.lean, 'lean'],
    ['Pass', slate.counts.pass, 'pass'],
    ['No call', slate.counts.noCall, 'no-call'],
  ] as const;
  const badgeTone: Record<(typeof items)[number][2], BadgeTone> = {
    take: 'take',
    lean: 'lean',
    pass: 'pass',
    'no-call': 'call',
  };
  const actionLabels: Record<string, string> = {
    take: 'Take',
    lean: 'Lean',
    pass: 'Pass',
    'no-call': 'No call',
  };
  return (
    <>
      <ul className={styles.counts} aria-label="Run-wide counts">
        {items.map(([label, value, id]) => {
          const pressed = action === id;
          return (
            <li key={label} className={styles.count} data-glass="still">
              {/* The chip sets the action select; a second press clears it. */}
              <button
                type="button"
                className={styles.countChip}
                aria-pressed={pressed}
                onClick={() => onAction(pressed ? '' : id)}
              >
                <Badge tone={badgeTone[id]}>{label}</Badge>
                <span>{value == null ? 'Not recorded' : value}</span>
              </button>
            </li>
          );
        })}
        <li className={styles.count} data-glass="still" aria-label="Moneyline favorites on this run">
          <Badge tone="neutral">Favorites</Badge>
          <span>{slate.counts.favorites == null ? '–' : slate.counts.favorites}</span>
        </li>
        <li className={styles.count} data-glass="still">
          <Badge tone="neutral">Tickets</Badge>
          <span>{slate.counts.tickets == null ? 'Not recorded' : slate.counts.tickets}</span>
        </li>
      </ul>
      {action ? <p className={styles.filteredText}>Filtered: {actionLabels[action] ?? action}</p> : null}
    </>
  );
}
