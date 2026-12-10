import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { RowDto, SlateDto } from '../../../shared/contracts.js';
import { Badge, type BadgeTone } from '../components/Badge';
import { Button } from '../components/Button';
import { DataNotice } from '../components/DataNotice';
import { DetailDialog } from '../components/DetailDialog';
import { EmptyState } from '../components/EmptyState';
import { SegmentedControl } from '../components/SegmentedControl';
import { SportIcon } from '../components/SportIcon';
import { TabBar } from '../components/TabBar';
import { useMotion } from '../motion/preferences';
import { SceneHost } from '../three/SceneHost';
import type { SceneHostProps } from '../three/contract';
import { sportId } from './sport-id';
import { displayTimeZone, kickoffText, matchesAction, matchesQuery, savedClock } from './format';
import { DecisionDetail, DecisionHeadMeta, DecisionTitle } from './slate/DecisionDetail';
import { DecisionList } from './slate/DecisionList';
import { splitWarnings } from './slate/notices';
import { sportChoices } from './slate/params';
import { TicketPanel } from './slate/TicketPanel';
import styles from './slate/slate.module.css';
import { useMinHeight, useMinWidth } from './slate/use-min-width';

const CRITICAL_STATUS = new Set(['partial', 'failed', 'cancelled', 'interrupted']);

