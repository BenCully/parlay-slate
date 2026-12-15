import type { RowDto } from '../../../../shared/contracts.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { CopyButton } from '../../components/CopyButton';
import { actionClass, displayActionLabel, kickoffText, marketLine, printedAction, rowTitle } from '../format';
import { CrestMark } from './Crest';
import { resolveCrest, useCrestVersion } from './crests';
import styles from './slate.module.css';

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', call: 'call' };

export function DecisionTitle({
  row,
  titleId,
  league,
  sport,
}: {
  row: RowDto;
  titleId: string;
  league: string;
  sport: string;
}) {
  useCrestVersion();
  return (
    <h2 id={titleId} className={styles.detailTitle}>
      <CrestMark crests={titleCrests(row, league, sport)} />
      <span className={styles.wrap}>{rowTitle(row)}</span>
    </h2>
  );
}

/** The badge, the price, and the book sit in the dialog head, under the title. */
export function DecisionHeadMeta({ row }: { row: Extract<RowDto, { legacy: false }> }) {
  const tone = TONE[actionClass(row.action)] ?? 'pass';
  return (
    <div className={styles.headMeta}>
      <Badge tone={tone}>{displayActionLabel(row, { detail: true })}</Badge>
      {row.priceText ? <span>{row.priceText}</span> : null}
      {row.book ? <span>{row.book}</span> : null}
    </div>
  );
}

export function DecisionDetail({
  row,
  league,
  sport,
}: {
  row: RowDto;
  league: string;
  sport: string;
}) {
  return (
    <div className={styles.detail}>
      {row.legacy ? <LegacyDetail row={row} /> : <StructuredDetail row={row} league={league} sport={sport} />}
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
            <dd className={cell.column === 'Slip' ? styles.slipLine : undefined}>
              <span className={styles.wrap}>{cell.column === 'Decision' ? printedAction(cell.value) : cell.value}</span>
              {cell.column === 'Slip' && cell.value ? <CopyButton text={cell.value} label="Copy slip" /> : null}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function titleCrests(row: RowDto, league: string, sport: string) {
  const formula = sport === 'Formula 1';
  if (row.legacy) return [resolveCrest(row.team, formula ? null : league, null, { formula })];
  if (row.market === 'total') {
    const parts = row.matchup.split(/\s@\s/).map((part) => part.trim()).filter(Boolean);
    const names = parts.length === 2 ? parts : [row.team, row.opponent].filter(Boolean);
    return names.map((name) => resolveCrest(name, formula ? null : league, name === row.team ? row.teamMark ?? null : row.opponentMark ?? null, { formula }));
  }
  return [resolveCrest(row.team, formula ? null : league, row.teamMark ?? null, { formula })];
}

function StructuredDetail({ row, league, sport }: { row: Extract<RowDto, { legacy: false }>; league: string; sport: string }) {
  useCrestVersion();
  const tone = TONE[actionClass(row.action)] ?? 'pass';
  return (
    <>
      <p><Badge tone={tone}>{displayActionLabel(row, { detail: true })}</Badge></p>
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
          <dt>Opponent</dt>
          <dd className={styles.person}>
            {row.opponent ? <CrestMark crests={[resolveCrest(row.opponent, sport === 'Formula 1' ? null : league, row.opponentMark ?? null, { formula: sport === 'Formula 1' })]} small /> : null}
            <span className={styles.wrap}>{row.opponent || 'Not recorded'}</span>
          </dd>
        </div>
        <div>
          <dt>Kickoff</dt>
          <dd>{kickoffText(row)}</dd>
        </div>
        <div>
          <dt>Eligibility</dt>
          <dd>{row.eligibility || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Market</dt>
          <dd>{marketLine(row)}</dd>
        </div>
        <div>
          <dt>Slip</dt>
          <dd className={styles.slipLine}>
            <span className={styles.wrap}>{row.slip || 'Not recorded'}</span>
            <CopyButton text={row.slip} label="Copy slip" />
          </dd>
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
