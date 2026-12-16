import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatAmerican } from '../../../../shared/parlay-math.js';
import { analyticsGate, analyticsOverview, ApiError, importReview } from '../../app/api';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Skeleton } from '../../components/Skeleton';
import { SportIcon } from '../../components/SportIcon';
import shell from '../../styles/ui.module.css';
import { sportId, type SportId } from '../sport-id';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { pct, points, record, units, verdictText, wilson } from './analytics-format';
import { SPORT_ACCENT } from './sport-accent';
import styles from './analytics.module.css';

const ACTION_ORDER = ['take', 'lean', 'pass', 'dropped'] as const;
const ACTION_LABEL = { take: 'Take', lean: 'Lean', pass: 'Pass', dropped: 'Dropped' };
const RISK_LABEL: Record<string, string> = {
  conservative: 'Conservative (0\u201334)',
  balanced: 'Balanced (35\u201364)',
  aggressive: 'Aggressive (65\u2013100)',
  'pre-risk': 'Pre-risk (no risk block)',
};

function sparkValues(points: { cumulative: number }[]) {
  const values = points.map((point) => point.cumulative);
  if (!values.length || values.some((value) => typeof value !== 'number' || !Number.isFinite(value))) return null;
  return values;
}

function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = values.map((value, index) => {
    const x = values.length === 1 ? 30 : (index / (values.length - 1)) * 60;
    const y = 18 - ((value - min) / span) * 16;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const drawn = values.length === 1 ? `${coords[0]} ${coords[0]}` : coords.join(' ');
  return (
    <svg className={styles.spark} width="60" height="20" viewBox="0 0 60 20" aria-hidden="true" focusable="false">
      <polyline fill="none" stroke="currentColor" strokeWidth="1.5" points={drawn} />
    </svg>
  );
}

function searchOf(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const key of ['from', 'to', 'model', 'scope', 'groupBy', 'risk', 'mergePreRisk']) {
    const value = params.get(key);
    if (value) next.set(key, value);
  }
  return next.toString();
}

function AnalyticsEmpty({ onDone }: { onDone: () => void }) {
  const client = useQueryClient();
  const rescan = useMutation({
    mutationFn: () => importReview(),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['analytics'] });
      await client.invalidateQueries({ queryKey: ['review'] });
      onDone();
    },
  });
  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>Analytics</h1>
      <EmptyState title="Import saved runs from Review." action={<Button variant="ghost" disabled={rescan.isPending} onClick={() => rescan.mutate()}>Rescan</Button>}>
        <p>Use Review, then Rescan.</p>
      </EmptyState>
    </section>
  );
}

