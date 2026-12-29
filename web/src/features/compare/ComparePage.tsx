import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CompareDto } from '../../../../shared/contracts.js';
import { compare, runs } from '../../app/api';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { FieldOverlay, FieldSwap, fieldResultsClass } from '../../components/FieldMark';
import { StateView } from '../../components/StateView';
import { fadeRise } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import shell from '../../styles/ui.module.css';
import { trackUsage } from '../../telemetry/usage';
import { dayLabel, displayTimeZone, savedClock, shortPercent } from '../format';
import { CrestMark } from '../slate/Crest';
import { crestsInLabel, loadAllLeagues, useCrestVersion } from '../slate/crests';
import styles from './compare.module.css';

const PAGE = 80;

type CompareRow = CompareDto['rows'][number];
type CompareSideData = NonNullable<CompareRow['left']>;
type ChipId = 'all' | 'agree' | Exclude<CompareRow['state'], 'comparable'>;

function rowAgreed(row: CompareRow): boolean {
  // The server always sends `agreed` (derived from the agreementOf join);
  // an older cached response without it reads as not agreed, never guessed.
  return row.agreed === true;
}

function rowPriority(row: CompareRow): number {
  if (row.state === 'different-evidence') return 0;
  if (row.state === 'different-line') return 1;
  if (row.state === 'comparable') return rowAgreed(row) ? 6 : 2;
  if (row.state === 'one-missing') return 3;
  if (row.state === 'ambiguous') return 4;
  return 5;
}

export type SideDiff = {
  action: boolean;
  priceText: boolean;
  confidence: boolean;
  /** The whole line differs (no usable numeric split on both sides). */
  lineText: boolean;
  linePrefix: boolean;
  lineNumber: boolean;
};

