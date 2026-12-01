import { useCallback, useId, useRef, useState, type ReactNode } from 'react';
import type { RowDto, SlateDto } from '../../../shared/contracts.js';
import { Badge } from '../components/Badge';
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
import { matchesAction, matchesQuery, savedClock } from './format';
import { DecisionDetail, DecisionTitle } from './slate/DecisionDetail';
import { DecisionList } from './slate/DecisionList';
import { splitWarnings } from './slate/notices';
import { sportChoices } from './slate/params';
import { TicketPanel } from './slate/TicketPanel';
import styles from './slate/slate.module.css';
import { useMinWidth } from './slate/use-min-width';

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
  const selectedSport = slate.sports.find((item) => item.label === sport) ?? slate.sports[0];
  const selectedLeague = selectedSport?.leagues.find((item) => item.label === league) ?? selectedSport?.leagues[0];
  const board = view === 'props' ? selectedLeague?.props : view === 'tickets' ? null : selectedLeague?.games;
  const rows = (board?.rows ?? []).filter((row) => matchesQuery(row, query) && matchesAction(row, action));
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
  const [selected, setSelected] = useState<RowDto | null>(null);
  const closeDetail = useCallback(() => {
    const trigger = triggerRef.current;
    setSelected(null);
    trigger?.focus();
  }, []);
  const motion = useMotion();
  const wide = useMinWidth(900);
  const scene: Omit<SceneHostProps, 'mode' | 'ticket' | 'selectedLegId' | 'onSelectLeg'> = {
    sport: sportId(sport || selectedSport?.label || ''),
    motion: { mode: motion.resolved, paused: motion.paused, enabled: motion.threeD },
    quality: wide ? 'desktop' : 'mobile',
    presentation: wide ? 'inline' : 'collapsed',
  };
  const notices = splitWarnings(slate.warnings);
  const showScene = view !== 'tickets';

  return (
    <div className={styles.board}>
      <header className={showScene ? styles.summary : undefined}>
        <div className={styles.summaryText}>
          <h1 className={styles.title}>
            <span className={styles.kicker}>Slate</span>
            <span className={styles.sportName}>{sport || 'Saved'}{selectedLeague ? ` · ${selectedLeague.label}` : ''}</span>
          </h1>
          <p className={styles.model}>Model {slate.modelLabel ?? 'Not recorded'}</p>
          <p className={styles.phoneMeta}>
            {[
              slate.modelLabel ?? 'Model not recorded',
              slate.oddsSourceLabel ?? 'Source not recorded',
              slate.oddsDay ? `${slate.oddsDay} Eastern` : null,
              selectedLeague?.games.quoteAge ? `Quotes ${selectedLeague.games.quoteAge}` : null,
              slate.status,
            ].filter(Boolean).join(' · ')}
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
              <dt>Saved</dt>
              <dd>{slate.savedAt ? savedClock(slate.savedAt) : 'Not recorded'}</dd>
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
              <dt>Quote age</dt>
              <dd>{selectedLeague?.games.quoteAge ?? 'Not recorded'}</dd>
            </div>
            <div>
              <dt>Records</dt>
              <dd>{slate.provenance === 'legacy' ? 'Stored text' : slate.provenance === 'mixed' ? 'Mixed records' : 'Structured'}</dd>
            </div>
          </dl>
          <CountStrip slate={slate} />
          {actions ? <div className={styles.tools}>{actions}</div> : null}
        </div>
        {showScene ? (
          <div className={styles.sceneSlot}>
            <SceneHost {...scene} mode="sport" ticket={null} selectedLegId={null} />
          </div>
        ) : null}
      </header>
      {CRITICAL_STATUS.has(slate.status) ? (
        <p className={styles.status} role="status">This run is {slate.status}. Completed boards stay visible. It was not marked complete.</p>
      ) : null}
      <div className={styles.notice}><DataNotice warnings={notices.all} critical={notices.critical} /></div>
      <div className={styles.nav}>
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
        {selectedSport && selectedSport.leagues.length > 1 ? (
          <TabBar
            label="Leagues"
            variant="league"
            value={selectedLeague?.label ?? ''}
            options={selectedSport.leagues.map((item) => ({ value: item.label, label: item.label }))}
            onChange={onLeague}
          />
        ) : selectedLeague ? <p className={styles.leagueLabel}>{selectedLeague.label}</p> : null}
        {selectedSport ? <SegmentedControl
          label="View"
          value={view === 'props' || view === 'tickets' ? view : 'games'}
          options={[
            { value: 'games', label: 'Games' },
            { value: 'props', label: 'Props' },
            { value: 'tickets', label: 'Tickets' },
          ]}
          onChange={onView}
        /> : null}
      </div>
      {!selectedSport ? (
        <EmptyState title={`${sport} is not in this save`} heading="p">
          <p>This run did not record a {sport} board. Nothing here was invented to fill the gap.</p>
        </EmptyState>
      ) : null}
      {selectedSport ? <form className={styles.filters} role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor={searchId}>Search
          <input id={searchId} data-glass="sunken" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Team or player" />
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
        <Button variant="ghost" onClick={() => { onQuery(''); onAction(''); }}>Reset filters</Button>
        <span className={styles.shown} aria-live="polite">
          {view === 'tickets' ? `${matchedTickets.length} ${matchedTickets.length === 1 ? 'ticket' : 'tickets'}` : `${rows.length} shown`}
        </span>
      </form> : null}
      {selectedSport && view === 'tickets' ? <TicketPanel tickets={matchedTickets} scene={scene} league={selectedLeague?.label ?? ''} sport={sport} /> : null}
      {selectedSport && view !== 'tickets' ? (
        <>
          {!rows.length ? (
            <EmptyState title={query || action ? 'Nothing matches' : 'Nothing is listed'} heading="p">
              <p>{query || action ? 'Nothing in this view matches the filter. A slate with no tickets can still be a normal result.' : 'Nothing is listed in this view.'}</p>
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
            onOpen={(row, trigger) => {
              triggerRef.current = trigger;
              setSelected(row);
            }}
          />
        </>
      ) : null}
      <DetailDialog
        open={selected != null}
        titleId={titleId}
        title={selected ? <DecisionTitle row={selected} titleId={titleId} league={selectedLeague?.label ?? ''} sport={sport} /> : null}
        onClose={closeDetail}
      >
        {selected ? <DecisionDetail row={selected} league={selectedLeague?.label ?? ''} sport={sport} /> : null}
      </DetailDialog>
      {serverTime ? <p className={styles.server}>Server time at load: {serverTime}</p> : null}
    </div>
  );
}

function CountStrip({ slate }: { slate: SlateDto }) {
  if (slate.counts.legacy) return <p className={styles.unknown}>Run-wide counts: Not recorded</p>;
  const items = [
    ['Take', slate.counts.take, 'take'],
    ['Lean', slate.counts.lean, 'lean'],
    ['Pass', slate.counts.pass, 'pass'],
    ['No call', slate.counts.noCall, 'call'],
    ['Tickets', slate.counts.tickets, 'neutral'],
  ] as const;
  return (
    <ul className={styles.counts} aria-label="Run-wide counts">
      {items.map(([label, value, tone]) => (
        <li key={label} className={styles.count} data-glass="still">
          <Badge tone={tone === 'neutral' ? 'neutral' : tone}>{label}</Badge>
          <span>{value == null ? 'Not recorded' : value}</span>
        </li>
      ))}
    </ul>
  );
}
