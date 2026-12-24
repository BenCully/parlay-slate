import { Fragment, type ReactNode } from 'react';
import styles from './analytics.module.css';
import { lowSampleText, pct, wilsonCiText } from './analytics-format';

/**
 * Adjacent low-sample caveat for a hit ratio built on fewer than 15 decided
 * picks. The pill stays one token wide; the full sentence is in the name
 * and the tooltip. No ratio exists at n = 0, so no chip.
 */
export function LowSampleChip({ n }: { n: number }) {
  if (n <= 0) return null;
  const text = lowSampleText(n);
  return (
    <span className={styles.lowChip} title={text}>
      <span aria-hidden="true">Low n · {n}</span>
      <span className={styles.srOnly}>{text}</span>
    </span>
  );
}

type HitRow = {
  hit: number | null;
  ci?: readonly [number, number] | null;
  n: number;
  lowSample: boolean;
};

/** One hit cell (ANLY-09): percent, labelled Wilson interval, low-n pill. An em dash when n = 0. */
export function HitCell({ row }: { row: HitRow }) {
  if (row.n === 0) return <>{'\u2014'}</>;
  const ci = wilsonCiText(row.ci);
  return (
    <span className={styles.hitLine}>
      <span>{pct(row.hit)}</span>
      {ci ? <span className={styles.ci}>{ci}</span> : null}
      {row.lowSample ? <LowSampleChip n={row.n} /> : null}
    </span>
  );
}

/**
 * Keyboard-focusable scroll container for wide tables. A scrollable region
 * needs a tab stop so keyboard users can scroll it sideways.
 */
