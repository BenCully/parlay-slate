import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { analyticsGate, analyticsOverview, ApiError } from '../../app/api';
import { EmptyState } from '../../components/EmptyState';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Skeleton } from '../../components/Skeleton';
import { SportIcon } from '../../components/SportIcon';
import shell from '../../styles/ui.module.css';
import { sportId, type SportId } from '../sport-id';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { pct, points, record, units, verdictText } from './analytics-format';
import { SPORT_ACCENT } from './sport-accent';
import styles from './analytics.module.css';

function searchOf(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const key of ['from', 'to', 'model', 'scope', 'groupBy']) {
    const value = params.get(key);
    if (value) next.set(key, value);
  }
  return next.toString();
}

export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const search = searchOf(params);
  const [mode, setMode] = useState('cards');
  const overview = useQuery({ queryKey: ['analytics', 'overview', search], queryFn: () => analyticsOverview(search) });
  const gate = useQuery({ queryKey: ['analytics', 'gate', search], queryFn: () => analyticsGate(search), enabled: overview.isSuccess });
  const [live, setLive] = useState('');

  function set(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
    setLive('Filters updated.');
  }

  if (overview.isPending) return <Skeleton variant="list" label="Loading analytics." />;
  if (overview.error instanceof ApiError && overview.error.status === 503) {
    return <EmptyState title="Analytics needs the review database."><p>Start the server once to create it.</p></EmptyState>;
  }
  if (!overview.data) return <EmptyState title="Analytics could not be loaded." />;
  const data = overview.data;
  if (data.graded === 0 && data.totals.pending === 0) {
    return (
      <section className={styles.page}>
        <ResultsSwitch />
        <h1 className={shell.pageTitle}>Analytics</h1>
        <EmptyState title="Import saved runs from Review."><p>Use Review, then Rescan.</p></EmptyState>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>Analytics</h1>
      <p className={styles.help}>How every graded pick did, by sport. Hit ratio is wins ÷ (wins + losses); pushes and voids are listed but never counted.</p>
      <div className={styles.bar}>
        <label className={styles.field}>From <input aria-label="From" type="date" value={params.get('from') ?? ''} onChange={(event) => set('from', event.target.value)} /></label>
        <label className={styles.field}>To <input aria-label="To" type="date" value={params.get('to') ?? ''} onChange={(event) => set('to', event.target.value)} /></label>
        <label className={styles.field}>Model
          <select aria-label="Model" value={params.get('model') ?? ''} onChange={(event) => set('model', event.target.value)}>
            <option value="">All</option>
            <option value="jev">Jev</option>
            <option value="tail-jev">Tail-Jev</option>
          </select>
        </label>
        <label className={styles.field}>Scope
          <select aria-label="Scope" value={params.get('scope') ?? 'picks'} onChange={(event) => set('scope', event.target.value)}>
            <option value="picks">Picks only</option>
            <option value="picks_leans">Picks + leans</option>
            <option value="all">Include counterfactual passes</option>
          </select>
        </label>
      </div>
      <p className={styles.live} aria-live="polite">{live || `All sports · ${record(data.totals)} · ${pct(data.totals.hit)} · ${verdictText(data.totals.verdict)} · ${units(data.totals.netUnits)}`}</p>
      <SegmentedControl label="Layout" value={mode} options={[{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} onChange={setMode} />
      {mode === 'cards' ? (
        <div className={styles.cards}>
          {data.sports.map((sport) => {
            const id = sportId(sport.label);
            const empty = sport.n === 0 && sport.pending === 0;
            return (
              <Link key={sport.key} to={`/analytics/${sport.key}?${search}`} className={`${styles.card} ${empty ? styles.muted : ''}`} style={{ borderTopColor: SPORT_ACCENT[id as SportId] }}>
                <span><SportIcon sport={id} /> {sport.label}</span>
                {empty ? <p>No graded {sport.label} picks in this range.</p> : (
                  <>
                    <p className={styles.hit}>{pct(sport.hit)}</p>
                    <p>{record(sport)}</p>
                    <p>{points(sport.delta)} · {verdictText(sport.verdict)}</p>
                    <p>{units(sport.netUnits)} · ROI {sport.roi == null ? '—' : pct(sport.roi)}</p>
                    {sport.lowSample ? <p>Small sample (n = {sport.n})</p> : null}
                    <span className="sr">Open {sport.label} analytics.</span>
                  </>
                )}
              </Link>
            );
          })}
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Sport</th><th>W-L-P</th><th>Hit</th><th>Units</th></tr></thead>
            <tbody>
              {data.sports.map((sport) => (
                <tr key={sport.key}><td><Link to={`/analytics/${sport.key}?${search}`}>{sport.label}</Link></td><td>{record(sport)}</td><td>{pct(sport.hit)}</td><td>{units(sport.netUnits)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section aria-labelledby="parlays-title">
        <h2 id="parlays-title">Parlays</h2>
        <p className={styles.help}>Tickets are moneyline takes. Markets and action filters do not change this panel.</p>
        <ul>
          {data.parlays.map((row) => <li key={row.scope}>{row.label} {row.w}-{row.l}</li>)}
          <li>{data.cross.empty ? 'No cross-sport parlays yet' : `Cross-sport ${data.cross.w}-${data.cross.l}`}</li>
        </ul>
      </section>
      {gate.data ? (
        <section aria-labelledby="gate-title">
          <h2 id="gate-title">Gate lens</h2>
          <p className={styles.banner}>{gate.data.banner}</p>
        </section>
      ) : null}
    </section>
  );
}
