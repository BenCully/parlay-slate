import { Fragment, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { BoardDto, RowDto, SlateDto } from '../../../shared/contracts.js';
import { gameStarters } from '../../../shared/starters.js';
import { weatherOffForLeague } from '../../../shared/weather.js';
import { Badge, type BadgeTone } from '../components/Badge';
import { Button, ButtonLink } from '../components/Button';
import { Chip } from '../components/Chip';
import { DataNotice } from '../components/DataNotice';
import { DetailDialog } from '../components/DetailDialog';
import { SportIcon } from '../components/SportIcon';
import { StateView } from '../components/StateView';
import { TabBar } from '../components/TabBar';
import shell from '../styles/ui.module.css';
import { trackUsage, usageSport } from '../telemetry/usage';
import {
  actionClass,
  displayTimeZone,
  marketKeyOf,
  matchesAction,
  matchesQuery,
  propMarketName,
  savedClock,
} from './format';
import { loadLeague } from './slate/crests';
import { DecisionDetail, DecisionHeadMeta, DecisionTitle } from './slate/DecisionDetail';
import { DecisionList } from './slate/DecisionList';
import { GROUP_SORTS, type GroupSort, groupRows, MARKET_FACETS, sortGroups } from './slate/grouping';
import { splitWarnings } from './slate/notices';
import { leagueTakeTicketCounts, sportChoices, sportTakeTicketCounts, takeTicketSuffix } from './slate/params';
import { groupPropRows, partitionPropGroups, propStatsFromGroups } from './slate/props-grouping';
import styles from './slate/slate.module.css';
import { TicketPanel } from './slate/TicketPanel';
import { useMinWidth } from './slate/use-min-width';
import { gameWeather, WeatherBadge, WeatherPanel } from './slate/WeatherFacts';
import { SPORT_ACCENT } from './sport-accent';
import { sportId } from './sport-id';

const CRITICAL_STATUS = new Set(['partial', 'failed', 'cancelled', 'interrupted']);

// Stable empty rows so memoized derivations keyed on boardRows do not bust
// on every render of a board-less view.
const EMPTY_ROWS: RowDto[] = [];

function legacyUsageDecision(text: string): 'take' | 'lean' | 'pass' | 'no_call' {
  const kind = actionClass(text);
  if (kind === 'take' || kind === 'lean') return kind;
  if (kind === 'call') return 'no_call';
  return 'pass';
}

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
  // Props never offers Relevance (no meter there); a stale URL value falls back to Kickoff.
  const propsSortKey: GroupSort = sortKey === 'relevance' ? 'kickoff' : sortKey;
  const clearFilters = () => {
    onQuery('');
    onAction('');
    onMarket?.('');
    onPropMarket?.('');
    onSort?.('kickoff');
  };
  const firstSportLabel = slate.sports[0]?.label;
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
      return sortGroups(
        collapseActive && partitionedProps ? partitionedProps.groups : (groupedProps ?? []),
        propsSortKey,
      );
    return undefined;
  }, [
    onGames,
    onProps,
    rows,
    sortKey,
    propsSortKey,
    sport,
    selectedSport?.label,
    collapseActive,
    partitionedProps,
    groupedProps,
  ]);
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: sport/league/view are the board-change triggers for the reset
  useEffect(() => {
    setPlaceholdersOpen(false);
  }, [sport, league, view]);
  // A filter, a sport, a league, or a shorter tab can leave the scroller parked
  // below the new rows, so the board looks empty. Start it at the top again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the listed filters are the scroll-reset triggers on board changes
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
  const openRow = useCallback(
    (row: RowDto, trigger: HTMLButtonElement) => {
      triggerRef.current = trigger;
      setSelectedId(row.id);
      const decision = row.legacy
        ? legacyUsageDecision(row.decisionText)
        : row.action === 'take' || row.action === 'lean'
          ? row.action
          : row.action === 'no-call' || row.action === 'no-line'
            ? 'no_call'
            : 'pass';
      trackUsage('bet_detail_opened', { decision, sport: usageSport(sport) });
    },
    [sport],
  );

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
      const fromRow = target ? nodes.indexOf(target) : -1;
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

  const runSavedClock = slate.savedAt ? savedClock(slate.savedAt, displayTimeZone()) : null;
  const notices = splitWarnings([
    ...slate.warnings,
    `Records: ${slate.provenance === 'legacy' ? 'Stored text' : slate.provenance === 'mixed' ? 'Mixed records' : 'Structured'}`,
    `Times: ${zoneLabel}${runSavedClock ? ` · Run saved ${runSavedClock}` : ''}`,
    ...(runSavedClock ? [] : ['Run saved: not recorded']),
  ]);
  // The board the source-health strip and the sticky bar describe: props on
  // the Props view, games otherwise (Tickets read the games board).
  const sourceBoard = view === 'props' ? selectedLeague?.props : selectedLeague?.games;
  const forecastOff = weatherOffForLeague(slate.weather?.games, selectedLeague?.label ?? '');
  const contextItems = [
    { id: 'model', text: slate.modelLabel ? `Model ${slate.modelLabel}` : 'Model not recorded' },
    { id: 'source', text: slate.oddsSourceLabel ?? 'Source not recorded' },
    {
      id: 'day',
      text: slate.oddsDay
        ? slate.oddsDayFromSavedAt
          ? `Saved day ${slate.oddsDay} Eastern (odds capture not recorded)`
          : `${slate.oddsDay} Eastern`
        : 'Odds day not recorded',
    },
    { id: 'captured', text: `Odds captured: ${sourceBoard?.quoteAge ?? 'not recorded'}` },
    { id: 'status', text: slate.status },
  ];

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
          </div>
          <div className={styles.summaryAside}>
            <CountStrip
              slate={slate}
              action={action}
              onAction={onAction}
              ticketsActive={view === 'tickets'}
              onTickets={() => onView('tickets')}
            />
            {actions ? <div className={styles.tools}>{actions}</div> : null}
          </div>
        </header>
        <SourceStrip slate={slate} board={sourceBoard} />
        {CRITICAL_STATUS.has(slate.status) ? (
          <DataNotice
            warnings={[]}
            critical={[`This run is ${slate.status}. Completed boards stay visible. It was not marked complete.`]}
          />
        ) : null}
      </div>
      <section className={styles.contextBar} data-pane="" data-sticky="" aria-label="Run context">
        {contextItems.map((item, index) => (
          <Fragment key={item.id}>
            {index > 0 ? (
              <span className={styles.contextSep} aria-hidden="true">
                ·
              </span>
            ) : null}
            <span className={styles.contextBit}>{item.text}</span>
          </Fragment>
        ))}
        <span className={styles.contextSep} aria-hidden="true">
          ·
        </span>
        {slate.weather && !forecastOff ? (
          <WeatherBadge weather={slate.weather} />
        ) : (
          <span className={styles.contextBit}>Weather off</span>
        )}
      </section>
      {slate.weather && !forecastOff ? <WeatherPanel weather={slate.weather} /> : null}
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
                const found = slate.sports.find((item) => item.label === option.label);
                const suffix = takeTicketSuffix(sportTakeTicketCounts(found));
                return (
                  <>
                    <SportIcon sport={id} style={{ color: SPORT_ACCENT[id] }} />
                    <span className={found ? undefined : styles.sportAbsent}>
                      <span>{option.label}</span>
                      {suffix ? <span className={styles.tabCount}>{suffix}</span> : null}
                      {found ? null : <span className={styles.tabAbsentNote}> · not in this run</span>}
                    </span>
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
                  renderLabel={(option) => {
                    const found = selectedSport.leagues.find((item) => item.label === option.value);
                    const suffix = takeTicketSuffix(leagueTakeTicketCounts(found));
                    return (
                      <>
                        <span>{option.label}</span>
                        {suffix ? <span className={styles.tabCount}>{suffix}</span> : null}
                      </>
                    );
                  }}
                />
              ) : selectedLeague ? (
                <p className={styles.leagueLabel}>{selectedLeague.label}</p>
              ) : null}
              <TabBar
                variant="segment"
                label="View"
                value={view === 'props' || view === 'tickets' ? view : 'games'}
                options={[
                  { value: 'games', label: 'Games', panelId: 'slate-board' },
                  { value: 'props', label: 'Props', panelId: propsListId },
                  { value: 'tickets', label: 'Tickets' },
                ]}
                onChange={onView}
              />
            </div>
          ) : null}
        </nav>
        {selectedSport ? (
          // biome-ignore lint/a11y/useSemanticElements: the form carries the submit handler; role="search" on it is the search landmark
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
                Sort
                <select
                  data-glass="sunken"
                  value={onProps ? propsSortKey : sortKey}
                  onChange={(event) => onSort?.(event.target.value)}
                  aria-label="Sort"
                >
                  <option value="kickoff">Kickoff</option>
                  <option value="implied">{onProps ? 'Price chance' : 'Implied'}</option>
                  {onProps ? null : <option value="relevance">Relevance</option>}
                  <option value="confidence">{onProps ? 'Check score' : 'Confidence'}</option>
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
              <Button variant="ghost" onClick={clearFilters}>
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
          <StateView
            kind="empty"
            title={`${sport} is not in this save`}
            heading="p"
            action={
              firstSportLabel ? (
                <Button variant="ghost" onClick={() => onSport(firstSportLabel)}>
                  Go to {firstSportLabel}
                </Button>
              ) : (
                <ButtonLink to="/runs/new" variant="ghost">
                  New run
                </ButtonLink>
              )
            }
          >
            <p>This run did not record a {sport} board. Nothing here was invented to fill the gap.</p>
          </StateView>
        ) : null}
        {selectedSport && view === 'tickets' ? (
          <>
            {action ? <p className={styles.filteredText}>Action filter does not apply to tickets.</p> : null}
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
          </>
        ) : null}
        {selectedSport && view !== 'tickets' ? (
          <>
            {!rows.length ? (
              <StateView
                kind="empty"
                title={filtered ? 'Nothing matches' : 'Nothing is listed'}
                heading="p"
                action={
                  filtered ? (
                    <Button onClick={clearFilters}>Clear search and filters</Button>
                  ) : tickets.length ? (
                    <Button variant="ghost" onClick={() => onView('tickets')}>
                      See Tickets
                    </Button>
                  ) : (
                    <ButtonLink to="/runs/new" variant="ghost">
                      New run
                    </ButtonLink>
                  )
                }
              >
                <p>
                  {filtered
                    ? query.trim()
                      ? `Nothing matches "${query}". Try a team or player name.`
                      : 'Nothing matches the current filters.'
                    : `${selectedLeague?.label ?? selectedSport.label} has no ${view === 'props' ? 'Props' : 'Games'} in this run.`}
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
              id={onProps ? propsListId : 'slate-board'}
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
              weatherGames={slate.weather?.games}
              starterGames={slate.starters?.games}
            />
          </>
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
        {selected ? (
          <DecisionDetail
            row={selected}
            league={selectedLeague?.label ?? ''}
            sport={sport}
            weatherOff={forecastOff}
            weatherGame={selected.legacy ? undefined : gameWeather(slate.weather?.games, selected.eventId)}
            starterGame={selected.legacy ? undefined : gameStarters(slate.starters?.games, selected.eventId)}
          />
        ) : null}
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
  if (board?.sourceHealth !== 'recorded') return null;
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
  ticketsActive,
  onTickets,
}: {
  slate: SlateDto;
  action: string;
  onAction: (value: string) => void;
  ticketsActive: boolean;
  onTickets: () => void;
}) {
  const items = [
    { label: 'Take', id: 'take', value: slate.counts.take, description: 'passed every check' },
    { label: 'Lean', id: 'lean', value: slate.counts.lean, description: 'model agrees, score under the bar' },
    { label: 'Pass', id: 'pass', value: slate.counts.pass, description: "don't bet" },
    { label: 'No call', id: 'no-call', value: slate.counts.noCall, description: "model didn't answer" },
  ] as const;
  const badgeTone: Record<(typeof items)[number]['id'], BadgeTone> = {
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
        {items.map((item) => (
          <li key={item.label} className={`${styles.count} ${styles.countFilter}`} data-glass="still">
            {/* The chips are the Action filter; a second press clears it.
                No aria-label: the visible badge + count are the name, and an
                sr span carries the plain-language meaning behind them, so the
                name can never drift from the visible text (WCAG 2.5.3). */}
            <Chip pressed={action === item.id} onPressedChange={(pressed) => onAction(pressed ? item.id : '')}>
              <Badge tone={badgeTone[item.id]}>{item.label}</Badge>
              {slate.counts.legacy ? null : <span>{item.value ?? 'Not recorded'}</span>}
              <span className="sr">{` — ${item.description}`}</span>
            </Chip>
          </li>
        ))}
        <li
          className={`${styles.count} ${styles.countPlain}`}
          data-glass="still"
          aria-label="Moneyline favorites on this run"
        >
          <Badge tone="neutral">Favorites</Badge>
          <span>{slate.counts.favorites == null ? '–' : slate.counts.favorites}</span>
        </li>
        <li className={styles.count} data-glass="still">
          <button
            type="button"
            className={styles.countChip}
            // No aria-label: the name comes from the visible text, so it can
            // never drift from it (WCAG 2.5.3, axe label-content-name-mismatch).
            aria-current={ticketsActive ? 'true' : undefined}
            onClick={onTickets}
          >
            <Badge tone="neutral">Tickets</Badge>
            <span>{slate.counts.tickets == null ? 'Not recorded' : slate.counts.tickets}</span>
          </button>
        </li>
      </ul>
      {slate.counts.legacy ? <p className={styles.unknown}>Run-wide counts: Not recorded</p> : null}
      {action && !ticketsActive ? (
        <p className={styles.filteredText}>Filtered: {actionLabels[action] ?? action}</p>
      ) : null}
    </>
  );
}
