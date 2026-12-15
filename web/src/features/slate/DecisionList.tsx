import { Fragment, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { RowDto } from '../../../../shared/contracts.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { MOTION, staggerIn } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import { actionClass, displayActionLabel, isPlaceholderProp, kickoffText, marketLine, propMarketName, rowTitle } from '../format';
import { CrestMark } from './Crest';
import { resolveCrest, useCrestVersion, type TeamMark } from './crests';
import type { SlateGroup } from './grouping';
import styles from './slate.module.css';

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', call: 'call' };

type StructuredRow = Extract<RowDto, { legacy: false }>;

export function DecisionList({
  id,
  label,
  rows,
  groups,
  propsMode = false,
  selectedId,
  staggerKey,
  league,
  sport,
  query,
  onOpen,
}: {
  id?: string;
  label: string;
  rows: readonly RowDto[];
  /** When present, rows render inside matchup groups. */
  groups?: readonly SlateGroup[];
  /** Props groups: player-led selections, team subheads, and labeled heads. */
  propsMode?: boolean;
  selectedId: string | null;
  staggerKey: string;
  league: string;
  sport: string;
  query: string;
  onOpen: (row: RowDto, trigger: HTMLButtonElement) => void;
}) {
  useCrestVersion();
  const ref = useRef<HTMLElement>(null);
  const { resolved, paused } = useMotion();
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll('[data-decision-row]')).slice(0, MOTION.staggerCap);
    staggerIn(nodes, resolved, paused);
    // Search and action filters must not replay this entrance.
  }, [staggerKey, resolved, paused]);

  const grouped = groups !== undefined;
  const shown = grouped ? groups.reduce((count, group) => count + group.rows.length, 0) : rows.length;
  const gatesHead = grouped && groups.some((group) => group.header);

  return (
    <section ref={ref} id={id} className={grouped ? `${styles.list} ${styles.listGrouped}` : styles.list} aria-label={label}>
      {shown ? (
        <div className={styles.head} data-pane="" data-sticky="" aria-hidden="true">
          <span>Selection</span>
          <span>{gatesHead ? 'Gates' : 'Kickoff'}</span>
          <span className={styles.marketHead}>Market</span>
          <span>Price</span>
          <span>Action</span>
        </div>
      ) : null}
      {grouped
        ? groups.map((group) => {
            const inProps = propsMode && group.header;
            const body: ReactNode[] = [];
            for (const row of group.rows) {
              const subhead = inProps ? group.subheadBefore?.[row.id] : undefined;
              if (subhead) {
                body.push(
                  <div key={`${group.key}-subhead-${row.id}`} className={styles.teamSubhead}>{subhead}</div>,
                );
              }
              body.push(
                <DecisionRow
                  key={row.id}
                  row={row}
                  grouped={group.header}
                  propsMode={inProps}
                  selectedId={selectedId}
                  league={league}
                  sport={sport}
                  query={query}
                  onOpen={onOpen}
                />,
              );
            }
            if (!group.header) return <Fragment key={group.key}>{body}</Fragment>;
            return (
              <div className={styles.group} key={group.key}>
                {group.headerRow && !group.headerRow.legacy ? (
                  inProps ? (
                    <GroupHead
                      row={group.headerRow}
                      league={league}
                      sport={sport}
                      title={group.headerLabel}
                      crests={propsGroupCrests(group, league, sport)}
                    />
                  ) : (
                    <GroupHead row={group.headerRow} league={league} sport={sport} />
                  )
                ) : null}
                {body}
              </div>
            );
          })
        : rows.map((row) => (
            <DecisionRow
              key={row.id}
              row={row}
              grouped={false}
              selectedId={selectedId}
              league={league}
              sport={sport}
              query={query}
              onOpen={onOpen}
            />
          ))}
    </section>
  );
}

