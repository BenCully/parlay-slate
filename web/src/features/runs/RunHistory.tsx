import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { runs } from '../../app/api';
import { savedClock } from '../format';

export function RunsPage() {
  const query = useInfiniteQuery({
    queryKey: ['run-history'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => runs(pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });

  const navigate = useNavigate();
  const loadMore = () => query.fetchNextPage();
  if (query.isPending) return <Skeleton variant="list" label="Loading history." />;
  if (!query.data) return <Retry label="Saved runs could not be read." onRetry={() => void query.refetch()} />;

  const items = query.data.pages.flatMap((page) => page.runs);
  return (
    <section className={`${shell.scrollPage} ${shell.cardPage}`}>
      <h1 className={shell.pageTitle}>Runs</h1>
      <p className={shell.help}>Immutable run ids stay after a same-day snapshot is replaced. Archived files stay in this list.</p>
      <div className={shell.cardFrame}>
        <div className={`${shell.stack} ${shell.cardScroll}`}>
          {items.map((run) => (
            <article key={run.id} className={`${shell.rowCard} ${shell.runCard}`} data-glass="">
              <h2 className={shell.sectionTitle}>{run.modelLabel ?? 'Saved'} · {run.savedAt ? savedClock(run.savedAt) : (run.oddsDay ?? 'time not recorded')}</h2>
              <p>{run.status} · {run.scopeLabel} · {run.sourceLabel ?? 'Source not recorded'}</p>
              <p className={shell.help}>
                {run.alias ? `Alias ${run.alias}` : 'Immutable id'} · {run.immutable ? 'kept' : 'current alias'}
              </p>
              <p className={shell.idLine}>{run.id}</p>
              <p className={shell.help}>{run.usageKnown ? 'Usage recorded' : 'Usage not recorded'}</p>
              {run.invalid ? <p className={shell.error}>This file is corrupt.</p> : (
                <Button variant="ghost" className={shell.openRun} onClick={() => navigate(`/runs/${run.id}`)}>Open</Button>
              )}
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
