import { useEffect, useId, useRef } from 'react';
import type { RowDto, SlateDto, TicketDto } from '../../../shared/contracts.js';
import styles from '../styles/ui.module.css';
import { actionClass, matchesAction, matchesQuery, rowAction, rowDetail, rowTitle } from './format';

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
}) {
  const selectedSport = slate.sports.find((item) => item.label === sport) ?? slate.sports[0];
  const selectedLeague = selectedSport?.leagues.find((item) => item.label === league) ?? selectedSport?.leagues[0];
  const board = view === 'props' ? selectedLeague?.props : view === 'tickets' ? null : selectedLeague?.games;
  const rows = (board?.rows ?? []).filter((row) => matchesQuery(row, query) && matchesAction(row, action));
  const searchId = useId();
  return (
    <div>
      <div className={styles.counts} aria-label="Slate counts">
        <span className={styles.chip}>{slate.provenance === 'legacy' ? 'Stored text' : slate.provenance === 'mixed' ? 'Mixed records' : 'Structured'}</span>
        <span className={styles.chip}>{slate.counts.legacy ? 'Counts not recorded' : `${slate.counts.take ?? 0} take · ${slate.counts.lean ?? 0} lean · ${slate.counts.pass ?? 0} pass`}</span>
        <span className={styles.chip}>{slate.counts.tickets == null ? 'Tickets not counted' : `${slate.counts.tickets} tickets`}</span>
        {selectedLeague?.games.quoteAge ? <span className={styles.chip}>Quotes {selectedLeague.games.quoteAge}</span> : <span className={styles.chip}>Quote age not recorded</span>}
      </div>
      {slate.warnings.map((warning) => <p key={warning} className={styles.note}>{warning}</p>)}
      <div className={styles.tabs} role="tablist" aria-label="Sports">
        {slate.sports.map((item) => (
          <button key={item.label} className={styles.tab} role="tab" aria-selected={item.label === selectedSport?.label} onClick={() => onSport(item.label)}>{item.label}</button>
        ))}
      </div>
      {selectedSport && selectedSport.leagues.length > 1 ? (
        <div className={styles.tabs} role="tablist" aria-label="Leagues">
          {selectedSport.leagues.map((item) => (
            <button key={item.label} className={styles.tab} role="tab" aria-selected={item.label === selectedLeague?.label} onClick={() => onLeague(item.label)}>{item.label}</button>
          ))}
        </div>
      ) : selectedLeague ? <p className={styles.meta}>{selectedSport?.label} · {selectedLeague.label}</p> : null}
      <div className={styles.tabs} role="tablist" aria-label="View">
        {['games', 'props', 'tickets'].map((item) => (
          <button key={item} className={styles.tab} role="tab" aria-selected={view === item} onClick={() => onView(item)}>{item[0]?.toUpperCase()}{item.slice(1)}</button>
        ))}
      </div>
      <form className={styles.filters} role="search">
        <label htmlFor={searchId}>Search
          <input id={searchId} value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Team or player" />
        </label>
        <label>Action
          <select value={action} onChange={(event) => onAction(event.target.value)} aria-label="Action">
            <option value="">Any action</option>
            <option value="take">Take</option>
            <option value="lean">Lean</option>
            <option value="pass">Pass</option>
            <option value="no-call">No call</option>
          </select>
        </label>
        <button type="button" className={styles.ghost} onClick={() => { onQuery(''); onAction(''); }}>Reset</button>
        <span className={styles.help}>{rows.length} shown</span>
      </form>
      {view === 'tickets' ? <TicketList tickets={selectedLeague?.games.tickets ?? []} /> : (
        <section className={styles.list} aria-label={view === 'props' ? 'Props' : 'Games'}>
          {board?.note ? <p className={styles.help}>{board.note}</p> : null}
          {!rows.length ? <p>Nothing in this view matches the filter. A slate with no tickets can still be a normal result.</p> : null}
          {rows.map((row, index) => <DecisionCard key={row.id} row={row} index={index} />)}
        </section>
      )}
    </div>
  );
}