function DecisionRow({
  row,
  grouped,
  propsMode = false,
  selectedId,
  league,
  sport,
  query,
  onOpen,
}: {
  row: RowDto;
  grouped: boolean;
  propsMode?: boolean;
  selectedId: string | null;
  league: string;
  sport: string;
  query: string;
  onOpen: (row: RowDto, trigger: HTMLButtonElement) => void;
}) {
  const tone = TONE[actionClass(row.legacy ? row.decisionText : row.action)] ?? 'pass';
  const groupedStructured = grouped && !row.legacy;
  return (
    <button
      type="button"
      className={styles.row}
      data-glass=""
      data-decision-row=""
      aria-haspopup="dialog"
      aria-expanded={selectedId === row.id}
      aria-labelledby={groupedStructured ? `${row.id}-sel ${row.id}-mkt ${row.id}-act` : `${row.id}-sel ${row.id}-act`}
      onClick={(event) => onOpen(row, event.currentTarget)}
    >
      <span className={styles.selection} id={`${row.id}-sel`}>
        {groupedStructured && propsMode ? (
          <span className={styles.selectionText}>
            {/* The separator sits inside the strong so the accessible name
                keeps the "Player · Team" spacing across the muted span. */}
            <strong><Hit text={row.team ? `${row.player ?? marketLine(row)} ·` : row.player ?? marketLine(row)} query={query} /></strong>
            {row.team ? (
              <span className={styles.selectionTeam}><Hit text={` ${row.team}`} query={query} /></span>
            ) : null}
          </span>
        ) : groupedStructured ? (
          row.market === 'moneyline' ? (
            <strong className={styles.selectionText}><Hit text={row.team} query={query} /></strong>
          ) : (
            <span className={styles.selectionText}><Hit text={marketLine(row)} query={query} /></span>
          )
        ) : (
          <>
            <CrestMark crests={rowCrests(row, league, sport)} />
            <SelectionText text={rowTitle(row)} stored={row.legacy} query={query} />
          </>
        )}
      </span>
      {groupedStructured ? (
        <span className={styles.gates}><ThresholdMeters row={row} propsMode={propsMode} /></span>
      ) : (
        <span className={styles.kick}>{kickoffText(row)}</span>
      )}
      <span className={styles.market} id={groupedStructured ? `${row.id}-mkt` : undefined}><MarketCell row={row} /></span>
      <span className={styles.price}>{row.legacy ? (row.lineText || 'Not recorded') : priceBook(row)}</span>
      <span className={styles.action} id={`${row.id}-act`}>
        <Badge tone={tone}>{displayActionLabel(row)}</Badge>
        {groupedStructured ? <span className={styles.chev} aria-hidden="true">›</span> : null}
      </span>
    </button>
  );
}

/**
 * Matchup header over a group: crest pair, matchup or race name, kickoff. A
 * plain div, never a row. Props groups pass their distinct-team label and
 * crests instead of the lead row's matchup pair.
 */
function GroupHead({
  row,
  league,
  sport,
  title,
  crests,
}: {
  row: StructuredRow;
  league: string;
  sport: string;
  title?: string;
  crests?: readonly ReturnType<typeof resolveCrest>[];
}) {
  const formula = sport === 'Formula 1';
  return (
    <div className={styles.groupHead}>
      {formula ? null : <CrestMark crests={crests ?? matchupCrests(row, league)} />}
      <span className={styles.groupMatch}>{formula ? row.opponent : title ?? row.matchup}</span>
      <span className={styles.groupKick}>{kickoffText(row)}</span>
    </div>
  );
}

