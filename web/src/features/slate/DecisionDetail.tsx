import type { RowDto } from '../../../../shared/contracts.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { actionClass, rowTitle } from '../format';
import styles from './slate.module.css';

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', call: 'call' };

export function DecisionDetail({ row, titleId }: { row: RowDto; titleId: string }) {
  return (
    <div className={styles.detail}>
      <h2 id={titleId}>{rowTitle(row)}</h2>
      {row.legacy ? <LegacyDetail row={row} /> : <StructuredDetail row={row} />}
    </div>
  );
}

function LegacyDetail({ row }: { row: Extract<RowDto, { legacy: true }> }) {
  const cells = row.columns.map((column, index) => ({ column, value: row.cells[index] ?? '' }));
  return (
    <>
      <p><Badge>Stored</Badge> Stored legacy text. These cells were not turned into prices, confidence, or event ids.</p>
      <dl className={styles.facts}>
        {cells.map((cell) => (
          <div key={cell.column}>
            <dt>{cell.column}</dt>
            <dd>{cell.value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function StructuredDetail({ row }: { row: Extract<RowDto, { legacy: false }> }) {
  const tone = TONE[actionClass(row.action)] ?? 'pass';
  return (
    <>
      <p><Badge tone={tone}>{row.actionLabel}</Badge></p>
      <dl className={styles.facts}>
        <div>
          <dt>Verdict</dt>
          <dd>{row.verdict ?? 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Confidence in the verdict</dt>
          <dd>
            {row.confidence == null ? 'Not recorded' : row.confidence.toFixed(2)}
            . This is confidence in the verdict, not a win probability.
          </dd>
        </div>
        <div>
          <dt>Market implied probability</dt>
          <dd>
            {row.implied == null ? 'Not recorded' : `${(row.implied * 100).toFixed(1)}%`}
            . Separate from verification confidence. The 0.60 gate uses the posted price, vig included.
          </dd>
        </div>
        <div>
          <dt>Quote</dt>
          <dd>{row.priceText ?? 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Book</dt>
          <dd>{row.book ?? 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Kickoff</dt>
          <dd>{row.kickoffLabel || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Eligibility</dt>
          <dd>{row.eligibility || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Slip</dt>
          <dd>{row.slip || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Rerank relevance</dt>
          <dd>{row.relevance == null ? 'Not recorded' : row.relevance.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Comment</dt>
          <dd>{row.comment || 'Not recorded'}</dd>
        </div>
      </dl>
      {row.warning ? <p className={styles.warning} role="status">{row.warning}</p> : null}
    </>
  );
}
