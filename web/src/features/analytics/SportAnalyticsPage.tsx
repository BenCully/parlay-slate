import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  analyticsCalibration,
  analyticsExportUrl,
  analyticsFilters,
  analyticsSport,
  analyticsTrend,
} from '../../app/api';
import { Button, ButtonLink } from '../../components/Button';
import { FieldMark, FieldSwap } from '../../components/FieldMark';
import { Skeleton } from '../../components/Skeleton';
import { SportIcon } from '../../components/SportIcon';
import { StateView } from '../../components/StateView';
import { TabBar } from '../../components/TabBar';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { sharedSearch } from '../results/search-params';
import { SPORT_ACCENT } from '../sport-accent';
import type { SportId } from '../sport-id';
import { AnalyticsFilterBar } from './AnalyticsFilterBar';
import styles from './analytics.module.css';
import {
  clvSummaryLines,
  marketLabel,
  pct,
  points,
  promptLabel,
  record,
  tierCell,
  units,
  unitsLong,
  verdictText,
  wilsonCiText,
} from './analytics-format';
import { CalibrationPlot, HitCell, LineChart, LowSampleChip, ScrollRegion } from './charts';

const CI_FOOTNOTE =
  'Wilson CI is the range the true hit ratio plausibly falls in given this sample size. A wide range means few picks \u2014 check n before comparing sports.';

const SPORTS = [
  { value: 'football', label: 'Football' },
  { value: 'soccer', label: 'Soccer' },
  { value: 'hockey', label: 'Hockey' },
  { value: 'basketball', label: 'Basketball' },
  { value: 'baseball', label: 'Baseball' },
  { value: 'f1', label: 'Formula 1' },
];

const BUCKETS = [
  ['heavy_fav', 'Heavy favorite'],
  ['fav', 'Favorite'],
  ['even', 'Even'],
  ['dog', 'Dog (underdog)'],
] as const;

const TIER_ORDER = ['ge90', '85to90', '80to85', 'lt80', 'none'];
const TIER_LABEL: Record<string, string> = {
  ge90: '0.90 and up',
  '85to90': '0.85–0.90',
  '80to85': '0.80–0.85',
  lt80: 'Under 0.80',
  none: 'No confidence',
};

const RISK_LABEL: Record<string, string> = {
  conservative: 'Conservative (0\u201334)',
  balanced: 'Balanced (35\u201364)',
  aggressive: 'Aggressive (65\u2013100)',
  'pre-risk': 'Pre-risk (no risk block)',
};

