import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CompareDto } from '../../../../shared/contracts.js';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import { fadeRise } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import shell from '../../styles/ui.module.css';
import { compare, runs } from '../../app/api';
import { dayLabel, displayTimeZone, savedClock, shortPercent } from '../format';
import { CrestMark } from '../slate/Crest';
import { crestsInLabel, loadAllLeagues, useCrestVersion } from '../slate/crests';
import styles from './compare.module.css';

const PAGE = 80;

export function ComparePage() {
  useCrestVersion();
  useEffect(() => {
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
  const [params] = useSearchParams();
  const [left, setLeft] = useState(() => params.get('left') ?? '');
  const [right, setRight] = useState('');
  const [shown, setShown] = useState(PAGE);
  const regionRef = useRef<HTMLDivElement>(null);
  const { resolved, paused } = useMotion();
  const query = useQuery({
    queryKey: ['compare', left, right],
    queryFn: () => compare(left, right),
    enabled: Boolean(left && right),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    setShown(PAGE);
  }, [left, right]);

  useEffect(() => {
    if (regionRef.current && query.data) fadeRise(regionRef.current, resolved, 0, paused);
  }, [query.data, resolved, paused]);

  // Rows group under a heading per sport and league. Groups keep their row
  // order, and Show more appends whole groups rather than splitting a league.
  const groups = useMemo(() => {
    const rows = query.data?.rows ?? [];
    const map = new Map<string, CompareDto['rows']>();
    const order: string[] = [];
    for (const row of rows) {
      const sport = row.left?.sport ?? row.right?.sport ?? 'Not recorded';
      const league = row.left?.league ?? row.right?.league ?? 'Not recorded';
      const key = `${sport}\u0000${league}`;
      if (!map.has(key)) {
        map.set(key, []);
        order.push(key);
      }
      map.get(key)!.push(row);
    }
    return order.map((key) => {
      const [sport, league] = key.split('\u0000');
      return { sport: sport!, league: league!, rows: map.get(key)! };
    });
  }, [query.data]);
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
  const totalRows = query.data?.rows.length ?? 0;

  return (
    <section className={shell.scrollPage}>
      <h1 className={shell.pageTitle}>Compare</h1>
      <p className={shell.help}>Comparing saved runs is free. Agreement is shown only when the selection, line, and stored evidence identity match.</p>
      {list.isPending ? <Skeleton variant="form" label="Loading history." /> : null}
      {list.isError ? <Retry label="Saved runs could not be read." onRetry={() => void list.refetch()} /> : null}
      {list.isFetchNextPageError ? <Retry label="Older runs could not be read." onRetry={() => void list.fetchNextPage()} /> : null}
      {allRuns.length && (!left || !right) ? <p className={shell.help}>Choose a left run and a right run.</p> : null}
      <form className={styles.filters}>
        <label>Left
          <select data-glass="sunken" value={left} onChange={(event) => setLeft(event.target.value)} aria-label="Left run">
            <option value="">Choose</option>
            {allRuns.filter((run) => !run.invalid).map((run) => <option key={run.id} value={run.id}>{runOption(run.modelLabel, run.savedAt, run.oddsDay, run.id)}</option>)}
          </select>
        </label>
        <label>Right
          <select data-glass="sunken" value={right} onChange={(event) => setRight(event.target.value)} aria-label="Right run">
            <option value="">Choose</option>
            {allRuns.filter((run) => !run.invalid).map((run) => <option key={run.id} value={run.id}>{runOption(run.modelLabel, run.savedAt, run.oddsDay, run.id)}</option>)}
          </select>
        </label>
      </form>
      {query.isPending && left && right ? <Skeleton variant="list" label="Loading the comparison." /> : null}
      {query.isError ? <Retry label="The comparison could not be read." onRetry={() => void query.refetch()} /> : null}
      {query.data ? (
        <div
          ref={regionRef}
          className={`${shell.scrollBody} ${styles.region} ${query.isFetching ? styles.dim : ''}`}
          aria-busy={query.isFetching}
        >
          {query.data.inputMismatch.map((line) => <p key={line}>{line}</p>)}
          <p className={styles.agreement}>{agreementText(query.data.agreement)}</p>
          <div className={styles.list}>
            {visible.map((group) => (
              <section key={`${group.sport}\u0000${group.league}`} className={styles.group} aria-label={`${group.sport} · ${group.league}`}>
                <h2 className={styles.groupHead}>{group.sport} · {group.league}</h2>
                {group.rows.map((row) => (
                  <article key={row.key} className={styles.card} data-glass="">
                    <Badge>{stateLabel(row.state)}</Badge>
                    <p className={styles.note}>{row.note}</p>
                    <div className={styles.pair}>
                      <CompareSide title="Left" label={row.left?.label} action={row.left?.action} price={row.left?.priceText} />
                      <CompareSide title="Right" label={row.right?.label} action={row.right?.action} price={row.right?.priceText} />
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </div>
          <div className={styles.moreRow}>
            <p className={shell.help}>Showing {visibleRows} of {totalRows}.</p>
            {visibleRows < totalRows ? <Button variant="ghost" onClick={() => setShown((value) => value + PAGE)}>Show more</Button> : null}
          </div>
        </div>
      ) : null}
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

function stateLabel(state: CompareDto['rows'][number]['state']) {
  return STATE_LABEL[state];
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

function CompareSide({ title, label, action, price }: { title: string; label?: string | null; action?: string | null; price?: string | null }) {
  const text = label ?? 'Missing';
  return (
    <div className={styles.sideBlock}>
      <p className={styles.side}>{title}</p>
      <p className={styles.line}>
        {label ? <CrestMark crests={crestsInLabel(label)} small /> : null}
        <span>{text} {action ?? ''} {price ?? ''}</span>
      </p>
    </div>
  );
}

export function agreementText(agreement: CompareDto['agreement']) {
  if (agreement.reason) return agreement.reason;
  if (agreement.rate == null) return 'Agreement is unknown.';
  return `Agreement ${shortPercent(agreement.rate)} of ${agreement.comparable} comparable rows.`;
}