function splitTrailingNumber(text: string | null | undefined): { prefix: string; numeric: string } | null {
  if (!text) return null;
  const match = text.match(/^(.*)\s+(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const [, prefix = '', numeric = ''] = match;
  return { prefix, numeric };
}

function confidenceText(confidence: number | null | undefined): string | null {
  return confidence == null ? null : confidence.toFixed(2);
}

function showConfidence(side: CompareSideData | null | undefined): boolean {
  return side != null && (side.confidence != null || side.action != null);
}

/**
 * Per-field changed flags for one row's two sides. Action, price, and
 * confidence compare as whole tokens; lineText splits a trailing number so
 * only the part that moved (prefix or number) is flagged. A missing side
 * skips the diff entirely.
 */
export function diffSideTokens(
  left: CompareSideData | null | undefined,
  right: CompareSideData | null | undefined,
): SideDiff {
  const none: SideDiff = {
    action: false,
    priceText: false,
    confidence: false,
    lineText: false,
    linePrefix: false,
    lineNumber: false,
  };
  if (!left || !right) return none;
  let lineText = false;
  let linePrefix = false;
  let lineNumber = false;
  if (left.lineText !== right.lineText) {
    const leftSplit = splitTrailingNumber(left.lineText);
    const rightSplit = splitTrailingNumber(right.lineText);
    if (leftSplit && rightSplit) {
      linePrefix = leftSplit.prefix !== rightSplit.prefix;
      lineNumber = Number(leftSplit.numeric) !== Number(rightSplit.numeric);
    } else {
      lineText = true;
    }
  }
  return {
    action: left.action !== right.action,
    priceText: left.priceText !== right.priceText,
    confidence: confidenceText(left.confidence) !== confidenceText(right.confidence),
    lineText,
    linePrefix,
    lineNumber,
  };
}

export function ComparePage() {
  useCrestVersion();
  useEffect(() => {
    trackUsage('compare_opened', {});
    void loadAllLeagues();
  }, []);
  // Every saved run is offered, not just the first page: pages load until the catalog runs out.
  const list = useInfiniteQuery({
    queryKey: ['compare-runs'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => runs(pageParam ?? undefined),
    getNextPageParam: (page) => page.nextCursor,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
  }, [list.hasNextPage, list.isFetchingNextPage, list.fetchNextPage]);
  const allRuns = useMemo(() => list.data?.pages.flatMap((page) => page.runs) ?? [], [list.data]);
  const [params, setParams] = useSearchParams();
  // FLOW-01: Left and Right live in the URL (replace) so refresh/share/rail
  // round-trips restore both sides.
  const left = params.get('left') ?? '';
  const right = params.get('right') ?? '';
  const setSide = useCallback(
    (key: 'left' | 'right', value: string) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const [runFilter, setRunFilter] = useState('');
  const [stateFilter, setStateFilter] = useState<ChipId>('all');
  const [shown, setShown] = useState(PAGE);
  const regionRef = useRef<HTMLDivElement>(null);
  const { resolved, paused } = useMotion();
  const query = useQuery({
    queryKey: ['compare', left, right],
    queryFn: () => compare(left, right),
    enabled: Boolean(left && right && left !== right),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: left/right/stateFilter are the paging-reset triggers
  useEffect(() => {
    setShown(PAGE);
  }, [left, right, stateFilter]);

  // COMP-03: a preselected run that is not in the loaded catalog (corrupt or
  // deleted) is cleared with an explanation instead of a silent dead query.
  const [staleNote, setStaleNote] = useState(false);
  useEffect(() => {
    if (!list.data) return;
    const known = new Set(allRuns.map((run) => run.id));
    const staleLeft = left !== '' && !known.has(left);
    const staleRight = right !== '' && !known.has(right);
    if (!staleLeft && !staleRight) return;
    if (staleLeft) setSide('left', '');
    if (staleRight) setSide('right', '');
    setStaleNote(true);
  }, [list.data, allRuns, left, right, setSide]);

  useEffect(() => {
    if (regionRef.current && query.data) fadeRise(regionRef.current, resolved, 0, paused);
  }, [query.data, resolved, paused]);

  const validRuns = useMemo(() => allRuns.filter((run) => !run.invalid), [allRuns]);
  const filteredRuns = useMemo(() => {
    const needle = runFilter.trim().toLowerCase();
    if (!needle) return validRuns;
    return validRuns.filter((run) => {
      const text = `${runOption(run.modelLabel, run.savedAt, run.oddsDay, run.id)} ${run.id}`.toLowerCase();
      return text.includes(needle);
    });
  }, [validRuns, runFilter]);
  const runGroups = useMemo(() => {
    const map = new Map<string, typeof filteredRuns>();
    for (const run of filteredRuns) {
      const label = run.modelLabel ?? 'Saved';
      const group = map.get(label) ?? [];
      group.push(run);
      map.set(label, group);
    }
    const preferred = ['Jev', 'Tail-Jev', 'Saved'];
    const labels = [...map.keys()];
    const ordered = [
      ...preferred.filter((label) => labels.includes(label)),
      ...labels.filter((label) => !preferred.includes(label)).sort((a, b) => a.localeCompare(b)),
    ];
    return ordered.flatMap((label) => {
      const runs = map.get(label);
      return runs ? [{ label, runs }] : [];
    });
  }, [filteredRuns]);

  const runOptions = (opposite: string) =>
    runGroups.map((group) => (
      <optgroup key={group.label} label={group.label}>
        {group.runs.map((run) => (
          <option key={run.id} value={run.id} disabled={run.id === opposite}>
            {runOption(run.modelLabel, run.savedAt, run.oddsDay, run.id)}
          </option>
        ))}
      </optgroup>
    ));

  const rows = useMemo(() => query.data?.rows ?? [], [query.data]);
  const totalRows = rows.length;
  const agreedCount = rows.filter((row) => rowAgreed(row)).length;
  const comparableDisagreedCount = rows.filter((row) => row.state === 'comparable' && !rowAgreed(row)).length;
  const stateCounts: Record<Exclude<CompareRow['state'], 'comparable'>, number> = {
    'different-line': 0,
    'different-evidence': 0,
    'one-missing': 0,
    ambiguous: 0,
    incomparable: 0,
  };
  for (const row of rows) {
    if (row.state !== 'comparable') stateCounts[row.state] += 1;
  }

  const chips: { id: ChipId; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: totalRows },
    { id: 'agree', label: 'Agree', count: agreedCount },
    { id: 'different-line', label: 'Different line', count: stateCounts['different-line'] },
    {
      id: 'different-evidence',
      label: 'Different evidence',
      count: stateCounts['different-evidence'],
    },
    { id: 'one-missing', label: 'One missing', count: stateCounts['one-missing'] },
    { id: 'ambiguous', label: 'Ambiguous', count: stateCounts.ambiguous },
    { id: 'incomparable', label: 'Incomparable', count: stateCounts.incomparable },
  ];

  const partition = [
    { id: 'agreed', label: 'Agreed', count: agreedCount, className: styles.segAgreed },
    {
      id: 'comparable-disagreed',
      label: 'Comparable, disagreed',
      count: comparableDisagreedCount,
      className: styles.segDisagreed,
    },
    {
      id: 'different-line',
      label: 'Different line',
      count: stateCounts['different-line'],
      className: styles.segDifferentLine,
    },
    {
      id: 'different-evidence',
      label: 'Different evidence',
      count: stateCounts['different-evidence'],
      className: styles.segDifferentEvidence,
    },
    {
      id: 'one-missing',
      label: 'One missing',
      count: stateCounts['one-missing'],
      className: styles.segOneMissing,
    },
    {
      id: 'ambiguous',
      label: 'Ambiguous',
      count: stateCounts.ambiguous,
      className: styles.segAmbiguous,
    },
    {
      id: 'incomparable',
      label: 'Incomparable',
      count: stateCounts.incomparable,
      className: styles.segIncomparable,
    },
  ];

  const filteredRows = useMemo(() => {
    if (stateFilter === 'all') return rows;
    if (stateFilter === 'agree') return rows.filter((row) => rowAgreed(row));
    return rows.filter((row) => row.state === stateFilter);
  }, [rows, stateFilter]);

  // Rows group under a heading per sport and league. Groups keep their row
  // order, and Show more appends whole groups rather than splitting a league.
  // Under All, rows sort within each group by disagreement priority (stable).
  const groups = useMemo(() => {
    const map = new Map<string, CompareRow[]>();
    const order: string[] = [];
    for (const row of filteredRows) {
      const sport = row.left?.sport ?? row.right?.sport ?? 'Not recorded';
      const league = row.left?.league ?? row.right?.league ?? 'Not recorded';
      const key = `${sport}\u0000${league}`;
      let group = map.get(key);
      if (!group) {
        group = [];
        map.set(key, group);
        order.push(key);
      }
      group.push(row);
    }
    return order.map((key) => {
      const [sport = 'Not recorded', league = 'Not recorded'] = key.split('\u0000');
      const groupRows = map.get(key) ?? [];
      const orderedRows =
        stateFilter === 'all'
          ? groupRows
              .map((row, index) => ({ row, index }))
              .sort((a, b) => rowPriority(a.row) - rowPriority(b.row) || a.index - b.index)
              .map((entry) => entry.row)
          : groupRows;
      return { sport, league, rows: orderedRows };
    });
  }, [filteredRows, stateFilter]);
  const visible = useMemo(() => {
    const out: typeof groups = [];
    let count = 0;
    for (const group of groups) {
      out.push(group);
      count += group.rows.length;
      if (count >= shown) break;
    }
    return out;
  }, [groups, shown]);
  const visibleRows = visible.reduce((sum, group) => sum + group.rows.length, 0);
  const filteredTotal = filteredRows.length;

  const sportRollup = useMemo(() => {
    const map = new Map<string, { sport: string; comparable: number; agreed: number }>();
    for (const row of rows) {
      const sport = row.left?.sport ?? row.right?.sport ?? 'Not recorded';
      const entry = map.get(sport) ?? { sport, comparable: 0, agreed: 0 };
      if (row.state === 'comparable') entry.comparable += 1;
      if (rowAgreed(row)) entry.agreed += 1;
      map.set(sport, entry);
    }
    return [...map.values()];
  }, [rows]);

  const showConfidenceCaption = rows.some((row) => showConfidence(row.left) || showConfidence(row.right));

  return (
    <section className={shell.scrollPage}>
      <h1 className={shell.pageTitle}>Compare</h1>
      <p className={shell.help}>
        Comparing saved runs is free. Agreement is shown only when the selection, line, and stored evidence identity
        match.
      </p>
      {list.isError ? (
        <StateView kind="error" heading="p" title="Saved runs could not be read." onRetry={() => void list.refetch()} />
      ) : null}
      {list.isFetchNextPageError ? (
        <StateView
          kind="error"
          heading="p"
          title="Older runs could not be read."
          onRetry={() => void list.fetchNextPage()}
        />
      ) : null}
      {staleNote ? (
        <p className={shell.help}>
          That run isn&apos;t in the list — it may be corrupt or deleted. Choose a left and right run.
        </p>
      ) : null}
      {left && right && left === right ? (
        <p className={shell.help}>Pick two different runs — Left and Right are the same.</p>
      ) : allRuns.length && (!left || !right) ? (
        <p className={shell.help}>Choose a left run and a right run.</p>
      ) : null}
      <form className={styles.filters} onSubmit={(event) => event.preventDefault()}>
        <label className={styles.runFilter}>
          Filter runs
          <input
            className={styles.runFilterInput}
            data-glass="sunken"
            type="text"
            aria-label="Filter runs"
            placeholder="Filter by model, day, or id — e.g. e2e0"
            value={runFilter}
            onChange={(event) => setRunFilter(event.target.value)}
          />
          <span className="sr" role="status">
            {filteredRuns.length} runs match
          </span>
        </label>
        <label>
          Left
          <select
            data-glass="sunken"
            value={left}
            onChange={(event) => setSide('left', event.target.value)}
            aria-label="Left run"
          >
            <option value="">Choose</option>
            {runOptions(right)}
          </select>
        </label>
        <label>
          Right
          <select
            data-glass="sunken"
            value={right}
            onChange={(event) => setSide('right', event.target.value)}
            aria-label="Right run"
          >
            <option value="">Choose</option>
            {runOptions(left)}
          </select>
        </label>
      </form>
      <div className={fieldResultsClass}>
        {query.isError ? (
          <StateView
            kind="error"
            heading="p"
            title="The comparison could not be read."
            onRetry={() => void query.refetch()}
          />
        ) : null}
        <FieldSwap
          pending={Boolean(
            (list.isPending && !query.data) || (query.isPending && left && right && left !== right && !query.data),
          )}
          label={query.isPending && left && right && left !== right ? 'Loading the comparison.' : 'Loading history.'}
        >
          {query.data ? (
            <div
              ref={regionRef}
              className={`${shell.scrollBody} ${styles.region} ${query.isFetching ? styles.dim : ''}`}
              aria-busy={query.isFetching}
            >
              <FieldOverlay show={query.isFetching && !query.isPending} label="Loading the comparison." />
              {query.data.agreement.comparable === 0 ? (
                <section aria-label="Runs are not directly comparable" className={styles.notComparable}>
                  <h2>These runs aren&apos;t directly comparable</h2>
                  {query.data.inputMismatch.length ? (
                    <ul>
                      {query.data.inputMismatch.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  ) : null}
                  <p>No rows were comparable, so no agreement rate is shown.</p>
                </section>
              ) : (
                <>
                  {query.data.inputMismatch.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  <p className={styles.agreement}>{agreementText(query.data.agreement)}</p>
                </>
              )}
              {rows.length > 0 && query.data.agreement.comparable > 0 ? (
                <>
                  <div className={styles.segmentBar}>
                    {partition
                      .filter((segment) => segment.count > 0)
                      .map((segment) => (
                        <div
                          key={segment.id}
                          className={`${styles.segment} ${segment.className}`}
                          style={{ width: `${totalRows ? (segment.count / totalRows) * 100 : 0}%` }}
                          title={`${segment.label}: ${segment.count}`}
                        />
                      ))}
                  </div>
                  <ul className={styles.legend} aria-label="Agreement breakdown">
                    {partition
                      .filter((segment) => segment.count > 0)
                      .map((segment) => (
                        <li key={segment.id}>
                          <span className={`${styles.swatch} ${segment.className}`} aria-hidden="true" />
                          <span>{segment.label}</span>
                          <span>{segment.count}</span>
                        </li>
                      ))}
                  </ul>
                  {sportRollup.filter((entry) => entry.comparable > 0).length > 1 ? (
                    <table className={styles.sportTable}>
                      <thead>
                        <tr>
                          <th scope="col">Sport</th>
                          <th scope="col">Comparable</th>
                          <th scope="col">Agreed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sportRollup
                          .filter((entry) => entry.comparable > 0)
                          .map((entry) => (
                            <tr key={entry.sport}>
                              <td>{entry.sport}</td>
                              <td>{entry.comparable}</td>
                              <td>{entry.agreed}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  ) : null}
                </>
              ) : null}
              {rows.length > 0 && query.data.agreement.comparable > 0 ? (
                <ul className={styles.chips} aria-label="Compare row states">
                  {chips
                    .filter((chip) => chip.id === 'all' || chip.count > 0)
                    .map((chip) => {
                      const pressed = stateFilter === chip.id;
                      return (
                        <li key={chip.id} className={styles.chip} data-glass="still">
                          <button
                            type="button"
                            className={styles.chipButton}
                            aria-pressed={pressed}
                            onClick={() => {
                              setStateFilter(pressed ? 'all' : chip.id);
                              setShown(PAGE);
                            }}
                          >
                            <Badge>{chip.label}</Badge> <span>{chip.count}</span>
                          </button>
                        </li>
                      );
                    })}
                </ul>
              ) : null}
              {showConfidenceCaption ? (
                <p className={styles.confidenceCaption}>
                  Confidence is confidence in the verdict, not a win probability.
                </p>
              ) : null}
              <div className={styles.list}>
                {visible.map((group) => (
                  <section
                    key={`${group.sport}\u0000${group.league}`}
                    className={styles.group}
                    aria-label={`${group.sport} · ${group.league}`}
                  >
                    <h2 className={styles.groupHead}>
                      {group.sport} · {group.league}
                    </h2>
                    {group.rows.map((row) => {
                      const diff = diffSideTokens(row.left, row.right);
                      return (
                        <article key={row.key} className={styles.card} data-glass="">
                          <Badge>{stateLabel(row)}</Badge>
                          <p className={styles.note}>{row.note}</p>
                          <div className={styles.pair}>
                            <CompareSide title="Left" side={row.left} diff={diff} />
                            <CompareSide title="Right" side={row.right} diff={diff} />
                          </div>
                        </article>
                      );
                    })}
                  </section>
                ))}
              </div>
              <div className={styles.moreRow}>
                <p className={shell.help}>
                  {stateFilter !== 'all'
                    ? `Showing ${visibleRows} of ${filteredTotal} (filtered from ${totalRows} total).`
                    : `Showing ${visibleRows} of ${totalRows}.`}
                </p>
                {visibleRows < filteredTotal ? (
                  <Button variant="ghost" onClick={() => setShown((value) => value + PAGE)}>
                    Show more
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </FieldSwap>
      </div>
    </section>
  );
}

const STATE_LABEL: Record<CompareDto['rows'][number]['state'], string> = {
  comparable: 'Agree',
  'different-line': 'Different line',
  'different-evidence': 'Different evidence',
  'one-missing': 'One missing',
  ambiguous: 'Ambiguous',
  incomparable: 'Incomparable',
};

function stateLabel(row: CompareRow) {
  if (rowAgreed(row)) return 'Agree';
  if (row.state === 'comparable') return 'Disagree';
  return STATE_LABEL[row.state];
}

function runOption(model: string | null, savedAt: string | null, oddsDay: string | null, id: string) {
  const clock = savedAt ? savedClock(savedAt, displayTimeZone()) : 'time not recorded';
  // Two runs in the same minute look the same, so the option also names the
  // odds day and the last four characters of the id.
  const parts = [model ?? 'Saved', clock];
  if (oddsDay) parts.push(`odds ${dayLabel(oddsDay)}`);
  parts.push(id.slice(-4));
  return parts.join(' · ');
}

function CompareSide({ title, side, diff }: { title: string; side: CompareRow['left']; diff: SideDiff }) {
  const text = side?.label ?? 'Missing';
  const split = splitTrailingNumber(side?.lineText);
  const confText = side?.confidence != null ? side.confidence.toFixed(2) : 'Not recorded';
  const actionWord = side?.action ? side.action.charAt(0).toUpperCase() + side.action.slice(1) : null;
  return (
    <div className={styles.sideBlock}>
      <p className={styles.side}>{title}</p>
      <p className={styles.sideSelection}>
        {side?.label ? <CrestMark crests={crestsInLabel(side.label)} small /> : null}
        <span>{text}</span>
      </p>
      <p className={styles.line}>
        {actionWord ? (
          <Badge>{diff.action ? <mark className={styles.diff}>{actionWord}</mark> : actionWord}</Badge>
        ) : null}
        {side?.priceText ? (
          <span>{diff.priceText ? <mark className={styles.diff}>{side.priceText}</mark> : side.priceText}</span>
        ) : null}
        {side?.lineText ? (
          <span>
            {diff.lineText ? (
              <mark className={styles.diff}>{side.lineText}</mark>
            ) : split ? (
              <>
                {split.prefix ? (
                  <>{diff.linePrefix ? <mark className={styles.diff}>{split.prefix}</mark> : split.prefix} </>
                ) : null}
                {diff.lineNumber ? <mark className={styles.diff}>{split.numeric}</mark> : split.numeric}
              </>
            ) : (
              side.lineText
            )}
          </span>
        ) : null}
      </p>
      {showConfidence(side) ? (
        <p className={styles.confidenceLine}>
          <span className={styles.confidenceLabel}>Confidence</span>{' '}
          {diff.confidence ? <mark className={styles.diff}>{confText}</mark> : <span>{confText}</span>}
        </p>
      ) : null}
    </div>
  );
}

export function agreementText(agreement: CompareDto['agreement']) {
  if (agreement.reason) return agreement.reason;
  if (agreement.rate == null) return 'Agreement is unknown.';
  return `Agreement ${shortPercent(agreement.rate)} of ${agreement.comparable} comparable rows.`;
}
