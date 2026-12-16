import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatAmerican } from '../../../../shared/parlay-math.js';
import {
  ApiError,
  analyticsBreakdowns,
  analyticsExportUrl,
  analyticsFilters,
  analyticsGate,
  analyticsOverview,
  importReview,
} from '../../app/api';
import { Button } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { SportIcon } from '../../components/SportIcon';
import { StateView } from '../../components/StateView';
import { TabBar } from '../../components/TabBar';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { sharedSearch } from '../results/search-params';
import { SPORT_ACCENT } from '../sport-accent';
import { type SportId, sportId } from '../sport-id';
import styles from './analytics.module.css';
import { modelLabel, pct, points, record, units, verdictText, wilson } from './analytics-format';
import { LowSampleChip, WhiskerBar } from './charts';

const ACTION_ORDER = ['take', 'lean', 'pass', 'dropped'] as const;
const ACTION_LABEL = { take: 'Take', lean: 'Lean', pass: 'Pass', dropped: 'Dropped' };
const RISK_LABEL: Record<string, string> = {
  conservative: 'Conservative (0\u201334)',
  balanced: 'Balanced (35\u201364)',
  aggressive: 'Aggressive (65\u2013100)',
  'pre-risk': 'Pre-risk (no risk block)',
};

const DIMENSIONS = [
  { value: 'market', label: 'Market' },
  { value: 'market_key', label: 'Market key' },
  { value: 'confidence_tier', label: 'Confidence tier' },
  { value: 'odds_bucket', label: 'Odds bucket' },
  { value: 'league', label: 'League' },
  { value: 'model', label: 'Model' },
  { value: 'prompt_version', label: 'Prompt version' },
  { value: 'model_prompt', label: 'Model + prompt' },
  { value: 'action', label: 'Action' },
] as const;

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
  const next = sharedSearch(params, ['scope', 'groupBy', 'promptVersion', 'risk', 'mergePreRisk']);
  // The analytics API has no `sport` query key (sport is the overview's own
  // grouping) and 400s on unknown keys, so keep only its allowlist here.
  // promptVersion, risk, and mergePreRisk are on the server allowlist (OVERVIEW_KEYS).
  next.delete('sport');
  next.set('groupBy', 'league');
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
      <StateView
        kind="empty"
        title="No runs have been imported for analysis yet."
        action={
          <Button variant="ghost" disabled={rescan.isPending} onClick={() => rescan.mutate()}>
            Rescan
          </Button>
        }
      >
        <p>
          Import saved runs in Review, then return here. Rescan re-imports saved slates from disk; it does not grade
          games.
        </p>
        {rescan.isError ? (
          <p className={shell.error} role="alert">
            {rescan.error instanceof Error ? rescan.error.message : 'Rescan could not be completed.'}
          </p>
        ) : null}
      </StateView>
    </section>
  );
}