export function ScrollRegion({ children }: { children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must stay keyboard-focusable
    <div className={styles.scroll} tabIndex={0}>
      {children}
    </div>
  );
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

export type WhiskerBarProps = {
  hit: number | null;
  ci?: readonly [number, number] | null;
  lowSample?: boolean;
};

/** Decorative hit-rate whisker; the adjacent Wilson text carries the values. */
export function WhiskerBar({ hit, ci, lowSample = false }: WhiskerBarProps) {
  if (hit == null || !Number.isFinite(hit)) return null;
  const marker = clamp01(hit) * 100;
  const lo = ci ? clamp01(ci[0]) * 100 : null;
  const hi = ci ? clamp01(ci[1]) * 100 : null;
  return (
    <span
      className={`${styles.whisker} ${lowSample ? styles.whiskerMuted : ''}`}
      data-testid="whisker-bar"
      aria-hidden="true"
    >
      <span className={styles.whiskerTrack} />
      {lo != null && hi != null ? (
        <span className={styles.whiskerInterval} style={{ left: `${lo}%`, width: `${Math.max(0, hi - lo)}%` }} />
      ) : null}
      <span className={styles.whiskerMarker} style={{ left: `${marker}%` }} />
    </span>
  );
}

type LineChartPoint = {
  day: string;
  rollingHit: number;
  windowN?: number;
  cumUnits?: number;
  warming?: boolean;
  ci?: readonly [number, number] | null;
  // Server row number (1-based graded-pick sequence). Present on API points;
  // keeps the total count truthful when the series is downsampled.
  idx?: number;
};

export type LineChartProps = {
  points: readonly LineChartPoint[];
  accent?: string;
};

const LINE_LEFT = 28;
const LINE_RIGHT = 232;
const LINE_TOP = 8;
const LINE_BOTTOM = 64;

function lineX(index: number, count: number) {
  if (count <= 1) return LINE_LEFT;
  return LINE_LEFT + (index / (count - 1)) * (LINE_RIGHT - LINE_LEFT);
}

function lineY(value: number) {
  return LINE_TOP + (1 - clamp01(value)) * (LINE_BOTTOM - LINE_TOP);
}

/** Rolling hit-rate line with 0/25/50/75/100% gridlines and an optional CI band. */
export function LineChart({ points, accent }: LineChartProps) {
  const stroke = accent ?? 'currentColor';
  const last = points.at(-1);
  const gradedCount = last?.idx != null && Number.isFinite(last.idx) && last.idx > 0 ? last.idx : points.length;
  const ariaLabel = last
    ? `Rolling 20-pick hit ratio. ${gradedCount} graded picks. Last window ${pct(last.rollingHit)} on ${last.day}.`
    : 'Rolling 20-pick hit ratio. 0 graded picks.';
  const hasWarming = points.some((point) => point.warming);

  const tickIndexes: number[] = [];
  if (points.length) {
    for (const index of [
      0,
      Math.floor((points.length - 1) / 3),
      Math.floor(((points.length - 1) * 2) / 3),
      points.length - 1,
    ]) {
      if (!tickIndexes.includes(index)) tickIndexes.push(index);
    }
  }

  const coords = points.map((point, index) => `${lineX(index, points.length)},${lineY(point.rollingHit)}`).join(' ');

  const bandPoints = points
    .map((point, index) => ({ point, index }))
    .filter(
      (row): row is { point: LineChartPoint & { ci: readonly [number, number] }; index: number } =>
        row.point.ci != null,
    );
  const band =
    bandPoints.length >= 2
      ? [
          ...bandPoints.map((row) => `${lineX(row.index, points.length)},${lineY(row.point.ci[1])}`),
          ...[...bandPoints].reverse().map((row) => `${lineX(row.index, points.length)},${lineY(row.point.ci[0])}`),
        ].join(' ')
      : null;

  const warmingSegments: string[] = [];
  let warmingRun: { point: LineChartPoint; index: number }[] = [];
  const flushWarmingRun = () => {
    if (warmingRun.length >= 2)
      warmingSegments.push(
        warmingRun.map((row) => `${lineX(row.index, points.length)},${lineY(row.point.rollingHit)}`).join(' '),
      );
    warmingRun = [];
  };
  points.forEach((point, index) => {
    if (point.warming) warmingRun.push({ point, index });
    else flushWarmingRun();
  });
  flushWarmingRun();

  const lastX = last ? lineX(points.length - 1, points.length) : 0;
  const lastY = last ? lineY(last.rollingHit) : 0;
  const endLabelX = lastX > LINE_RIGHT - 12 ? LINE_RIGHT : Math.min(LINE_RIGHT, lastX + 5);
  const endLabelY = last ? Math.max(LINE_TOP, Math.min(LINE_BOTTOM - 4, lastY - 9)) : 0;
  const endLabelAnchor = lastX > LINE_RIGHT - 12 ? 'end' : 'start';

  return (
    <>
      <svg
        className={styles.chart}
        viewBox="0 0 240 80"
        role="img"
        aria-label={ariaLabel}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: focusable chart summary (pinned by the analytics UI test) so keyboard users can reach the aria-label
        tabIndex={0}
        data-testid="line-chart"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((value) => {
          const y = lineY(value);
          return (
            <Fragment key={value}>
              <line
                x1={LINE_LEFT}
                x2={LINE_RIGHT}
                y1={y}
                y2={y}
                stroke="var(--line)"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
              <text
                className={styles.chartLabel}
                x={LINE_LEFT - 4}
                y={y + 2.5}
                textAnchor="end"
              >{`${Math.round(value * 100)}%`}</text>
            </Fragment>
          );
        })}
        <line
          x1={LINE_LEFT}
          x2={LINE_RIGHT}
          y1={LINE_BOTTOM}
          y2={LINE_BOTTOM}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        <line
          x1={LINE_LEFT}
          x2={LINE_LEFT}
          y1={LINE_TOP}
          y2={LINE_BOTTOM}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        {band ? <polygon points={band} fill={stroke} fillOpacity="0.18" stroke="none" /> : null}
        {points.length >= 2 ? <polyline fill="none" stroke={stroke} strokeWidth="2" points={coords} /> : null}
        {warmingSegments.map((segment) => (
          <polyline
            key={segment}
            fill="none"
            stroke={stroke}
            strokeWidth="2"
            strokeDasharray="3 3"
            opacity="0.7"
            points={segment}
          />
        ))}
        {points.map((point, index) => (
          <circle
            key={
              point.idx != null
                ? `${point.day}-${point.idx}`
                : `${point.day}-${point.rollingHit}-${point.cumUnits ?? ''}-${point.windowN ?? ''}`
            }
            cx={lineX(index, points.length)}
            cy={lineY(point.rollingHit)}
            r={point.warming ? 2.4 : 1.8}
            fill={point.warming ? 'none' : stroke}
            stroke={stroke}
            strokeWidth="1.2"
            opacity={point.warming ? 0.65 : 1}
          >
            <title>{`${point.day}: ${pct(point.rollingHit)} rolling hit${point.windowN != null ? ` (${point.windowN} picks)` : ''}`}</title>
          </circle>
        ))}
        {last ? (
          <text className={styles.chartEndLabel} x={endLabelX} y={endLabelY} textAnchor={endLabelAnchor}>
            {pct(last.rollingHit)}
          </text>
        ) : null}
        {tickIndexes.map((index) => (
          <text key={index} className={styles.chartLabel} x={lineX(index, points.length)} y={76} textAnchor="middle">
            {points[index]?.day}
          </text>
        ))}
      </svg>
      {points.length ? (
        <p className={styles.smallNote}>Each point is the hit ratio of the most recent 20 graded picks.</p>
      ) : null}
      {hasWarming ? (
        <div className={styles.chartLegend}>
          <span className={styles.chartLegendItem}>Dashed = fewer than 20 picks so far (window warming up).</span>
        </div>
      ) : null}
    </>
  );
}