/** One crest per distinct team in a props group, marked from that team's first row. */
function propsGroupCrests(group: SlateGroup, league: string, sport: string) {
  const formula = sport === 'Formula 1';
  const firstByTeam = new Map<string, StructuredRow>();
  for (const row of group.rows) {
    if (row.legacy || firstByTeam.has(row.team)) continue;
    firstByTeam.set(row.team, row);
  }
  return [...firstByTeam.values()].map((row) =>
    resolveCrest(row.team, formula ? null : league, row.teamMark ?? null, { formula }),
  );
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

const percentText = (value: number) => `${Math.round(clamp01(value) * 100)}%`;
const twoDecimalText = (value: number) => clamp01(value).toFixed(2);

/**
 * Threshold meters for one grouped games row. The bar and tick are decorative;
 * the numbers beside them carry the reading. Fills stay neutral so a meter
 * never reads as a verdict.
 */
function ThresholdMeters({ row, propsMode = false }: { row: StructuredRow; propsMode?: boolean }) {
  // Placeholder props posted no line, so their gates cell stays blank.
  // Prop rows carry no rerank reading, so relevance never meters on props.
  if (propsMode && isPlaceholderProp(row)) return null;
  const gates = row.gates;
  const meters: ReactNode[] = [];
  if (row.implied != null) {
    meters.push(
      <Meter
        key="implied"
        label="Implied"
        value={row.implied}
        gate={row.market === 'moneyline' ? gates?.favoriteMin ?? null : null}
        format={percentText}
      />,
    );
  }
  if (!propsMode && row.relevance != null) {
    meters.push(
      <Meter
        key="relevance"
        label="Relevance"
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
      <Meter
        key="verify"
        label="Verify"
        value={verify}
        gate={gates?.verifyMin ?? null}
        format={twoDecimalText}
      />,
    );
  }
  if (!meters.length) return null;
  return <span className={styles.meters}>{meters}</span>;
}

function Meter({
  label,
  value,
  gate,
  format,
  suffix,
}: {
  label: string;
  value: number;
  gate?: number | null;
  format: (value: number) => string;
  suffix?: string;
}) {
  const fill: CSSProperties = { width: `${clamp01(value) * 100}%` };
  const tick: CSSProperties = { left: `${clamp01(gate ?? 0) * 100}%` };
  return (
    <span className={styles.meter}>
      <span className={styles.meterLabel}>{label}</span>
      <span className={styles.meterBar} aria-hidden="true">
        <span className={styles.meterFill} style={fill} />
        {gate != null ? <span className={styles.meterTick} style={tick} /> : null}
      </span>
      <span className={styles.meterValue}>
        {format(value)}
        {gate != null ? <span className={styles.meterGate}> / {format(gate)}</span> : null}
        {suffix ? ` ${suffix}` : ''}
      </span>
    </span>
  );
}

/** The one place the search matched, wrapped in a quiet lean mark. The comment is not on the row, so it never highlights. */
function Hit({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const at = text.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className={styles.hit}>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

function SelectionText({ text, stored, query }: { text: string; stored: boolean; query: string }) {
  const at = text.split(/\s@\s/);
  return (
    <span className={styles.selectionText}>
      {stored ? <Badge>Stored</Badge> : null}
      {at.length === 2 ? (
        <span className={styles.match}>
          <span><Hit text={at[0]} query={query} /></span>
          <span className={styles.at}>@</span>
          <span><Hit text={at[1]} query={query} /></span>
        </span>
      ) : <span className={styles.wrap}><Hit text={text} query={query} /></span>}
    </span>
  );
}

function MarketCell({ row }: { row: RowDto }) {
  const text = marketLine(row);
  const name = row.legacy ? null : propMarketName(row);
  if (!name) return text;
  return <>{text} <strong className={styles.propName}>{name}</strong></>;
}

function rowCrests(row: RowDto, league: string, sport: string) {
  const formula = sport === 'Formula 1';
  if (row.legacy) return [resolveCrest(row.team, formula ? null : league, null, { formula })];
  if (row.market === 'total') return matchupCrests(row, league, sport);
  return [resolveCrest(row.team, formula ? null : league, row.teamMark ?? null, { formula })];
}

/** The crest pair for both names in a matchup, whichever market opened the row. */
function matchupCrests(row: StructuredRow, league: string, sport?: string) {
  const formula = sport === 'Formula 1';
  return matchupNames(row).map((name) => resolveCrest(name, formula ? null : league, markFor(row, name), { formula }));
}

function matchupNames(row: Extract<RowDto, { legacy: false }>) {
  const parts = row.matchup.split(/\s@\s/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 2) return parts;
  return [row.team, row.opponent].filter(Boolean);
}

function markFor(row: Extract<RowDto, { legacy: false }>, name: string): TeamMark | null {
  if (name === row.team) return row.teamMark ?? null;
  if (name === row.opponent) return row.opponentMark ?? null;
  return null;
}

function priceBook(row: Extract<RowDto, { legacy: false }>) {
  return [row.priceText, row.book].filter(Boolean).join(' · ') || 'Not recorded';
}
