import { Fragment } from 'react';
import styles from './analytics.module.css';
import { lowSampleText, pct } from './analytics-format';

/** Adjacent low-sample caveat for a hit ratio built on fewer than 15 decided picks. No ratio exists at n = 0, so no chip. */
export function LowSampleChip({ n }: { n: number }) {
  if (n <= 0) return null;
  return <span className={styles.lowChip}>{lowSampleText(n)}</span>;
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
  const ariaLabel = last
    ? `Rolling hit rate, last point ${pct(last.rollingHit)} on ${last.day}`
    : 'Rolling hit rate, no points yet';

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

  const bandPoints = points.map((point, index) => ({ point, index })).filter((row) => row.point.ci != null);
  const band =
    bandPoints.length >= 2
      ? [
          ...bandPoints.map((row) => `${lineX(row.index, points.length)},${lineY(row.point.ci![1])}`),
          ...[...bandPoints].reverse().map((row) => `${lineX(row.index, points.length)},${lineY(row.point.ci![0])}`),
        ].join(' ')
      : null;

  const warmingSegments: string[] = [];
  let runIndexes: number[] = [];
  points.forEach((point, index) => {
    if (point.warming) runIndexes.push(index);
    else {
      if (runIndexes.length >= 2)
        warmingSegments.push(
          runIndexes.map((i) => `${lineX(i, points.length)},${lineY(points[i]!.rollingHit)}`).join(' '),
        );
      runIndexes = [];
    }
  });
  if (runIndexes.length >= 2)
    warmingSegments.push(runIndexes.map((i) => `${lineX(i, points.length)},${lineY(points[i]!.rollingHit)}`).join(' '));

  const lastX = last ? lineX(points.length - 1, points.length) : 0;
  const lastY = last ? lineY(last.rollingHit) : 0;

  return (
    <svg
      className={styles.chart}
      viewBox="0 0 240 80"
      role="img"
      aria-label={ariaLabel}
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
          key={`${point.day}-${index}`}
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
        <text
          className={styles.chartEndLabel}
          x={lastX > 200 ? LINE_RIGHT : lastX}
          y={Math.max(8, Math.min(LINE_BOTTOM, lastY - 5))}
          textAnchor={lastX > 200 ? 'end' : 'middle'}
        >
          {pct(last.rollingHit)}
        </text>
      ) : null}
      {tickIndexes.map((index) => (
        <text key={index} className={styles.chartLabel} x={lineX(index, points.length)} y={76} textAnchor="middle">
          {points[index]?.day}
        </text>
      ))}
    </svg>
  );
}

type CalibrationBucket = {
  key: string;
  n: number;
  meanP: number | null;
  hitRate: number | null;
  lowSample?: boolean;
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

  return (
    <>
      <svg
        className={`${styles.chart} ${styles.calibrationChart}`}
        viewBox="0 0 240 180"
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