function allowedSearch(params: URLSearchParams) {
  // No minSample: the low-sample chip copy names the default threshold (15),
  // so this page always uses the server default instead of a URL override.
  const next = sharedSearch(params, ['promptVersion', 'markets', 'scope', 'groupBy', 'zone', 'risk', 'mergePreRisk']);
  // The analytics API has no `sport` query key here (the sport is in the
  // path) and 400s on unknown keys, so keep only its allowlist here.
  next.delete('sport');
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

function gapLine(report: {
  model: { buckets: { key: string; n: number; gap: number | null; lowSample: boolean }[] };
  market: { buckets: { key: string; n: number; gap: number | null; lowSample: boolean }[] };
}) {
  // The server flags low-sample buckets against its own threshold; a gap is
  // named only from buckets it did not flag.
  const rows = [
    ...report.model.buckets.map((bucket) => ({ side: 'model', ...bucket })),
    ...report.market.buckets.map((bucket) => ({ side: 'market', ...bucket })),
  ].filter((bucket) => bucket.gap != null && !bucket.lowSample);
  const top = rows.reduce<(typeof rows)[number] | null>((best, row) => {
    if (!best || Math.abs(row.gap ?? 0) > Math.abs(best.gap ?? 0)) return row;
    return best;
  }, null);
  if (!top || top.gap == null) return 'Not enough picks to call a calibration gap yet.';
  const sign = top.gap > 0 ? '+' : '';
  return `Biggest gap: ${top.side} ${top.key}, ${sign}${(top.gap * 100).toFixed(1)} pts (based on n = ${top.n} picks).`;
}

export function SportAnalyticsPage() {
  const { sportId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  // league is not an allowed query key and would 400. The breakdown is data.leagues.
  const search = allowedSearch(params);
  const calibrationSearch = `${search ? `${search}&` : ''}sportId=${encodeURIComponent(sportId)}`;
  const [chart, setChart] = useState(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 719px)').matches
      ? 'table'
      : 'chart',
  );
  const [showAll, setShowAll] = useState(false);
  const [live, setLive] = useState('');
  const known = SPORTS.some((sport) => sport.value === sportId);
  const filters = useQuery({
    queryKey: ['analytics', 'filters'],
    queryFn: () => analyticsFilters(),
    enabled: known,
  });
  const sport = useQuery({
    queryKey: ['analytics', 'sport', sportId, search],
    queryFn: () => analyticsSport(sportId, search),
    enabled: known,
  });
  const trend = useQuery({
    queryKey: ['analytics', 'trend', sportId, search],
    queryFn: () => analyticsTrend(sportId, search),
    enabled: known,
  });
  const calibration = useQuery({
    queryKey: ['analytics', 'calibration', calibrationSearch],
    queryFn: () => analyticsCalibration(calibrationSearch),
    enabled: known,
  });

  function update(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [name, value] of Object.entries(values)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    setParams(next, { replace: true });
    setLive('Filters updated.');
  }

  const label = SPORTS.find((item) => item.value === sportId)?.label ?? sportId;
  if (!known) return <StateView kind="empty" title="That sport is not on the slate." />;
  if (sport.isError) {
    return (
      <StateView
        kind="error"
        title="Sport analytics could not be loaded."
        action={
          <Button variant="ghost" onClick={() => void sport.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }
  const data = sport.data;
  const accent = SPORT_ACCENT[sportId as SportId];
  const tiers: string[] = [];
  if (data) {
    for (const tier of TIER_ORDER) {
      if (data.tierBucketGrid.some((row) => row.tier === tier)) tiers.push(tier);
    }
    for (const row of data.tierBucketGrid) {
      if (!tiers.includes(row.tier)) tiers.push(row.tier);
    }
  }
  const promptNote = data ? modelPromptNote(data.modelPromptGrid) : null;
  const calibrationReport = calibration.data;
  const modelOptions = filters.data?.models?.length ? filters.data.models : ['jev', 'tail-jev'];
  const currentModel = params.get('model') ?? '';
  const modelSelectValues =
    currentModel && !modelOptions.includes(currentModel) ? [...modelOptions, currentModel] : modelOptions;
  const promptOptions = filters.data?.promptVersions ?? [];
  const currentPrompt = params.get('promptVersion') ?? '';
  const promptSelectValues =
    currentPrompt && !promptOptions.includes(currentPrompt) ? [currentPrompt, ...promptOptions] : promptOptions;
  const exportParams = new URLSearchParams(search);
  exportParams.set('sportId', sportId);
  const exportHref = analyticsExportUrl(exportParams.toString());
  const trendPoints = trend.data?.points ?? [];

  if (data && data.summary.n === 0 && data.summary.pending === 0) {
    return (
      <section className={styles.page}>
        <ResultsSwitch />
        <h1 className={shell.pageTitle}>{label}</h1>
        <TabBar
          label="Sports"
          variant="sport"
          value={sportId}
          options={SPORTS.map((item) => ({ ...item, accent: SPORT_ACCENT[item.value as SportId] }))}
          onChange={(value) => navigate(`/analytics/${value}?${search}`)}
          renderLabel={(option) => (
            <>
              <SportIcon
                sport={option.value as SportId}
                style={{ color: option.accent ?? SPORT_ACCENT[option.value as SportId] }}
              />
              <span>{option.label}</span>
            </>
          )}
        />
        <AnalyticsFilterBar
          from={params.get('from') ?? ''}
          to={params.get('to') ?? ''}
          minDay={filters.data?.minDay ?? null}
          maxDay={filters.data?.maxDay ?? null}
          modelOptions={modelSelectValues}
          currentModel={currentModel}
          promptOptions={promptSelectValues}
          currentPrompt={currentPrompt}
          scope={params.get('scope') ?? 'picks'}
          risk={params.get('risk') ?? ''}
          mergePreRisk={params.get('mergePreRisk') === '1'}
          exportHref={exportHref}
          exportDownload={`analytics-${sportId}.csv`}
          onUpdate={update}
        />
        <StateView
          kind="empty"
          title={`No graded ${label} picks in this range.`}
          action={
            <ButtonLink to={`/analytics?${search}`} variant="ghost">
              See all sports
            </ButtonLink>
          }
        />
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>{label}</h1>
      <TabBar
        label="Sports"
        variant="sport"
        value={sportId}
        options={SPORTS.map((item) => ({ ...item, accent: SPORT_ACCENT[item.value as SportId] }))}
        onChange={(value) => navigate(`/analytics/${value}?${search}`)}
        renderLabel={(option) => (
          <>
            <SportIcon
              sport={option.value as SportId}
              style={{ color: option.accent ?? SPORT_ACCENT[option.value as SportId] }}
            />
            <span>{option.label}</span>
          </>
        )}
      />
      <AnalyticsFilterBar
        from={params.get('from') ?? ''}
        to={params.get('to') ?? ''}
        minDay={filters.data?.minDay ?? null}
        maxDay={filters.data?.maxDay ?? null}
        modelOptions={modelSelectValues}
        currentModel={currentModel}
        promptOptions={promptSelectValues}
        currentPrompt={currentPrompt}
        scope={params.get('scope') ?? 'picks'}
        risk={params.get('risk') ?? ''}
        mergePreRisk={params.get('mergePreRisk') === '1'}
        exportHref={exportHref}
        exportDownload={`analytics-${sportId}.csv`}
        onUpdate={update}
      />
      <FieldSwap pending={!data} label="Loading sport analytics.">
        {data ? (
          <>
            <p className="sr" aria-live="polite">
              {live
                ? `Filters updated. Showing ${label}: record ${record(data.summary)} \u00b7 hit ratio ${pct(data.summary.hit)} \u00b7 ${verdictText(data.summary.verdict).toLowerCase()} \u00b7 ${unitsLong(data.summary.netUnits)}.`
                : ''}
            </p>
            <section aria-labelledby="clv-title">
              <h2 id="clv-title">Closing line value</h2>
              {clvSummaryLines(data.clv).map((line) => (
                <p key={line} className={styles.help}>
                  {line}
                </p>
              ))}
            </section>
            <div className={styles.kpis}>
              <article className={styles.tile} data-pane="">
                <p className={styles.tileLabel}>Record</p>
                <p>
                  {record(data.summary)} · {pct(data.summary.hit)}
                  {wilsonCiText(data.summary.ci) ? ` (${wilsonCiText(data.summary.ci)})` : ''}
                </p>
                {data.summary.lowSample ? (
                  <p>
                    <LowSampleChip n={data.summary.n} />
                  </p>
                ) : null}
              </article>
              <article className={styles.tile} data-pane="">
                <p className={styles.tileLabel}>Vs the market</p>
                <p>
                  {points(data.summary.delta)} · {verdictText(data.summary.verdict)}
                </p>
              </article>
              <article className={styles.tile} data-pane="">
                <p className={styles.tileLabel}>Units</p>
                <p>{units(data.summary.netUnits)}</p>
              </article>
              <article className={styles.tile} data-pane="">
                <p className={styles.tileLabel}>Brier score</p>
                <p>
                  {data.summary.brierModel == null ? '—' : data.summary.brierModel.toFixed(3)} vs market{' '}
                  {data.summary.brierMarket == null ? '—' : data.summary.brierMarket.toFixed(3)} {'\u2014'} lower is
                  better.
                </p>
              </article>
            </div>
            <p className={styles.help}>
              The model half of the Brier score uses verify confidence as a probability proxy; it is not a calibrated
              win probability.
            </p>
            <p className={styles.help}>
              {'\u201c'}No clear edge yet{'\u201d'} means the Wilson CI includes the market{"'"}s expected hit rate
              {'\u2014'} a points gap alone is not an edge.
            </p>
            <section aria-labelledby="trend-title">
              <h2 id="trend-title">Rolling 20-pick hit ratio</h2>
              <TabBar
                variant="segment"
                label="Trend view"
                semantics="radio"
                value={chart}
                options={[
                  { value: 'chart', label: 'Chart' },
                  { value: 'table', label: 'Table' },
                ]}
                onChange={setChart}
              />
              {trend.isError ? (
                <StateView
                  kind="error"
                  heading="p"
                  title="Trend could not be loaded."
                  action={
                    <Button variant="ghost" onClick={() => void trend.refetch()}>
                      Try again
                    </Button>
                  }
                />
              ) : trend.isPending ? (
                <Skeleton label="Loading trend chart." />
              ) : chart === 'chart' ? (
                <figure>
                  <LineChart points={trendPoints} accent={accent} />
                  <figcaption>
                    {trendPoints.at(-1)
                      ? `Last window ${pct(trendPoints.at(-1)?.rollingHit ?? null)}.`
                      : 'No graded picks yet.'}{' '}
                    Each point is the hit ratio of the most recent 20 graded picks.
                    {trendPoints.some((point) => point.warming)
                      ? ' Dashed = fewer than 20 picks so far (window warming up).'
                      : ''}
                  </figcaption>
                </figure>
              ) : (
                <>
                  <ScrollRegion>
                    <table className={styles.table}>
                      <caption>
                        {showAll ? `All ${trendPoints.length} windows` : `Latest 20 of ${trendPoints.length} windows`}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Day</th>
                          <th scope="col">Pick #</th>
                          <th scope="col">Rolling hit</th>
                          <th scope="col">Window</th>
                          <th scope="col">Units</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(showAll ? trendPoints : trendPoints.slice(-20)).map((point) => (
                          <tr key={point.idx}>
                            <td>{point.day}</td>
                            <td>{point.idx}</td>
                            <td>{pct(point.rollingHit)}</td>
                            <td>{point.windowN}</td>
                            <td>{units(point.cumUnits)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ScrollRegion>
                  {trendPoints.length > 20 ? (
                    <Button variant="ghost" onClick={() => setShowAll((value) => !value)}>
                      {showAll ? 'Show latest' : 'Show all'}
                    </Button>
                  ) : null}
                </>
              )}
            </section>
            <section aria-labelledby="market-title">
              <h2 id="market-title">Markets</h2>
              <ScrollRegion>
                <table className={styles.table}>
                  <caption className={styles.srOnly}>Markets</caption>
                  <thead>
                    <tr>
                      <th scope="col">Market</th>
                      <th scope="col">Record (W–L–P)</th>
                      <th scope="col">Hit</th>
                      <th scope="col">n</th>
                      <th scope="col">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.markets.map((row) => (
                      <tr key={row.key}>
                        <td>{marketLabel(row.label)}</td>
                        <td>{record(row)}</td>
                        <td>
                          <HitCell row={row} />
                        </td>
                        <td>{row.n}</td>
                        <td>{units(row.netUnits)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
              <p className={styles.help}>{CI_FOOTNOTE}</p>
            </section>
            {data.riskTiers.length ? (
              <section aria-labelledby="risk-title">
                <h2 id="risk-title">Risk tiers</h2>
                <ScrollRegion>
                  <table className={styles.table}>
                    <caption className={styles.srOnly}>Risk tiers</caption>
                    <thead>
                      <tr>
                        <th scope="col">Risk tier</th>
                        <th scope="col">Record (W–L–P)</th>
                        <th scope="col">Hit</th>
                        <th scope="col">n</th>
                        <th scope="col">Units</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.riskTiers.map((row) => (
                        <tr key={row.key}>
                          <td>{RISK_LABEL[row.key] ?? row.label}</td>
                          <td>{record(row)}</td>
                          <td>
                            <HitCell row={row} />
                          </td>
                          <td>{row.n}</td>
                          <td>{units(row.netUnits)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              </section>
            ) : null}
            {tiers.length ? (
              <section aria-labelledby="tier-title">
                <h2 id="tier-title">By verify confidence</h2>
                <ScrollRegion>
                  <table className={styles.table}>
                    <caption className={styles.srOnly}>By verify confidence</caption>
                    <thead>
                      <tr>
                        <th scope="col">Tier</th>
                        {BUCKETS.map(([, name]) => (
                          <th key={name} scope="col">
                            {name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tiers.map((tier) => (
                        <tr key={tier}>
                          <th scope="row">{TIER_LABEL[tier] ?? tier}</th>
                          {BUCKETS.map(([bucket]) => (
                            <td key={bucket}>
                              {tierCell(data.tierBucketGrid.find((row) => row.tier === tier && row.bucket === bucket))}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
                <p className={styles.help}>
                  Cell = hit ratio (picks) {'\u00b7'} points vs market. {'\u201c'}Low n{'\u201d'} = fewer than 15 picks.
                </p>
              </section>
            ) : null}
            <section aria-labelledby="prompt-title">
              <h2 id="prompt-title">Model and prompt</h2>
              {data.modelPromptGrid.length ? (
                <ScrollRegion>
                  <table className={styles.table}>
                    <caption className={styles.srOnly}>Model and prompt</caption>
                    <thead>
                      <tr>
                        <th scope="col">Model · prompt</th>
                        <th scope="col">Record (W–L–P)</th>
                        <th scope="col">Hit</th>
                        <th scope="col">n</th>
                        <th scope="col">Units</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.modelPromptGrid.map((row) => (
                        <tr key={row.key}>
                          <td>{promptLabel(row.label)}</td>
                          <td>{record(row)}</td>
                          <td>
                            <HitCell row={row} />
                          </td>
                          <td>{row.n}</td>
                          <td>{units(row.netUnits)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              ) : (
                <p>No model split in this range.</p>
              )}
              {promptNote ? <p>{promptNote}</p> : null}
            </section>
            {data.leagues.length > 1 ? (
              <section aria-labelledby="league-title">
                <h2 id="league-title">Leagues</h2>
                <ScrollRegion>
                  <table className={styles.table}>
                    <caption className={styles.srOnly}>Leagues</caption>
                    <thead>
                      <tr>
                        <th scope="col">League</th>
                        <th scope="col">Record (W–L–P)</th>
                        <th scope="col">Hit</th>
                        <th scope="col">n</th>
                        <th scope="col">Units</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.leagues.map((row) => (
                        <tr key={row.key}>
                          <td>{row.label}</td>
                          <td>{record(row)}</td>
                          <td>
                            <HitCell row={row} />
                          </td>
                          <td>{row.n}</td>
                          <td>{units(row.netUnits)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              </section>
            ) : null}
            <section aria-labelledby="calibration-title">
              <h2 id="calibration-title">Calibration</h2>
              {calibrationReport ? (
                <figure>
                  <CalibrationPlot
                    model={calibrationReport.model.buckets}
                    market={calibrationReport.market.buckets}
                    accent={accent}
                  />
                  <ScrollRegion>
                    <table className={styles.table}>
                      <caption>Model buckets</caption>
                      <thead>
                        <tr>
                          <th scope="col">Bucket</th>
                          <th scope="col">Picks (n)</th>
                          <th scope="col">Mean predicted probability</th>
                          <th scope="col">Hit rate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {calibrationReport.model.buckets
                          .filter((bucket) => bucket.n > 0)
                          .map((bucket) => (
                            <tr key={`model-${bucket.key}`}>
                              <td>{bucket.key}</td>
                              <td>{bucket.n}</td>
                              <td>{pct(bucket.meanP)}</td>
                              <td>
                                {pct(bucket.hitRate)}
                                {bucket.lowSample ? (
                                  <>
                                    {' '}
                                    <LowSampleChip n={bucket.n} />
                                  </>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </ScrollRegion>
                  <ScrollRegion>
                    <table className={styles.table}>
                      <caption>Market buckets</caption>
                      <thead>
                        <tr>
                          <th scope="col">Bucket</th>
                          <th scope="col">Picks (n)</th>
                          <th scope="col">Mean predicted probability</th>
                          <th scope="col">Hit rate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {calibrationReport.market.buckets
                          .filter((bucket) => bucket.n > 0)
                          .map((bucket) => (
                            <tr key={`market-${bucket.key}`}>
                              <td>{bucket.key}</td>
                              <td>{bucket.n}</td>
                              <td>{pct(bucket.meanP)}</td>
                              <td>
                                {pct(bucket.hitRate)}
                                {bucket.lowSample ? (
                                  <>
                                    {' '}
                                    <LowSampleChip n={bucket.n} />
                                  </>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </ScrollRegion>
                  <figcaption>{gapLine(calibrationReport)}</figcaption>
                </figure>
              ) : calibration.isPending ? (
                <FieldMark label="Loading calibration." size="compact" />
              ) : calibration.isError ? (
                <StateView
                  kind="error"
                  heading="p"
                  title="Calibration could not be loaded."
                  action={
                    <Button variant="ghost" onClick={() => void calibration.refetch()}>
                      Try again
                    </Button>
                  }
                />
              ) : (
                <p>Calibration could not be loaded.</p>
              )}
            </section>
            <section aria-labelledby="tags-title">
              <h2 id="tags-title">Failure tags</h2>
              <ul>
                {data.topTags.map((tag) => (
                  <li key={tag.tag}>
                    {tag.label} · {tag.severity} · {tag.legs} {tag.legs === 1 ? 'leg' : 'legs'}
                    <Link className={styles.pageLink} to={`/review?view=runs&sport=${sportId}&tag=${tag.tag}`}>
                      {' '}
                      Review these runs
                    </Link>
                  </li>
                ))}
              </ul>
              {!data.topTags.length ? <p>No failure tags in this range.</p> : null}
            </section>
          </>
        ) : null}
      </FieldSwap>
    </section>
  );
}
