import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { analyticsCalibration, analyticsSport, analyticsTrend } from '../../app/api';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Retry } from '../../components/Retry';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { pct, points, record, tierCell, units, verdictText } from './analytics-format';
import styles from './analytics.module.css';

const SPORTS = [
  { value: 'football', label: 'Football' },
  { value: 'soccer', label: 'Soccer' },
  { value: 'hockey', label: 'Hockey' },
  { value: 'basketball', label: 'Basketball' },
  { value: 'baseball', label: 'Baseball' },
  { value: 'f1', label: 'Formula 1' },
];

const BUCKETS = [
  ['heavy_fav', 'Heavy fav'],
  ['fav', 'Fav'],
  ['even', 'Even'],
  ['dog', 'Dog'],
] as const;

const TIER_ORDER = ['ge90', '85to90', '80to85', 'lt80', 'none'];
const TIER_LABEL: Record<string, string> = {
  ge90: '0.90 and up',
  '85to90': '0.85–0.90',
  '80to85': '0.80–0.85',
  lt80: 'Under 0.80',
  none: 'No confidence',
};

const OVERVIEW_KEYS = ['from', 'to', 'model', 'promptVersion', 'markets', 'scope', 'minSample', 'groupBy', 'zone', 'risk', 'mergePreRisk'];
const RISK_LABEL: Record<string, string> = {
  conservative: 'Conservative (0\u201334)',
  balanced: 'Balanced (35\u201364)',
  aggressive: 'Aggressive (65\u2013100)',
  'pre-risk': 'Pre-risk (no risk block)',
};

function allowedSearch(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const key of OVERVIEW_KEYS) {
    const value = params.get(key);
    if (value) next.set(key, value);
  }
  return next.toString();
}

function modelPromptNote(rows: { ci: [number, number] | null }[]) {
  if (rows.length !== 2) return null;
  const left = rows[0]?.ci;
  const right = rows[1]?.ci;
  if (!left || !right) return null;
  if (left[0] <= right[1] && right[0] <= left[1]) return 'No clear difference';
  return null;
}

function gapLine(report: { model: { buckets: { key: string; n: number; gap: number | null }[] }; market: { buckets: { key: string; n: number; gap: number | null }[] } }) {
  const rows = [
    ...report.model.buckets.map((bucket) => ({ side: 'model', ...bucket })),
    ...report.market.buckets.map((bucket) => ({ side: 'market', ...bucket })),
  ].filter((bucket) => bucket.gap != null && bucket.n > 0);
  const top = rows.reduce<(typeof rows)[number] | null>((best, row) => {
    if (!best || Math.abs(row.gap ?? 0) > Math.abs(best.gap ?? 0)) return row;
    return best;
  }, null);
  if (!top || top.gap == null) return 'No calibration gap in this range.';
  const sign = top.gap > 0 ? '+' : '';
  return `Biggest gap: ${top.side} ${top.key}, ${sign}${(top.gap * 100).toFixed(1)} pts.`;
}