export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const search = searchOf(params);
  const [mode, setMode] = useState('cards');
  const [dimension, setDimension] = useState<string>('league');
  const filters = useQuery({
    queryKey: ['analytics', 'filters'],
    queryFn: () => analyticsFilters(),
  });
  const overview = useQuery({
    queryKey: ['analytics', 'overview', search],
    queryFn: () => analyticsOverview(search),
  });
  const gate = useQuery({
    queryKey: ['analytics', 'gate', search],
    queryFn: () => analyticsGate(search),
    enabled: overview.isSuccess,
  });
  const breakdowns = useQuery({
    queryKey: ['analytics', 'breakdowns', dimension, search],
    queryFn: () => analyticsBreakdowns(search, dimension),
    enabled: overview.isSuccess,
  });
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
    return (
      <StateView
        kind="error"
        title="Analytics needs the review database."
        body={<p>Start the server once to create it.</p>}
        action={
          <Button variant="ghost" onClick={() => void overview.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }
  if (!overview.data)
    return (
      <StateView
        kind="error"
        title="Analytics could not be loaded."
        action={
          <Button variant="ghost" onClick={() => void overview.refetch()}>
            Try again
          </Button>
        }
      />
    );
  const data = overview.data;
  // Import empty only when the unfiltered totals are empty — a filtered zero
  // keeps the chrome so the user can clear filters or merge pre-risk runs.
  // While the unfiltered totals are loading, show neither empty state.
  const filteredEmpty = data.graded === 0 && data.totals.pending === 0;
  if (filteredEmpty && filters.isPending) return <Skeleton variant="list" label="Loading analytics." />;
  if (filteredEmpty && filters.isError) {
    return (
      <StateView
        kind="error"
        title="Filter totals could not be loaded."
        action={
          <Button
            variant="ghost"
            onClick={() => {
              void filters.refetch();
              void overview.refetch();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }
  if (filters.data && filters.data.graded === 0 && filters.data.pending === 0) {
    return <AnalyticsEmpty onDone={() => void overview.refetch()} />;
  }

  const modelOptions = filters.data?.models?.length ? filters.data.models : ['jev', 'tail-jev'];
  const currentModel = params.get('model') ?? '';
  const modelSelectValues =
    currentModel && !modelOptions.includes(currentModel) ? [...modelOptions, currentModel] : modelOptions;
  const promptOptions = filters.data?.promptVersions ?? [];
  const currentPrompt = params.get('promptVersion') ?? '';
  const promptSelectValues =
    currentPrompt && !promptOptions.includes(currentPrompt) ? [currentPrompt, ...promptOptions] : promptOptions;
  const dimensionLabel = DIMENSIONS.find((item) => item.value === dimension)?.label ?? 'League';
  const breakdownRows = breakdowns.data?.rows ?? [];

  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>Analytics</h1>
      <p className={styles.help}>
        How every graded pick did, by sport. Hit ratio is wins ÷ (wins + losses); pushes and voids are listed but never
        counted.
      </p>
      <div className={styles.bar} data-pane="" data-sticky="">
        <label className={styles.field}>
          From{' '}
          <input
            aria-label="From"
            type="date"
            min={filters.data?.minDay ?? undefined}
            max={filters.data?.maxDay ?? undefined}
            value={params.get('from') ?? ''}
            onChange={(event) => set('from', event.target.value)}
          />
        </label>
        <label className={styles.field}>
          To{' '}
          <input
            aria-label="To"
            type="date"
            min={filters.data?.minDay ?? undefined}
            max={filters.data?.maxDay ?? undefined}
            value={params.get('to') ?? ''}
            onChange={(event) => set('to', event.target.value)}
          />
        </label>
        <label className={styles.field}>
          Model
          <select aria-label="Model" value={currentModel} onChange={(event) => set('model', event.target.value)}>
            <option value="">All</option>
            {modelSelectValues.map((model) => (
              <option key={model} value={model}>
                {modelLabel(model)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Prompt version
          <select
            aria-label="Prompt version"
            value={currentPrompt}
            onChange={(event) => set('promptVersion', event.target.value)}
          >
            <option value="">All</option>
            {promptSelectValues.map((version) => (
              <option key={version} value={version}>
                {version}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Scope
          <select
            aria-label="Scope"
            value={params.get('scope') ?? 'picks'}
            onChange={(event) => set('scope', event.target.value)}
          >
            <option value="picks">Picks only</option>
            <option value="picks_leans">Picks + leans</option>
            <option value="all">All actions, including passes</option>
          </select>
        </label>
        <label className={styles.field}>
          Risk
          <select
            aria-label="Risk tier"
            value={params.get('risk') ?? ''}
            onChange={(event) => {
              const risk = event.target.value;
              update(risk === 'balanced' ? { risk } : { risk, mergePreRisk: '' });
            }}
          >
            <option value="">All levels</option>
            <option value="conservative">Conservative (0–34)</option>
            <option value="balanced">Balanced (35–64)</option>
            <option value="aggressive">Aggressive (65–100)</option>
            <option value="pre-risk">Pre-risk (no risk block)</option>
          </select>
        </label>
        {params.get('risk') === 'balanced' ? (
          <label className={styles.field}>
            Merge pre-risk
            <input
              aria-label="Merge pre-risk into Balanced"
              type="checkbox"
              checked={params.get('mergePreRisk') === '1'}
              onChange={(event) => update({ mergePreRisk: event.target.checked ? '1' : '' })}
            />
          </label>
        ) : null}
        <a className={styles.exportLink} href={analyticsExportUrl(search)} download>
          Export CSV
        </a>
      </div>
      {filters.data ? (
        <p className={styles.help}>
          Graded {filters.data.graded} · Pending {filters.data.pending} (all time)
        </p>
      ) : null}
      <p className={styles.live} aria-live="polite">
        {live ||
          `All sports · ${record(data.totals)} · ${pct(data.totals.hit)} · ${verdictText(data.totals.verdict)} · ${units(data.totals.netUnits)}`}
      </p>
      {data.totals.lowSample && data.totals.n > 0 ? (
        <p>
          <LowSampleChip n={data.totals.n} />
        </p>
      ) : null}
      {filteredEmpty ? (
        <StateView
          kind="empty"
          title="No graded picks match these filters."
          body={<p>Try a wider date range or clear a filter.</p>}
          action={
            <Button
              onClick={() =>
                update({ from: '', to: '', model: '', promptVersion: '', scope: '', risk: '', mergePreRisk: '' })
              }
            >
              Clear filters
            </Button>
          }
          secondaryAction={
            params.get('risk') === 'balanced' && params.get('mergePreRisk') !== '1' ? (
              <Button variant="ghost" onClick={() => update({ mergePreRisk: '1' })}>
                Merge pre-risk runs
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <TabBar
            variant="segment"
            label="Layout"
            value={mode}
            options={[
              { value: 'cards', label: 'Cards' },
              { value: 'table', label: 'Table' },
            ]}
            onChange={setMode}
          />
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
                  <Link
                    key={sport.key}
                    to={`/analytics/${sport.key}?${search}`}
                    data-pane=""
                    className={`${styles.card} ${empty ? styles.muted : ''}`}
                    style={{ borderTopColor: SPORT_ACCENT[id as SportId] }}
                  >
                    <span>
                      <SportIcon sport={id} /> {sport.label}
                    </span>
                    {empty ? (
                      <>
                        <p>No graded {sport.label} picks in this range.</p>
                        {spark ? (
                          <p>
                            {trend ? <Sparkline values={trend} /> : null}
                            <span>{spark.summary}</span>
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <p className={`${styles.hit} ${sport.lowSample ? styles.hitLow : ''}`}>
                          {pct(sport.hit)}
                          {interval ? <span className={styles.ci}> {interval}</span> : null}
                        </p>
                        {sport.lowSample ? (
                          <p>
                            <LowSampleChip n={sport.n} />
                          </p>
                        ) : null}
                        <WhiskerBar hit={sport.hit} ci={sport.ci} lowSample={sport.lowSample} />
                        <p>{record(sport)}</p>
                        <p>
                          {points(sport.delta)} · {verdictText(sport.verdict)}
                        </p>
                        <p>
                          {units(sport.netUnits)} · ROI {sport.roi == null ? '—' : pct(sport.roi)}
                        </p>
                        <p>
                          Average price {sport.avgAmerican == null ? '—' : formatAmerican(sport.avgAmerican) || '—'}
                        </p>
                        <p>
                          Brier {modelBrier} vs market {marketBrier} (lower is better).
                        </p>
                        <p>Verify confidence is not a win probability</p>
                        {spark ? (
                          <p>
                            {trend ? <Sparkline values={trend} /> : null}
                            <span>{spark.summary}</span>
                          </p>
                        ) : null}
                        <span className="sr">Open {sport.label} analytics.</span>
                      </>
                    )}
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className={styles.scroll} tabIndex={0}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Sport</th>
                    <th>Wins–losses–pushes</th>
                    <th>Hit</th>
                    <th>Units</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sports.map((sport) => (
                    <tr key={sport.key}>
                      <td>
                        <Link to={`/analytics/${sport.key}?${search}`}>{sport.label}</Link>
                      </td>
                      <td>{record(sport)}</td>
                      <td>
                        {pct(sport.hit)}
                        {wilson(sport.ci) ? ` ${wilson(sport.ci)}` : ''}
                        {sport.lowSample ? (
                          <>
                            {' '}
                            <LowSampleChip n={sport.n} />
                          </>
                        ) : null}
                      </td>
                      <td>{units(sport.netUnits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.leagues.length > 0 ? (
            <section aria-labelledby="league-table-title">
              <h2 id="league-table-title">Leagues</h2>
              <div className={styles.scroll} tabIndex={0}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>League</th>
                      <th>Sport</th>
                      <th>Wins–losses–pushes</th>
                      <th>Hit</th>
                      <th>n</th>
                      <th>Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leagues.map((league) => (
                      <tr key={`${league.sportId}-${league.key}`}>
                        <td>{league.label}</td>
                        <td>{data.sports.find((sport) => sport.key === league.sportId)?.label ?? league.sportId}</td>
                        <td>{record(league)}</td>
                        <td>
                          {pct(league.hit)}
                          {league.lowSample ? (
                            <>
                              {' '}
                              <LowSampleChip n={league.n} />
                            </>
                          ) : null}
                        </td>
                        <td>{league.n}</td>
                        <td>{units(league.netUnits)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
          <section aria-labelledby="parlays-title">
            <h2 id="parlays-title">Parlays</h2>
            <p className={styles.help}>
              Tickets are moneyline takes. Markets and action filters do not change this panel.
            </p>
            <ul>
              {data.parlays.map((row) => (
                <li key={row.scope}>
                  {row.label} {row.w}-{row.l}
                </li>
              ))}
              <li>{data.cross.empty ? 'No cross-sport parlays yet' : `Cross-sport ${data.cross.w}-${data.cross.l}`}</li>
            </ul>
          </section>
          {gate.data ? (
            <section aria-labelledby="gate-title">
              <h2 id="gate-title">What if the verify bar were different?</h2>
              <p className={styles.banner}>{gate.data.banner}</p>
              <div className={styles.scroll} tabIndex={0}>
                <table className={styles.table}>
                  <caption>Actions</caption>
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Record</th>
                      <th>Units</th>
                    </tr>
                  </thead>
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
              <div className={styles.scroll} tabIndex={0}>
                <table className={styles.table}>
                  <caption>
                    Cutoffs re-score the same graded picks at different verify bars. Rows are not independent samples.
                  </caption>
                  <thead>
                    <tr>
                      <th>Cutoff</th>
                      <th>Record</th>
                      <th>Hit</th>
                      <th>n</th>
                      <th>Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gate.data.cutoffs.map((row) => {
                      const recorded = (gate.data?.recordedGates ?? []).some(
                        (value) => Math.round(value * 100) === Math.round(row.cutoff * 100),
                      );
                      return (
                        <tr key={row.cutoff} className={recorded ? styles.gateCurrent : undefined}>
                          <td>{recorded ? `${row.cutoff.toFixed(2)} (recorded gate)` : row.cutoff.toFixed(2)}</td>
                          <td>{record(row)}</td>
                          <td>
                            {pct(row.hit)}
                            {row.lowSample ? (
                              <>
                                {' '}
                                <LowSampleChip n={row.n} />
                              </>
                            ) : null}
                          </td>
                          <td>{row.n}</td>
                          <td>{units(row.netUnits)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
          <section aria-labelledby="breakdowns-title">
            <h2 id="breakdowns-title">Breakdowns</h2>
            <label className={styles.field}>
              Dimension
              <select aria-label="Dimension" value={dimension} onChange={(event) => setDimension(event.target.value)}>
                {DIMENSIONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            {breakdowns.isPending ? <p>Loading breakdown.</p> : null}
            {breakdowns.isError ? (
              <StateView
                kind="error"
                heading="p"
                title="Breakdown could not be loaded."
                action={
                  <Button variant="ghost" onClick={() => void breakdowns.refetch()}>
                    Try again
                  </Button>
                }
              />
            ) : null}
            {breakdownRows.length ? (
              <div className={styles.scroll} tabIndex={0}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>{dimensionLabel}</th>
                      <th>Picks (w+l+p)</th>
                      <th>Hit</th>
                      <th>n</th>
                      <th>Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdownRows.map((row) => (
                      <tr key={row.key}>
                        <td>{row.label}</td>
                        <td>{row.w + row.l + row.p}</td>
                        <td>
                          {pct(row.hit)}
                          {row.lowSample ? (
                            <>
                              {' '}
                              <LowSampleChip n={row.n} />
                            </>
                          ) : null}
                        </td>
                        <td>{row.n}</td>
                        <td>{units(row.netUnits)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
          <section aria-labelledby="risk-title">
            <h2 id="risk-title">Risk tiers</h2>
            <p className={styles.help}>
              Pre-risk runs have no risk block and stay apart from Balanced unless you merge them.
            </p>
            {data.riskTiers.length ? (
              <div className={styles.scroll} tabIndex={0}>
                <table className={styles.table}>
                  <caption>Risk tiers</caption>
                  <thead>
                    <tr>
                      <th>Risk tier</th>
                      <th>Record</th>
                      <th>Hit</th>
                      <th>Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.riskTiers.map((row) => (
                      <tr key={row.key}>
                        <td>{RISK_LABEL[row.key] ?? row.label}</td>
                        <td>{record(row)}</td>
                        <td>
                          {pct(row.hit)}
                          {row.lowSample ? (
                            <>
                              {' '}
                              <LowSampleChip n={row.n} />
                            </>
                          ) : null}
                        </td>
                        <td>{units(row.netUnits)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No risk tiers in this range.</p>
            )}
          </section>
          <section aria-labelledby="flips-title">
            <h2 id="flips-title">Spread flips</h2>
            <p className={styles.help}>
              Derived spread flips are shown separately and stay out of ordinary Take counts.
            </p>
            <p>
              {record(data.flipTakes)} · {pct(data.flipTakes.hit)}
              {data.flipTakes.lowSample && data.flipTakes.n > 0 ? (
                <>
                  {' '}
                  <LowSampleChip n={data.flipTakes.n} />
                </>
              ) : null}{' '}
              · {units(data.flipTakes.netUnits)}
            </p>
          </section>
        </>
      )}
    </section>
  );
}
