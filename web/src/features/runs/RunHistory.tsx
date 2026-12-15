import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { RunSummaryDto } from '../../../../shared/contracts.js';
import { Button } from '../../components/Button';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { reviewRunIds, runs } from '../../app/api';
import { CopyButton } from '../../components/CopyButton';
import { dayLabel, displayTimeZone, savedClock, savedTime } from '../format';
import { useCatalogMasonry } from '../use-catalog-masonry';

// The card names the odds day when the save has one, and always a clock when a timestamp exists.
export function cardTitle(run: RunSummaryDto) {
  const zone = displayTimeZone();
  const model = run.modelLabel ?? 'Saved';
  const source = run.sourceLabel ?? 'Source not recorded';
  const stamp = run.savedAt ?? run.startedAt;
  const when = run.savedAt ? 'saved' : 'started';
  if (run.oddsDay && stamp) return `${dayLabel(run.oddsDay)} · ${model} · ${source} · ${when} ${savedTime(stamp, zone)}`;
  if (run.oddsDay) return `${dayLabel(run.oddsDay)} · ${model} · ${source} · time not recorded`;
  if (stamp) return `${savedClock(stamp, zone)} · ${model} · ${source}`;
  return `time not recorded · ${model} · ${source}`;
}

export function RunsPage() {
  const query = useInfiniteQuery({
    queryKey: ['run-history'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => runs(pageParam),
    getNextPageParam: (page) => page.nextCursor,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const indexed = useQuery({
    queryKey: ['review', 'ids'],
    queryFn: reviewRunIds,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const navigate = useNavigate();
  const loadMore = () => query.fetchNextPage();
  const items = query.data?.pages.flatMap((page) => page.runs) ?? [];
  const masonryRef = useCatalogMasonry(items.length);
  if (query.isPending) return <Skeleton variant="list" label="Loading history." />;
  if (!query.data) return <Retry label="Saved runs could not be read." onRetry={() => void query.refetch()} />;

  return (
    <section className={`${shell.scrollPage} ${shell.cardPage}`}>
      <h1 className={shell.pageTitle}>Runs</h1>
      <p className={shell.help}>Immutable run ids stay after a same-day snapshot is replaced. Archived files stay in this list.</p>
      <div className={shell.cardFrame}>
        <div ref={masonryRef} className={`${shell.catalog} ${shell.cardScroll}`}>
          {items.map((run) => (
            <article key={run.id} className={`${shell.rowCard} ${shell.runCard} ${shell.compactCard}`} data-glass="">
              <h2 className={shell.sectionTitle}>{cardTitle(run)}</h2>
              <p>{run.status} · {run.scopeLabel}</p>
              <p className={shell.help}>
                {run.alias ? `Alias ${run.alias}` : 'Immutable id'} · {run.immutable ? 'kept' : 'current alias'}
              </p>
              <p className={shell.idLine}>
                <code className={shell.idText} title={run.id}>{run.id}</code>
              </p>
              <p className={shell.help}>{run.usageKnown ? 'Usage recorded' : 'Usage not recorded'}</p>
              {run.invalid ? <p className={shell.error}>This file is corrupt.</p> : null}
              <div className={shell.runActions}>
                <CopyButton text={run.id} label="Copy id" />
                {run.invalid ? null : (
                  <Button variant="ghost" className={shell.openRun} onClick={() => navigate(`/runs/${run.id}`)}>Open</Button>
                )}
                {!run.invalid && indexed.data?.runIds.includes(run.id) ? (
                  <Link to={`/review/runs/${run.id}`}>Review</Link>
                ) : null}
              </div>
            </article>
          ))}
          {!items.length ? <p>No saved runs yet.</p> : null}
        </div>
        {query.hasNextPage ? (
          <div className={shell.actions}>
            <Button variant="ghost" onClick={() => void loadMore()} disabled={query.isFetchingNextPage}>Show more</Button>
          </div>
        ) : null}
        {query.isFetchNextPageError ? <Retry label="Older runs could not be read." onRetry={() => void loadMore()} /> : null}
      </div>
    </section>
  );
}