export function SportAnalyticsPage() {
  const { sportId = '' } = useParams();
  const [params] = useSearchParams();
  // league is not an allowed query key and would 400. The breakdown is data.leagues.
  const search = allowedSearch(params);
  const calibrationSearch = `${search ? `${search}&` : ''}sportId=${encodeURIComponent(sportId)}`;
  const [chart, setChart] = useState('chart');
  const [showAll, setShowAll] = useState(false);
  const known = SPORTS.some((sport) => sport.value === sportId);
  const sport = useQuery({ queryKey: ['analytics', 'sport', sportId, search], queryFn: () => analyticsSport(sportId, search), enabled: known });
  const trend = useQuery({ queryKey: ['analytics', 'trend', sportId, search], queryFn: () => analyticsTrend(sportId, search), enabled: known });
  const calibration = useQuery({ queryKey: ['analytics', 'calibration', calibrationSearch], queryFn: () => analyticsCalibration(calibrationSearch), enabled: known });
  if (!known) return <EmptyState title="That sport is not on the slate." />;
  if (sport.isError) {
    return (
      <EmptyState title="Sport analytics could not be loaded." action={<Retry label="The sport totals did not load." onRetry={() => void sport.refetch()} />} />
    );
  }
  if (sport.isPending || !sport.data) return <Skeleton variant="list" label="Loading sport analytics." />;
  const data = sport.data;
  const label = SPORTS.find((item) => item.value === sportId)?.label ?? sportId;
  const tiers: string[] = [];
  for (const tier of TIER_ORDER) {
    if (data.tierBucketGrid.some((row) => row.tier === tier)) tiers.push(tier);
  }
  for (const row of data.tierBucketGrid) {
    if (!tiers.includes(row.tier)) tiers.push(row.tier);
  }
  const promptNote = modelPromptNote(data.modelPromptGrid);
  const calibrationReport = calibration.data;
  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>{label}</h1>
      <nav aria-label="Sports">
        {SPORTS.map((sport) => (
          <Link key={sport.value} to={`/analytics/${sport.value}?${search}`} aria-current={sport.value === sportId ? 'page' : undefined}>{sport.label}</Link>
        ))}
      </nav>
      <div className={styles.kpis}>
        <article className={styles.tile}><h2>Record</h2><p>{record(data.summary)} · {pct(data.summary.hit)}</p></article>
        <article className={styles.tile}><h2>Beat the market</h2><p>{points(data.summary.delta)} · {verdictText(data.summary.verdict)}</p></article>
        <article className={styles.tile}><h2>Units</h2><p>{units(data.summary.netUnits)}</p></article>
        <article className={styles.tile}><h2>Brier</h2><p>{data.summary.brierModel == null ? '—' : data.summary.brierModel.toFixed(3)} vs market {data.summary.brierMarket == null ? '—' : data.summary.brierMarket.toFixed(3)}</p><p>Verify confidence is not a win probability.</p></article>
      </div>
      <section aria-labelledby="trend-title">
        <h2 id="trend-title">Rolling 20-pick hit ratio</h2>
        <SegmentedControl label="Trend view" value={chart} options={[{ value: 'chart', label: 'Chart' }, { value: 'table', label: 'Table' }]} onChange={setChart} />
        {chart === 'chart' ? (
          <figure>
            <svg className={styles.chart} viewBox="0 0 240 80" role="img" aria-labelledby="trend-caption" focusable="false">
              <title id="trend-caption">Rolling hit ratio, from 0% to 100%</title>
              <text x="0" y="14" fontSize="8">100%</text>
              <text x="0" y="44" fontSize="8">50%</text>
              <text x="0" y="74" fontSize="8">0%</text>
              <polyline fill="none" stroke="currentColor" strokeWidth="2" points={(trend.data?.points ?? []).map((point, index, all) => {
                const x = 28 + (all.length <= 1 ? 0 : (index / (all.length - 1)) * 208);
                const y = 70 - point.rollingHit * 60;
                return `${x},${y}`;
              }).join(' ')} />
            </svg>
            <figcaption>{trend.data?.points.at(-1) ? `Last window ${pct(trend.data.points.at(-1)?.rollingHit ?? null)}` : 'No graded picks yet.'}</figcaption>
          </figure>
        ) : (
          <>
          <div className={styles.scroll}>
          <table className={styles.table}>
            <thead><tr><th>Day</th><th>Pick</th><th>Rolling hit</th><th>Window</th><th>Units</th></tr></thead>
            <tbody>
              {(showAll ? (trend.data?.points ?? []) : (trend.data?.points ?? []).slice(-20)).map((point) => (
                <tr key={point.idx}><td>{point.day}</td><td>{point.idx}</td><td>{pct(point.rollingHit)}</td><td>{point.windowN}</td><td>{units(point.cumUnits)}</td></tr>
              ))}
            </tbody>
          </table>
          </div>
          {(trend.data?.points.length ?? 0) > 20 ? <Button variant="ghost" onClick={() => setShowAll((value) => !value)}>{showAll ? 'Show latest' : 'Show all'}</Button> : null}
          </>
        )}
      </section>
      <section aria-labelledby="market-title">
        <h2 id="market-title">Markets</h2>
        <table className={styles.table}>
          <thead><tr><th>Market</th><th>W-L-P</th><th>Hit</th><th>Units</th></tr></thead>
          <tbody>{data.markets.map((row) => <tr key={row.key}><td>{row.label}</td><td>{record(row)}</td><td>{pct(row.hit)}</td><td>{units(row.netUnits)}</td></tr>)}</tbody>
        </table>
      </section>
      {data.riskTiers.length ? (
        <section aria-labelledby="risk-title">
          <h2 id="risk-title">Risk tiers</h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th>Risk tier</th><th>Record</th><th>Hit</th><th>Units</th></tr></thead>
              <tbody>
                {data.riskTiers.map((row) => (
                  <tr key={row.key}><td>{RISK_LABEL[row.key] ?? row.label}</td><td>{record(row)}</td><td>{pct(row.hit)}</td><td>{units(row.netUnits)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {tiers.length ? (
        <section aria-labelledby="tier-title">
          <h2 id="tier-title">Tier by price</h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Tier</th>
                  {BUCKETS.map(([, name]) => <th key={name}>{name}</th>)}
                </tr>
              </thead>
              <tbody>
                {tiers.map((tier) => (
                  <tr key={tier}>
                    <th scope="row">{TIER_LABEL[tier] ?? tier}</th>
                    {BUCKETS.map(([bucket]) => (
                      <td key={bucket}>{tierCell(data.tierBucketGrid.find((row) => row.tier === tier && row.bucket === bucket))}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      <section aria-labelledby="prompt-title">
        <h2 id="prompt-title">Model and prompt</h2>
        {data.modelPromptGrid.length ? (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th>Model · prompt</th><th>Record</th><th>Hit</th><th>Units</th></tr></thead>
              <tbody>
                {data.modelPromptGrid.map((row) => (
                  <tr key={row.key}><td>{row.label}</td><td>{record(row)}</td><td>{pct(row.hit)}</td><td>{units(row.netUnits)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>No model split in this range.</p>}
        {promptNote ? <p>{promptNote}</p> : null}
      </section>
      {data.leagues.length > 1 ? (
        <section aria-labelledby="league-title">
          <h2 id="league-title">Leagues</h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th>League</th><th>W-L-P</th><th>Hit</th><th>Units</th></tr></thead>
              <tbody>
                {data.leagues.map((row) => (
                  <tr key={row.key}><td>{row.label}</td><td>{record(row)}</td><td>{pct(row.hit)}</td><td>{units(row.netUnits)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      <section aria-labelledby="calibration-title">
        <h2 id="calibration-title">Calibration</h2>
        {calibrationReport ? (
          <figure>
            <div className={styles.scroll}>
              <table className={styles.table}>
                <caption>Model buckets</caption>
                <thead><tr><th>Bucket</th><th>n</th><th>Mean p</th><th>Hit rate</th></tr></thead>
                <tbody>
                  {calibrationReport.model.buckets.map((bucket) => (
                    <tr key={`model-${bucket.key}`}><td>{bucket.key}</td><td>{bucket.n}</td><td>{pct(bucket.meanP)}</td><td>{pct(bucket.hitRate)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={styles.scroll}>
              <table className={styles.table}>
                <caption>Market buckets</caption>
                <thead><tr><th>Bucket</th><th>n</th><th>Mean p</th><th>Hit rate</th></tr></thead>
                <tbody>
                  {calibrationReport.market.buckets.map((bucket) => (
                    <tr key={`market-${bucket.key}`}><td>{bucket.key}</td><td>{bucket.n}</td><td>{pct(bucket.meanP)}</td><td>{pct(bucket.hitRate)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <figcaption>{gapLine(calibrationReport)}</figcaption>
          </figure>
        ) : <p>{calibration.isPending ? 'Loading calibration.' : 'Calibration could not be loaded.'}</p>}
      </section>
      <section aria-labelledby="tags-title">
        <h2 id="tags-title">Failure tags</h2>
        <ul>
          {data.topTags.map((tag) => (
            <li key={tag.tag}>
              {tag.label} · {tag.severity} · {tag.legs} legs
              <Link to={`/review?view=runs&sport=${sportId}&tag=${tag.tag}`}> Review these runs</Link>
            </li>
          ))}
        </ul>
        {!data.topTags.length ? <p>No failure tags in this range.</p> : null}
      </section>
    </section>
  );
}
