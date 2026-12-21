import { Link } from 'react-router-dom';
import type { AnalyticsOverviewDto } from '../../../../shared/analytics-contracts.js';
import { formatAmerican } from '../../../../shared/parlay-math.js';
import { SportIcon } from '../../components/SportIcon';
import { SPORT_ACCENT } from '../sport-accent';
import { type SportId, sportId } from '../sport-id';
import styles from './analytics.module.css';
import { pct, points, record, units, verdictText } from './analytics-format';
import { HitCell, ScrollRegion, WhiskerBar } from './charts';

const CI_FOOTNOTE =
  'Wilson CI is the range the true hit ratio plausibly falls in given this sample size. A wide range means few picks \u2014 check n before comparing sports.';
const EDGE_FOOTNOTE =
  '\u201cNo clear edge yet\u201d means the Wilson CI includes the market\u2019s expected hit rate \u2014 a points gap alone is not an edge.';
const BRIER_FOOTNOTE =
  'Brier score is model versus market. Lower is better. The model half uses verify confidence as a probability proxy; it is not a calibrated win probability.';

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

function brierPair(model: number | null, market: number | null) {
  if (model == null && market == null) return '\u2014';
  const left = model == null ? '\u2014' : model.toFixed(3);
  const right = market == null ? '\u2014' : market.toFixed(3);
  return `${left} / ${right}`;
}

export function SportTable({
  sports,
  sparklines,
  search,
}: {
  sports: AnalyticsOverviewDto['sports'];
  sparklines: AnalyticsOverviewDto['sparklines'];
  search: string;
}) {
  return (
    <section aria-labelledby="sports-title">
      <h2 id="sports-title">Sports</h2>
      <ScrollRegion>
        <table className={styles.table}>
          <caption className={styles.srOnly}>All sports in this range</caption>
          <thead>
            <tr>
              <th scope="col">Sport</th>
              <th scope="col">Record</th>
              <th scope="col">Hit</th>
              <th scope="col">n</th>
              <th scope="col">Vs market</th>
              <th scope="col">Verdict</th>
              <th scope="col">Units</th>
              <th scope="col" title="Net units per decided pick">
                ROI
              </th>
              <th scope="col">Avg price</th>
              <th scope="col" title="Model versus market. Lower is better.">
                Brier
              </th>
              <th scope="col">Trend</th>
            </tr>
          </thead>
          <tbody>
            {sports.map((sport) => {
              const id = sportId(sport.label);
              const empty = sport.n === 0 && sport.pending === 0;
              const spark = sparklines.find((row) => row.sportId === sport.key);
              const trend = spark ? sparkValues(spark.points) : null;
              const accent = SPORT_ACCENT[id as SportId];
              return (
                <tr key={sport.key}>
                  <th scope="row" style={{ boxShadow: `inset 3px 0 0 ${accent}` }}>
                    <span className={styles.sportCell}>
                      <SportIcon sport={id} />
                      <Link
                        className={styles.pageLink}
                        to={`/analytics/${sport.key}?${search}`}
                        aria-label={`${sport.label} analytics \u2014 hit ${pct(sport.hit)}, record ${record(sport)}`}
                      >
                        {sport.label}
                      </Link>
                    </span>
                    {empty ? <span className={styles.sub}>No graded picks in this range.</span> : null}
                  </th>
                  <td>{empty ? '\u2014' : record(sport)}</td>
                  <td>
                    {empty ? (
                      '\u2014'
                    ) : (
                      <span className={styles.hitLine}>
                        <HitCell row={sport} />
                        <WhiskerBar hit={sport.hit} ci={sport.ci} lowSample={sport.lowSample} />
                      </span>
                    )}
                  </td>
                  <td>{sport.n}</td>
                  <td>{empty ? '\u2014' : points(sport.delta)}</td>
                  <td>{empty ? '\u2014' : verdictText(sport.verdict)}</td>
                  <td>{empty ? '\u2014' : units(sport.netUnits)}</td>
                  <td>{empty || sport.roi == null ? '\u2014' : pct(sport.roi)}</td>
                  <td>{sport.avgAmerican == null ? '\u2014' : formatAmerican(sport.avgAmerican) || '\u2014'}</td>
                  <td>{empty ? '\u2014' : brierPair(sport.brierModel, sport.brierMarket)}</td>
                  <td>
                    {trend ? <Sparkline values={trend} /> : '\u2014'}
                    {spark ? <span className={styles.srOnly}>{spark.summary}</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
      <p className={styles.help}>{CI_FOOTNOTE}</p>
      <p className={styles.help}>{EDGE_FOOTNOTE}</p>
      <p className={styles.help}>{BRIER_FOOTNOTE}</p>
    </section>
  );
}
