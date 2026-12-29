import type { CSSProperties, ReactNode } from 'react';
import type { RowDto } from '../../../../shared/contracts.js';
import type { SavedWeatherGame } from '../../../../shared/saved-slate.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { CopyButton } from '../../components/CopyButton';
import {
  actionClass,
  badgeActionLabel,
  badgeCheckScore,
  displayTimeZone,
  isSpreadFlip,
  kickoffText,
  marketLine,
  printedAction,
  rowTitle,
  SPREAD_FLIP_TEXT,
  savedClock,
} from '../format';
import { CrestMark } from './Crest';
import { resolveCrest, useCrestVersion } from './crests';
import { clamp01, Meter, percentText, twoDecimalText } from './meters';
import styles from './slate.module.css';
import { WeatherAtGame } from './WeatherFacts';

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', call: 'call' };

type StructuredRow = Extract<RowDto, { legacy: false }>;

/** Optional on the row: saves from before the lift omit provider confidence. */
type ProviderConfidenceRow = StructuredRow & { providerConfidence?: number | null };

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

/** The badge, the price, the book, and the copy action sit in the dialog head, under the title. */
export function DecisionHeadMeta({ row }: { row: StructuredRow }) {
  const tone = TONE[actionClass(row.action)] ?? 'pass';
  const checkBadge = badgeCheckScore(row);
  const checkSuffix = checkBadge ? ` — check score ${checkBadge.value} of ${checkBadge.bar} needed` : null;
  return (
    <div className={styles.headMeta}>
      <Badge tone={tone}>{badgeActionLabel(row, { detail: true })}</Badge>
      {checkSuffix ? <span className="sr">{checkSuffix}</span> : null}
      {row.priceText ? <span>{row.priceText}</span> : null}
      {row.book ? <span>{row.book}</span> : null}
      <CopyButton text={row.slip} label="Copy slip" />
    </div>
  );
}

export function DecisionDetail({
  row,
  league,
  sport,
  weatherGame,
  weatherOff = true,
}: {
  row: RowDto;
  league: string;
  sport: string;
  weatherGame?: SavedWeatherGame;
  /** True when the run did not factor weather. Older saves are off. */
  weatherOff?: boolean;
}) {
  return (
    <div className={styles.detail}>
      {row.legacy ? <LegacyDetail row={row} /> : <StructuredDetail row={row} league={league} sport={sport} />}
      <WeatherAtGame game={weatherGame} off={weatherOff} />
    </div>
  );
}

function LegacyDetail({ row }: { row: Extract<RowDto, { legacy: true }> }) {
  const cells = row.columns.map((column, index) => ({ column, value: row.cells[index] ?? '' }));
  return (
    <>
      <p>
        <Badge>Older save</Badge> This run was saved in the older format, so this row shows its original text. Prices
        and scores weren't recorded for it.
      </p>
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
    const parts = row.matchup
      .split(/\s@\s/)
      .map((part) => part.trim())
      .filter(Boolean);
    const names = parts.length === 2 ? parts : [row.team, row.opponent].filter(Boolean);
    return names.map((name) =>
      resolveCrest(
        name,
        formula ? null : league,
        name === row.team ? (row.teamMark ?? null) : (row.opponentMark ?? null),
        { formula },
      ),
    );
  }
  return [resolveCrest(row.team, formula ? null : league, row.teamMark ?? null, { formula })];
}