function DecisionCard({ row, index }: { row: RowDto; index: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onClose = () => trigger.current?.focus();
    dialog.addEventListener('close', onClose);
    return () => dialog.removeEventListener('close', onClose);
  }, []);
  const tone = actionClass(row.legacy ? row.decisionText : row.action);
  return (
    <article className={styles.card} style={index < 12 ? { animationDelay: `${index * 45}ms` } : { animation: 'none' }}>
      <button ref={trigger} className={styles.row} onClick={() => ref.current?.showModal()}>
        <strong className={styles.match}>{rowTitle(row)}</strong>
        <span className={styles.sub}>{rowDetail(row)}</span>
        <span className={styles[tone]}>{row.legacy ? `Stored: ${rowAction(row)}` : rowAction(row)}</span>
      </button>
      <dialog ref={ref} className={styles.dialog} aria-label="Decision detail">
        <h2>{rowTitle(row)}</h2>
        {row.legacy ? <LegacyDetail row={row} /> : <StructuredDetail row={row} />}
        <button type="button" className={styles.button} onClick={() => ref.current?.close()}>Close</button>
      </dialog>
    </article>
  );
}

function LegacyDetail({ row }: { row: Extract<RowDto, { legacy: true }> }) {
  return (
    <div>
      <p>Stored legacy text. These cells were not turned into prices, confidence, or event ids.</p>
      <p><strong>Decision</strong> {row.decisionText}</p>
      <p><strong>Slip</strong> {row.slipText}</p>
      <p>{row.commentText}</p>
    </div>
  );
}

function StructuredDetail({ row }: { row: Extract<RowDto, { legacy: false }> }) {
  return (
    <div>
      <p>{row.eligibility}</p>
      <p><strong>Verification confidence</strong> {row.confidence == null ? 'not recorded' : row.confidence.toFixed(2)}. This is confidence in the verdict, not a win probability.</p>
      <p><strong>Verdict</strong> {row.verdict ?? 'not recorded'}</p>
      <p><strong>Rerank relevance</strong> {row.relevance == null ? 'not recorded' : row.relevance.toFixed(2)}</p>
      <p><strong>Quote</strong> {row.priceText ?? 'not recorded'} {row.book ? `at ${row.book}` : ''} {row.kickoffLabel}</p>
      <p><strong>Market implied</strong> {row.implied == null ? 'not recorded' : `${(row.implied * 100).toFixed(1)}%`}. The 0.60 gate uses the posted price, vig included.</p>
      <p>{row.comment}</p>
      {row.warning ? <p className={styles.error}>{row.warning}</p> : null}
    </div>
  );
}

function TicketList({ tickets }: { tickets: TicketDto[] }) {
  if (!tickets.length) return <p>No ticket cleared the gates. A ticket needs two moneyline legs the brief supports at 0.80 or better, one leg per game.</p>;
  return (
    <div className={styles.list}>
      {tickets.map((ticket, index) => (
        <article key={ticket.id} className={styles.card} style={{ animationDelay: `${index * 60}ms` }}>
          <h3>{ticket.summary || 'Saved ticket'}</h3>
          {ticket.legacy ? <p className={styles.help}>Hiding a row in this view does not change the saved ticket.</p> : (
            <ul>
              {ticket.legs.map((leg) => <li key={`${ticket.id}-${leg.team}`}>{leg.team} {leg.priceText} {leg.book ? `· ${leg.book}` : ''} {leg.kickoff ? `· ${leg.kickoff}` : ''}</li>)}
            </ul>
          )}
          <p>{ticket.marketProduct == null ? 'Market product was not recorded.' : `Market product ${(ticket.marketProduct * 100).toFixed(1)}%. Not a calibrated hit probability.`}</p>
          <p>{ticket.decimalProduct == null ? 'Decimal product was not recorded.' : `Quoted decimal product ${ticket.decimalProduct.toFixed(2)}x. Not a sportsbook parlay price.`}</p>
          {ticket.assumptions.map((line) => <p key={line} className={styles.help}>{line}</p>)}
          <button type="button" className={styles.ghost} onClick={() => void navigator.clipboard?.writeText([ticket.summary, ...ticket.assumptions].join('\n'))}>Copy ticket text</button>
        </article>
      ))}
    </div>
  );
}
