import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { analyticsSport, analyticsTrend } from '../../app/api';
import { EmptyState } from '../../components/EmptyState';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { pct, points, record, units, verdictText } from './analytics-format';
import styles from './analytics.module.css';

const SPORTS = [
  { value: 'football', label: 'Football' },
  { value: 'soccer', label: 'Soccer' },
  { value: 'hockey', label: 'Hockey' },
  { value: 'basketball', label: 'Basketball' },
  { value: 'baseball', label: 'Baseball' },
  { value: 'f1', label: 'Formula 1' },
];

export function SportAnalyticsPage() {
  const { sportId = '' } = useParams();
  const [params] = useSearchParams();
  const search = params.toString();
  const [chart, setChart] = useState('chart');
  const known = SPORTS.some((sport) => sport.value === sportId);
  const sport = useQuery({ queryKey: ['analytics', 'sport', sportId, search], queryFn: () => analyticsSport(sportId, search), enabled: known });
  const trend = useQuery({ queryKey: ['analytics', 'trend', sportId, search], queryFn: () => analyticsTrend(sportId, search), enabled: known });
  if (!known) return <EmptyState title="That sport is not on the slate." />;
  if (sport.isPending || !sport.data) return <Skeleton variant="list" label="Loading sport analytics." />;
  const data = sport.data;
  const label = SPORTS.find((item) => item.value === sportId)?.label ?? sportId;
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
              <title id="trend-caption">Rolling hit ratio</title>
              <polyline fill="none" stroke="currentColor" strokeWidth="2" points={(trend.data?.points ?? []).map((point, index, all) => {
                const x = all.length <= 1 ? 0 : (index / (all.length - 1)) * 240;
                const y = 70 - point.rollingHit * 60;
                return `${x},${y}`;
              }).join(' ')} />
            </svg>
            <figcaption>{trend.data?.points.at(-1) ? `Last window ${pct(trend.data.points.at(-1)?.rollingHit ?? null)}` : 'No graded picks yet.'}</figcaption>
          </figure>
        ) : (
          <table className={styles.table}>
            <thead><tr><th>Day</th><th>Pick</th><th>Rolling hit</th><th>Window</th><th>Units</th></tr></thead>
            <tbody>
              {(trend.data?.points ?? []).slice(0, 20).map((point) => (
                <tr key={point.idx}><td>{point.day}</td><td>{point.idx}</td><td>{pct(point.rollingHit)}</td><td>{point.windowN}</td><td>{units(point.cumUnits)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section aria-labelledby="market-title">
        <h2 id="market-title">Markets</h2>
        <table className={styles.table}>
          <thead><tr><th>Market</th><th>W-L-P</th><th>Hit</th><th>Units</th></tr></thead>
          <tbody>{data.markets.map((row) => <tr key={row.key}><td>{row.label}</td><td>{record(row)}</td><td>{pct(row.hit)}</td><td>{units(row.netUnits)}</td></tr>)}</tbody>
        </table>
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