function StructuredDetail({ row, league, sport }: { row: StructuredRow; league: string; sport: string }) {
  useCrestVersion();
  const checkValue = row.chosenProbability ?? row.confidence;
  const checkBar = row.gates?.verifyMin ?? null;
  const verdictText =
    row.verdict === 'supported'
      ? 'Supported — the evidence backs this pick'
      : row.verdict === 'contradicted'
        ? 'Contradicted — the evidence does not back this pick'
        : row.verdict === 'unsupported'
          ? 'Unsupported — the evidence does not back this pick'
          : 'Not recorded';
  const flip = isSpreadFlip(row);
  return (
    <div className={styles.detailFade}>
      <GateVisualizer row={row} />
      <dl className={styles.facts}>
        <div>
          <dt>Slip</dt>
          <dd>
            <span className={styles.wrap}>{row.slip || 'Not recorded'}</span>
          </dd>
        </div>
        <div>
          <dt>Comment</dt>
          <dd>{row.comment || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Why</dt>
          <dd>
            {row.eligibility || 'Not recorded'}
            {flip ? (
              <>
                {' '}
                <span>{SPREAD_FLIP_TEXT}</span>
              </>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Model's check</dt>
          <dd>{verdictText}</dd>
        </div>
        <div>
          <dt>Check score</dt>
          <dd>
            {checkValue == null
              ? 'Not recorded'
              : `${checkValue.toFixed(2)}${checkBar != null ? ` (bar: ${checkBar.toFixed(2)})` : ''}. This scores the model's verdict, not the chance of winning.`}
          </dd>
        </div>
        <div>
          <dt>Price chance</dt>
          <dd>
            {row.implied == null
              ? 'Not recorded'
              : `${(row.implied * 100).toFixed(1)}% — from the posted price, including the book's margin.`}
          </dd>
        </div>
        <FairFacts row={row} checkValue={checkValue} />
        <div>
          <dt>Opponent</dt>
          <dd className={styles.person}>
            {row.opponent ? (
              <CrestMark
                crests={[
                  resolveCrest(row.opponent, sport === 'Formula 1' ? null : league, row.opponentMark ?? null, {
                    formula: sport === 'Formula 1',
                  }),
                ]}
                small
              />
            ) : null}
            <span className={styles.wrap}>{row.opponent || 'Not recorded'}</span>
          </dd>
        </div>
        <div>
          <dt>Kickoff</dt>
          <dd>{kickoffText(row)}</dd>
        </div>
        <div>
          <dt>Market</dt>
          <dd>{marketLine(row)}</dd>
        </div>
      </dl>
      <Provenance row={row} />
      {row.warning ? (
        <p className={styles.warning} role="status">
          {row.warning}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Gate readings for one structured row, reusing the list meters. A bar is
 * omitted when its value is missing; a missing gate drops the tick and the
 * gate text instead of printing a number from anywhere else. The favorite
 * tick belongs to moneylines only, as on the list.
 */
function FairFacts({ row, checkValue }: { row: StructuredRow; checkValue: number | null }) {
  if (row.fairProb != null && row.holdPct != null) {
    const hold = `${(row.holdPct * 100).toFixed(1)}%`;
    return (
      <>
        <div>
          <dt>Fair chance</dt>
          <dd>{`${(row.fairProb * 100).toFixed(1)}% (no-vig), book hold ${hold}.`}</dd>
        </div>
        {checkValue != null ? (
          <div>
            <dt>Model check vs fair</dt>
            <dd>{`Model check ${checkValue.toFixed(2)} vs fair ${Math.round(row.fairProb * 100)}%.`}</dd>
          </div>
        ) : null}
      </>
    );
  }
  if (row.fairMethod === 'raw-onesided') {
    return (
      <div>
        <dt>Fair chance</dt>
        <dd>Fair chance unavailable.</dd>
      </div>
    );
  }
  return null;
}

function GateVisualizer({ row }: { row: StructuredRow }) {
  const gates = row.gates;
  const meters: ReactNode[] = [];
  if (row.implied != null) {
    meters.push(
      <Meter
        key="implied"
        label="Price chance"
        value={row.implied}
        gate={row.market === 'moneyline' ? (gates?.favoriteMin ?? null) : null}
        format={percentText}
      />,
    );
  }
  if (row.fairProb != null) {
    meters.push(<Meter key="fair" label="Fair chance" value={row.fairProb} format={percentText} />);
  }
  if (row.relevance != null) {
    meters.push(
      <Meter
        key="relevance"
        label="Rank score"
        value={row.relevance}
        gate={gates?.rerankMin ?? null}
        format={twoDecimalText}
        suffix={row.dropReason === 'gate' ? 'dropped' : row.dropReason === 'cap' ? 'at cap' : undefined}
      />,
    );
  }
  const verify = row.chosenProbability ?? row.confidence;
  if (verify != null) {
    meters.push(
      <Meter key="verify" label="Check" value={verify} gate={gates?.verifyMin ?? null} format={twoDecimalText} />,
    );
  }
  if (!meters.length) return null;
  return (
    <section aria-label="Gates" className={styles.detailSection}>
      <h3 className={styles.sectionTitle}>Gates</h3>
      <div className={styles.meters}>{meters}</div>
    </section>
  );
}

const PROBABILITY_ROWS = [
  { key: 'supported', label: 'Supported', toneClass: 'probSupported' },
  { key: 'contradicted', label: 'Contradicted', toneClass: 'probContradicted' },
  { key: 'unsupported', label: 'Unsupported', toneClass: 'probUnsupported' },
] as const;

function Provenance({ row }: { row: StructuredRow }) {
  const zone = displayTimeZone();
  const providerParts = [row.provider, row.providerModel, row.promptVersion].filter((part): part is string =>
    Boolean(part),
  );
  const providerConfidence = (row as ProviderConfidenceRow).providerConfidence ?? null;
  const probabilitySegments = PROBABILITY_ROWS.flatMap((entry) => {
    const value = row.probabilities?.[entry.key];
    return value == null ? [] : [{ ...entry, value }];
  });
  const quoteParts = [row.quoteState, row.quoteAt ? savedClock(row.quoteAt, zone) : null].filter(
    (part): part is string => Boolean(part),
  );
  const alternatives = row.quotedAlternatives ?? [];
  const hasProvenance =
    probabilitySegments.length > 0 ||
    providerParts.length > 0 ||
    providerConfidence != null ||
    Boolean(row.evidenceObservedAt) ||
    Boolean(row.evidenceCutoff) ||
    Boolean(row.evidenceHash) ||
    Boolean(row.quoteAt) ||
    alternatives.length > 0;
  if (!hasProvenance) return null;
  return (
    <section aria-label="Provenance" className={styles.detailSection}>
      <h3 className={styles.sectionTitle}>Provenance</h3>
      {probabilitySegments.length ? (
        <div className={styles.prob}>
          <div className={styles.probBar} aria-hidden="true">
            {probabilitySegments.map((segment) => {
              const width: CSSProperties = { width: `${clamp01(segment.value) * 100}%` };
              return <span key={segment.key} className={styles[segment.toneClass]} style={width} />;
            })}
          </div>
          <div className={styles.probLabels}>
            {probabilitySegments.map((segment) => (
              <span key={segment.key} className={styles.probLabel}>
                <span className={`${styles.probDot} ${styles[segment.toneClass]}`} aria-hidden="true" />
                {`${segment.label} ${Math.round(clamp01(segment.value) * 100)}%`}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {providerParts.length ? (
        <p className={styles.provLine}>
          <span className={styles.provLabel}>Provider</span> {providerParts.join(' · ')}
        </p>
      ) : null}
      {row.evidenceObservedAt ? (
        <p className={styles.provLine}>{`Brief as of ${savedClock(row.evidenceObservedAt, zone)}`}</p>
      ) : null}
      {row.evidenceCutoff ? (
        <p className={styles.provLine}>{`Evidence cutoff ${savedClock(row.evidenceCutoff, zone)}`}</p>
      ) : null}
      {row.quoteAt ? <p className={styles.provLine}>{`Quote ${quoteParts.join(' · ')}`}</p> : null}
      {providerConfidence != null || row.evidenceHash ? (
        <details className={styles.technicalDetails}>
          <summary>Technical details</summary>
          {providerConfidence != null ? (
            <p className={styles.provLine}>
              <span
                className={styles.provChip}
              >{`Provider confidence ${providerConfidence.toFixed(2)} — not the verify gate`}</span>
            </p>
          ) : null}
          {row.evidenceHash ? (
            <p className={`${styles.provLine} ${styles.hashLine}`}>
              <span className={styles.provLabel}>For debugging: evidence fingerprint</span>
              <span className={styles.hashText}>{row.evidenceHash.slice(0, 12)}</span>
              <CopyButton text={row.evidenceHash} label="Copy evidence hash" />
            </p>
          ) : null}
        </details>
      ) : null}
      <AlternativesTable alternatives={alternatives} />
    </section>
  );
}

function americanText(value: number) {
  return value > 0 ? `+${value}` : `${value}`;
}

/** Quoted alternatives in the order the save recorded them, which is book order. Best is per side. */
function AlternativesTable({ alternatives }: { alternatives: NonNullable<StructuredRow['quotedAlternatives']> }) {
  if (!alternatives.length) return null;
  const bestBySide = new Map<string, number>();
  alternatives.forEach((alt, index) => {
    // Keyed by market and side: new saves filter to one market, but a legacy
    // save can carry several, and "best" must not cross markets.
    const key = `${alt.market}|${alt.side}`;
    const best = bestBySide.get(key);
    const bestAlt = best == null ? undefined : alternatives[best];
    if (best == null || !bestAlt || alt.americanPrice > bestAlt.americanPrice) bestBySide.set(key, index);
  });
  const bestIndexes = new Set(bestBySide.values());
  return (
    <table className={styles.altTable}>
      <caption>Other books quoting this pick</caption>
      <thead>
        <tr>
          <th scope="col">Book</th>
          <th scope="col">Price</th>
          <th scope="col">Line</th>
          <th scope="col">Side</th>
        </tr>
      </thead>
      <tbody>
        {alternatives.map((alt, index) => {
          const best = bestIndexes.has(index);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: alternatives are positional save records; identical book/side rows can repeat
            <tr key={`${alt.book}-${alt.side}-${index}`} className={best ? styles.altBest : undefined}>
              <td>
                {best ? (
                  <>
                    <strong>{alt.book}</strong> <span className={styles.bestMark}>best</span>
                  </>
                ) : (
                  alt.book
                )}
              </td>
              <td>{best ? <strong>{americanText(alt.americanPrice)}</strong> : americanText(alt.americanPrice)}</td>
              <td>{alt.point ?? '—'}</td>
              <td>{alt.side}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