export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const search = searchOf(params);
  const [mode, setMode] = useState('cards');
  const overview = useQuery({ queryKey: ['analytics', 'overview', search], queryFn: () => analyticsOverview(search) });
  const gate = useQuery({ queryKey: ['analytics', 'gate', search], queryFn: () => analyticsGate(search), enabled: overview.isSuccess });
  const [live, setLive] = useState('');

  function update(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [name, value] of Object.entries(values)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    setParams(next, { replace: true });
    setLive('Filters updated.');
  }

  function set(name: string, value: string) {
    update({ [name]: value });
  }

  if (overview.isPending) return <Skeleton variant="list" label="Loading analytics." />;
  if (overview.error instanceof ApiError && overview.error.status === 503) {
    return <EmptyState title="Analytics needs the review database."><p>Start the server once to create it.</p></EmptyState>;
  }
  if (!overview.data) return <EmptyState title="Analytics could not be loaded." />;
  const data = overview.data;
  if (data.graded === 0 && data.totals.pending === 0) {
    return <AnalyticsEmpty onDone={() => void overview.refetch()} />;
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
        <label className={styles.field}>Risk
          <select aria-label="Risk tier" value={params.get('risk') ?? ''} onChange={(event) => {
            const risk = event.target.value;
            update(risk === 'balanced' ? { risk } : { risk, mergePreRisk: '' });
          }}>
            <option value="">All levels</option>
            <option value="conservative">Conservative (0–34)</option>
            <option value="balanced">Balanced (35–64)</option>
            <option value="aggressive">Aggressive (65–100)</option>
            <option value="pre-risk">Pre-risk (no risk block)</option>
          </select>
        </label>
        {params.get('risk') === 'balanced' ? (
          <label className={styles.field}>Merge pre-risk
            <input aria-label="Merge pre-risk into Balanced" type="checkbox" checked={params.get('mergePreRisk') === '1'} onChange={(event) => update({ mergePreRisk: event.target.checked ? '1' : '' })} />
          </label>
        ) : null}
      </div>
      <p className={styles.live} aria-live="polite">{live || `All sports · ${record(data.totals)} · ${pct(data.totals.hit)} · ${verdictText(data.totals.verdict)} · ${units(data.totals.netUnits)}`}</p>
      <SegmentedControl label="Layout" value={mode} options={[{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} onChange={setMode} />
      {mode === 'cards' ? (
        <div className={styles.cards}>
          {data.sports.map((sport) => {
            const id = sportId(sport.label);
            const empty = sport.n === 0 && sport.pending === 0;
            const interval = wilson(sport.ci);
            const spark = data.sparklines.find((row) => row.sportId === sport.key);
            const trend = spark ? sparkValues(spark.points) : null;
            const modelBrier = sport.brierModel == null ? '—' : sport.brierModel.toFixed(3);
            const marketBrier = sport.brierMarket == null ? '—' : sport.brierMarket.toFixed(3);
            return (
              <Link key={sport.key} to={`/analytics/${sport.key}?${search}`} className={`${styles.card} ${empty ? styles.muted : ''}`} style={{ borderTopColor: SPORT_ACCENT[id as SportId] }}>
                <span><SportIcon sport={id} /> {sport.label}</span>
                {empty ? (
                  <>
                    <p>No graded {sport.label} picks in this range.</p>
                    {spark ? <p>{trend ? <Sparkline values={trend} /> : null}<span>{spark.summary}</span></p> : null}
                  </>
                ) : (
                  <>
                    <p className={styles.hit}>{pct(sport.hit)}{interval ? <span className={styles.ci}> {interval}</span> : null}</p>
                    <p>{record(sport)}</p>
                    <p>{points(sport.delta)} · {verdictText(sport.verdict)}</p>
                    <p>{units(sport.netUnits)} · ROI {sport.roi == null ? '—' : pct(sport.roi)}</p>
                    <p>Average price {sport.avgAmerican == null ? '—' : formatAmerican(sport.avgAmerican) || '—'}</p>
                    <p>Brier {modelBrier} vs market {marketBrier}.</p>
                    <p>verify confidence is not a win probability</p>
                    {spark ? <p>{trend ? <Sparkline values={trend} /> : null}<span>{spark.summary}</span></p> : null}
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
                <tr key={sport.key}><td><Link to={`/analytics/${sport.key}?${search}`}>{sport.label}</Link></td><td>{record(sport)}</td><td>{pct(sport.hit)}{wilson(sport.ci) ? ` ${wilson(sport.ci)}` : ''}</td><td>{units(sport.netUnits)}</td></tr>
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
          <div className={styles.scroll}>
            <table className={styles.table}>
              <caption>Actions</caption>
              <thead><tr><th>Action</th><th>Record</th><th>Units</th></tr></thead>
              <tbody>
                {ACTION_ORDER.map((key) => {
                  const row = gate.data?.actions.find((item) => item.key === key);
                  return (
                    <tr key={key}>
                      <td>{ACTION_LABEL[key]}</td>
                      <td>{row ? record(row) : '0-0-0'}</td>
                      <td>{units(row?.netUnits ?? 0)}</td>
                    </tr>
                  );
                })}
                <tr>
                  <td>Flip (derived)</td>
                  <td>{record(gate.data.flipTakes)}</td>
                  <td>{units(gate.data.flipTakes.netUnits)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <caption>Cutoffs</caption>
              <thead><tr><th>Cutoff</th><th>Record</th><th>Hit</th><th>Units</th></tr></thead>
              <tbody>
                {gate.data.cutoffs.map((row) => (
                  <tr key={row.cutoff}>
                    <td>{row.cutoff.toFixed(2)}</td>
                    <td>{record(row)}</td>
                    <td>{pct(row.hit)}</td>
                    <td>{units(row.netUnits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      <section aria-labelledby="risk-title">
        <h2 id="risk-title">Risk tiers</h2>
        <p className={styles.help}>Pre-risk runs have no risk block and stay apart from Balanced unless you merge them.</p>
        {data.riskTiers.length ? (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <caption>Risk tiers</caption>
              <thead><tr><th>Risk tier</th><th>Record</th><th>Hit</th><th>Units</th></tr></thead>
              <tbody>
                {data.riskTiers.map((row) => (
                  <tr key={row.key}>
                    <td>{RISK_LABEL[row.key] ?? row.label}</td>
                    <td>{record(row)}</td>
                    <td>{pct(row.hit)}</td>
                    <td>{units(row.netUnits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>No risk tiers in this range.</p>}
      </section>
      <section aria-labelledby="flips-title">
        <h2 id="flips-title">Spread flips</h2>
        <p className={styles.help}>Derived spread flips are shown separately and stay out of ordinary Take counts.</p>
        <p>{record(data.flipTakes)} · {pct(data.flipTakes.hit)} · {units(data.flipTakes.netUnits)}</p>
      </section>
    </section>
  );
}