type CalibrationBucket = {
  key: string;
  n: number;
  meanP: number | null;
  hitRate: number | null;
  lowSample?: boolean;
  // Server gap (hit rate minus mean predicted probability) when supplied;
  // derived from hitRate/meanP otherwise. Never claimed for low-sample buckets.
  gap?: number | null;
};

export type CalibrationPlotProps = {
  model: readonly CalibrationBucket[];
  market: readonly CalibrationBucket[];
  accent?: string;
};

const CAL_LEFT = 32;
const CAL_RIGHT = 234;
const CAL_TOP = 12;
const CAL_BOTTOM = 148;

function calX(value: number) {
  return CAL_LEFT + clamp01(value) * (CAL_RIGHT - CAL_LEFT);
}

function calY(value: number) {
  return CAL_TOP + (1 - clamp01(value)) * (CAL_BOTTOM - CAL_TOP);
}

function plottable(bucket: CalibrationBucket) {
  return (
    bucket.n > 0 &&
    bucket.hitRate != null &&
    bucket.meanP != null &&
    Number.isFinite(bucket.hitRate) &&
    Number.isFinite(bucket.meanP)
  );
}

/** Mean predicted probability (x) versus hit rate (y), with the diagonal. */
export function CalibrationPlot({ model, market, accent }: CalibrationPlotProps) {
  const modelColor = accent ?? 'var(--ice)';
  const marketColor = 'var(--ice)';
  const modelPoints = model.filter(plottable);
  const marketPoints = market.filter(plottable);

  // Summary for the svg itself. The gap claim mirrors the page figcaption:
  // only buckets the server did not flag low-sample may support it.
  const gapOf = (bucket: CalibrationBucket) =>
    bucket.gap != null && Number.isFinite(bucket.gap)
      ? bucket.gap
      : bucket.hitRate != null && bucket.meanP != null
        ? bucket.hitRate - bucket.meanP
        : null;
  const gapCandidates = [
    ...modelPoints.map((bucket) => ({ side: 'model', bucket })),
    ...marketPoints.map((bucket) => ({ side: 'market', bucket })),
  ]
    .map((row) => ({ ...row, gap: gapOf(row.bucket) }))
    .filter((row) => row.gap != null && !row.bucket.lowSample);
  const biggestGap = gapCandidates.reduce<(typeof gapCandidates)[number] | null>((best, row) => {
    if (!best || Math.abs(row.gap ?? 0) > Math.abs(best.gap ?? 0)) return row;
    return best;
  }, null);
  const gapClaim =
    biggestGap?.gap != null
      ? `Biggest gap: ${biggestGap.side} ${biggestGap.bucket.key}, ${biggestGap.gap > 0 ? '+' : ''}${(biggestGap.gap * 100).toFixed(1)} pts (based on n = ${biggestGap.bucket.n} picks).`
      : 'Not enough picks to call a calibration gap yet.';
  const bucketWord = (count: number) => (count === 1 ? 'bucket' : 'buckets');
  const pickWord = (count: number) => (count === 1 ? 'pick' : 'picks');
  const modelPicks = modelPoints.reduce((sum, bucket) => sum + bucket.n, 0);
  const marketPicks = marketPoints.reduce((sum, bucket) => sum + bucket.n, 0);
  const calibrationLabel =
    `Calibration: model and market predicted probability vs hit rate. ` +
    `Points on the dashed diagonal are calibrated. ` +
    `${modelPoints.length} model ${bucketWord(modelPoints.length)} (${modelPicks} ${pickWord(modelPicks)}), ` +
    `${marketPoints.length} market ${bucketWord(marketPoints.length)} (${marketPicks} ${pickWord(marketPicks)}). ` +
    gapClaim;

  return (
    <>
      <svg
        className={`${styles.chart} ${styles.calibrationChart}`}
        viewBox="0 0 240 180"
        role="img"
        aria-label={calibrationLabel}
        data-testid="calibration-plot"
      >
        {[0, 0.5, 1].map((value) => (
          <Fragment key={`grid-${value}`}>
            <line
              x1={CAL_LEFT}
              x2={CAL_RIGHT}
              y1={calY(value)}
              y2={calY(value)}
              stroke="var(--line)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <line
              x1={calX(value)}
              x2={calX(value)}
              y1={CAL_TOP}
              y2={CAL_BOTTOM}
              stroke="var(--line)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <text
              className={styles.chartLabel}
              x={CAL_LEFT - 4}
              y={calY(value) + 2.5}
              textAnchor="end"
            >{`${Math.round(value * 100)}%`}</text>
            <text
              className={styles.chartLabel}
              x={calX(value)}
              y={CAL_BOTTOM + 12}
              textAnchor="middle"
            >{`${Math.round(value * 100)}%`}</text>
          </Fragment>
        ))}
        <line
          x1={calX(0)}
          y1={calY(0)}
          x2={calX(1)}
          y2={calY(1)}
          stroke="var(--muted)"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <line
          x1={CAL_LEFT}
          x2={CAL_RIGHT}
          y1={CAL_BOTTOM}
          y2={CAL_BOTTOM}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        <line x1={CAL_LEFT} x2={CAL_LEFT} y1={CAL_TOP} y2={CAL_BOTTOM} stroke="var(--border-strong)" strokeWidth="1" />
        <text className={styles.chartAxisLabel} x={(CAL_LEFT + CAL_RIGHT) / 2} y={176} textAnchor="middle">
          Mean predicted probability
        </text>
        <text
          className={styles.chartAxisLabel}
          x={10}
          y={(CAL_TOP + CAL_BOTTOM) / 2}
          textAnchor="middle"
          transform={`rotate(-90 10 ${(CAL_TOP + CAL_BOTTOM) / 2})`}
        >
          Hit rate
        </text>
        {modelPoints.map((bucket) => {
          const label = `Model bucket ${bucket.key}: predicted ${pct(bucket.meanP)}, hit ${pct(bucket.hitRate)}, n ${bucket.n}`;
          return (
            <circle
              key={`model-${bucket.key}`}
              cx={calX(bucket.meanP ?? 0)}
              cy={calY(bucket.hitRate ?? 0)}
              r="3.5"
              tabIndex={0}
              aria-label={label}
              fill={bucket.lowSample ? 'none' : modelColor}
              stroke={modelColor}
              strokeWidth="1.5"
            >
              <title>{label}</title>
            </circle>
          );
        })}
        {marketPoints.map((bucket) => {
          const label = `Market bucket ${bucket.key}: predicted ${pct(bucket.meanP)}, hit ${pct(bucket.hitRate)}, n ${bucket.n}`;
          return (
            <rect
              key={`market-${bucket.key}`}
              x={calX(bucket.meanP ?? 0) - 3}
              y={calY(bucket.hitRate ?? 0) - 3}
              width="6"
              height="6"
              tabIndex={0}
              aria-label={label}
              fill={bucket.lowSample ? 'none' : marketColor}
              stroke={marketColor}
              strokeWidth="1.5"
            >
              <title>{label}</title>
            </rect>
          );
        })}
        {!modelPoints.length && !marketPoints.length ? (
          <text
            className={styles.chartLabel}
            x={(CAL_LEFT + CAL_RIGHT) / 2}
            y={(CAL_TOP + CAL_BOTTOM) / 2}
            textAnchor="middle"
          >
            No buckets with picks yet.
          </text>
        ) : null}
      </svg>
      <div className={styles.chartLegend}>
        <span className={styles.chartLegendItem}>
          <svg width="12" height="12" aria-hidden="true" focusable="false">
            <circle cx="6" cy="6" r="3.5" fill={modelColor} stroke={modelColor} strokeWidth="1.5" />
          </svg>
          Model
        </span>
        <span className={styles.chartLegendItem}>
          <svg width="12" height="12" aria-hidden="true" focusable="false">
            <rect x="2.5" y="2.5" width="7" height="7" fill={marketColor} stroke={marketColor} strokeWidth="1.5" />
          </svg>
          Market
        </span>
        <span className={styles.chartLegendItem}>
          <svg width="12" height="12" aria-hidden="true" focusable="false">
            <circle cx="6" cy="6" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          Hollow marker = low sample (fewer than 15 picks)
        </span>
      </div>
    </>
  );
}