export function SlateView({
  slate,
  sport,
  league,
  view,
  query,
  action,
  onSport,
  onLeague,
  onView,
  onQuery,
  onAction,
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
  onSport: (value: string) => void;
  onLeague: (value: string) => void;
  onView: (value: string) => void;
  onQuery: (value: string) => void;
  onAction: (value: string) => void;
  actions?: ReactNode;
  zoneLabel?: string;
  serverTime?: string;
}) {
  // A sport the save does not have stays empty so the "not in this save" state can run.
  // The first sport is the fallback only when nothing was requested.
  const selectedSport = slate.sports.find((item) => item.label === sport) ?? (sport ? undefined : slate.sports[0]);
  const selectedLeague = selectedSport?.leagues.find((item) => item.label === league) ?? selectedSport?.leagues[0];
  const board = view === 'props' ? selectedLeague?.props : view === 'tickets' ? null : selectedLeague?.games;
  const boardRows = board?.rows ?? [];
  const rows = boardRows.filter((row) => matchesQuery(row, query) && matchesAction(row, action));
  const filtered = query.trim() !== '' || action !== '';
  const tickets = selectedLeague?.games.tickets ?? [];
  const ticketQuery = query.trim().toLowerCase();
  const matchedTickets = tickets.filter((ticket) => {
    if (!ticketQuery) return true;
    const haystack = [ticket.summary, ...ticket.legs.map((leg) => leg.team)].join(' ').toLowerCase();
    return haystack.includes(ticketQuery);
  });
  const searchId = useId();
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The dialog holds the row id, not the clicked object, so a refreshed slate
  // updates the open dialog and a row that left the board closes it.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId == null ? null : boardRows.find((row) => row.id === selectedId) ?? null;
  // A filter, a sport, a league, or a shorter tab can leave the scroller parked
  // below the new rows, so the board looks empty. Start it at the top again.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    window.scrollTo(0, 0);
    const main = document.getElementById('content');
    if (main) main.scrollTop = 0;
  }, [sport, league, view, query, action]);
  const closeDetail = useCallback(() => {
    const trigger = triggerRef.current;
    setSelectedId(null);
    trigger?.focus();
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
        if (event.key === 'j' || event.key === 'ArrowDown') return nodes[fromRow < 0 ? 0 : Math.min(fromRow + 1, nodes.length - 1)];
        return nodes[fromRow < 0 ? nodes.length - 1 : Math.max(fromRow - 1, 0)];
      })();
      if (!next) return;
      event.preventDefault();
      next.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  const motion = useMotion();
  const wide = useMinWidth(900);
  const tall = useMinHeight(800);
  const inlineScene = wide && tall;
  const scene: Omit<SceneHostProps, 'mode' | 'ticket' | 'selectedLegId' | 'onSelectLeg'> = {
    sport: sportId(sport || selectedSport?.label || ''),
    motion: { mode: motion.resolved, paused: motion.paused, enabled: motion.threeD },
    quality: wide ? 'desktop' : 'mobile',
    presentation: inlineScene ? 'inline' : 'collapsed',
  };
  const notices = splitWarnings(slate.warnings);
  const showScene = view !== 'tickets';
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
      <header className={!showScene ? undefined : inlineScene ? styles.summary : wide ? styles.summaryCompact : styles.summaryFlat}>
        <div className={styles.summaryText}>
          <h1 className={styles.title}>
            <span className={styles.kicker}>Slate</span>
            <span className={styles.sportName}>{sport || 'Saved'}{selectedLeague ? ` · ${selectedLeague.label}` : ''}</span>
          </h1>
          <p className={styles.model}>Model {slate.modelLabel ?? 'Not recorded'}</p>
          <p className={styles.phoneMeta}>
            {phoneMeta.map((part, index) => (
              <span key={`${index}-${part}`} className={styles.phoneBit}>{index > 0 ? `· ${part}` : part}</span>
            ))}
          </p>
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
              <dt>Times</dt>
              <dd>{zoneLabel}</dd>
            </div>
            <div>
              <dt>Odds captured</dt>
              <dd>{selectedLeague?.games.quoteAge ?? 'Not recorded'}</dd>
            </div>
            <div>
              <dt>Records</dt>
              <dd>{slate.provenance === 'legacy' ? 'Stored text' : slate.provenance === 'mixed' ? 'Mixed records' : 'Structured'}</dd>
            </div>
          </dl>
          <CountStrip slate={slate} action={action} onAction={onAction} />
          {actions ? <div className={styles.tools}>{actions}</div> : null}
        </div>
        {showScene ? (
          <div className={inlineScene ? styles.sceneSlot : styles.sceneSlotCollapsed}>
            <SceneHost {...scene} mode="sport" ticket={null} selectedLegId={null} />
          </div>
        ) : null}
      </header>
      {CRITICAL_STATUS.has(slate.status) ? (
        <p className={styles.status} role="status">This run is {slate.status}. Completed boards stay visible. It was not marked complete.</p>
      ) : null}
      <div className={styles.notice}><DataNotice warnings={notices.all} critical={notices.critical} /></div>
      <nav className={styles.chooser} aria-label="Board">
        <div className={styles.sportBand}>
          <TabBar
            label="Sports"
            variant="sport"
            value={sport || selectedSport?.label || ''}
            options={sportChoices(slate.sports).map((label) => ({ value: label, label }))}
            onChange={onSport}
            renderLabel={(option) => (
              <>
                <SportIcon sport={sportId(option.label)} />
                <span>{option.label}</span>
              </>
            )}
          />
        </div>
        {selectedSport ? (
          <div className={styles.boardBand} key={selectedSport.label}>
            {selectedSport.leagues.length > 1 ? (
              <TabBar
                label="Leagues"
                variant="league"
                value={selectedLeague?.label ?? ''}
                options={selectedSport.leagues.map((item) => ({ value: item.label, label: item.label }))}
                onChange={onLeague}
              />
            ) : selectedLeague ? <p className={styles.leagueLabel}>{selectedLeague.label}</p> : null}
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
      {selectedSport ? <form className={styles.filters} role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor={searchId}>Search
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
              onQuery('');
              onAction('');
              event.currentTarget.blur();
            }}
            placeholder="Team or player"
          />
        </label>
        {view === 'tickets' ? null : (
          <label>Action
            <select data-glass="sunken" value={action} onChange={(event) => onAction(event.target.value)} aria-label="Action">
              <option value="">Any action</option>
              <option value="take">Take</option>
              <option value="lean">Lean</option>
              <option value="pass">Pass</option>
              <option value="no-call">No call</option>
            </select>
          </label>
        )}
        {query || action ? <Button variant="ghost" onClick={() => { onQuery(''); onAction(''); }}>Reset filters</Button> : null}
        <span className={styles.shown} aria-live="polite">
          {view === 'tickets'
            ? `${matchedTickets.length} ${matchedTickets.length === 1 ? 'ticket' : 'tickets'}`
            : filtered ? `${rows.length} of ${boardRows.length} shown` : `${rows.length} shown`}
        </span>
      </form> : null}
      </div>
      <div className={styles.scroll} ref={scrollRef}>
        {!selectedSport ? (
          <EmptyState title={`${sport} is not in this save`} heading="p">
            <p>This run did not record a {sport} board. Nothing here was invented to fill the gap.</p>
          </EmptyState>
        ) : null}
        {selectedSport && view === 'tickets' ? <TicketPanel tickets={matchedTickets} scene={scene} league={selectedLeague?.label ?? ''} sport={sport} /> : null}
        {selectedSport && view !== 'tickets' ? (
          <>
            {!rows.length ? (
              <EmptyState title={query || action ? 'Nothing matches' : 'Nothing is listed'} heading="p">
                <p>{query || action
                  ? 'Nothing in this view matches the filter. A slate with no tickets can still be a normal result.'
                  : `${selectedLeague?.label ?? selectedSport.label} has nothing on ${view === 'props' ? 'Props' : 'Games'}.`}</p>
              </EmptyState>
            ) : null}
            <DecisionList
              label={view === 'props' ? 'Props' : 'Games'}
              rows={rows}
              note={board?.note ?? null}
              selectedId={selected?.id ?? null}
              staggerKey={`${selectedSport?.label ?? ''}|${selectedLeague?.label ?? ''}|${view}`}
              league={selectedLeague?.label ?? ''}
              sport={sport}
              query={query}
              onOpen={(row, trigger) => {
                triggerRef.current = trigger;
                setSelectedId(row.id);
              }}
            />
          </>
        ) : null}
        {serverTime ? <p className={styles.server}>Server time at load: {savedClock(serverTime, displayTimeZone())}</p> : null}
      </div>
      <DetailDialog
        open={selected != null}
        titleId={titleId}
        title={selected ? <DecisionTitle row={selected} titleId={titleId} league={selectedLeague?.label ?? ''} sport={sport} /> : null}
        meta={selected && !selected.legacy ? <DecisionHeadMeta row={selected} /> : null}
        onClose={closeDetail}
      >
        {selected ? <DecisionDetail row={selected} league={selectedLeague?.label ?? ''} sport={sport} /> : null}
      </DetailDialog>
    </div>
  );
}

function CountStrip({ slate, action, onAction }: { slate: SlateDto; action: string; onAction: (value: string) => void }) {
  if (slate.counts.legacy) return <p className={styles.unknown}>Run-wide counts: Not recorded</p>;
  const items = [
    ['Take', slate.counts.take, 'take'],
    ['Lean', slate.counts.lean, 'lean'],
    ['Pass', slate.counts.pass, 'pass'],
    ['No call', slate.counts.noCall, 'no-call'],
    ['Tickets', slate.counts.tickets, 'neutral'],
  ] as const;
  const badgeTone: Record<(typeof items)[number][2], BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', 'no-call': 'call', neutral: 'neutral' };
  return (
    <ul className={styles.counts} aria-label="Run-wide counts">
      {items.map(([label, value, id]) => {
        if (id === 'neutral') {
          return (
            <li key={label} className={styles.count} data-glass="still">
              <Badge tone="neutral">{label}</Badge>
              <span>{value == null ? 'Not recorded' : value}</span>
            </li>
          );
        }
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
    </ul>
  );
}
