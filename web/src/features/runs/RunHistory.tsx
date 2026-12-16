import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { RunSummaryDto } from '../../../../shared/contracts.js';
import { Badge } from '../../components/Badge';
import { Button, ButtonLink } from '../../components/Button';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import shell from '../../styles/ui.module.css';
import { reviewRunIds, runs } from '../../app/api';
import { CopyButton } from '../../components/CopyButton';
import { dayLabel, displayTimeZone, savedClock, savedTime } from '../format';
import { useCatalogMasonry } from '../use-catalog-masonry';
import styles from './runs.module.css';

const MODEL_FILTERS = ['jev', 'tail-jev'] as const;
const STATUS_OPTIONS = [
  ['stored', 'Stored'],
  ['succeeded', 'Succeeded'],
  ['partial', 'Partial'],
  ['running', 'Running'],
  ['failed', 'Failed'],
  ['cancelled', 'Cancelled'],
  ['interrupted', 'Interrupted'],
] as const;
// Labels mirror sourceLabel in shared/legacy.ts; there is no web-side helper.
const SOURCE_OPTIONS = [
  ['books', 'All books'],
  ['fanduel', 'FanDuel'],
  ['draftkings', 'DraftKings'],
  ['betmgm', 'BetMGM'],
  ['caesars', 'Caesars'],
  ['the-odds-api', 'The Odds API'],
] as const;

function allowed(params: URLSearchParams, name: string, values: readonly string[]) {
  const value = params.get(name) ?? '';
  return values.includes(value) ? value : '';
}

function countText(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function countsLine(run: RunSummaryDto) {
  const counts = run.counts;
  if (!counts || counts.legacy) return null;
  const parts = [
    countText(counts.take ?? 0, 'take', 'takes'),
    countText(counts.favorites ?? 0, 'favorite', 'favorites'),
  ];
  if ((counts.tickets ?? 0) > 0) parts.push(countText(counts.tickets ?? 0, 'ticket', 'tickets'));
  return parts.join(' · ');
}

function usageLine(run: RunSummaryDto) {
  if (!run.usageKnown) return 'Usage not recorded';
  if (run.inputTokens != null || run.outputTokens != null) {
    return `${run.inputTokens ?? '—'} in · ${run.outputTokens ?? '—'} out tokens`;
  }
  return 'Usage recorded';
}

// The card names the odds day when the save has one, and always a clock when a timestamp exists.
export function cardTitle(run: RunSummaryDto) {
  const zone = displayTimeZone();
  const model = run.modelLabel ?? 'Saved';
  const source = run.sourceLabel ?? 'Source not recorded';
  const stamp = run.savedAt ?? run.startedAt;
  const when = run.savedAt ? 'saved' : 'started';
  if (run.oddsDay && stamp)
    return `${dayLabel(run.oddsDay)} · ${model} · ${source} · ${when} ${savedTime(stamp, zone)}`;
  if (run.oddsDay) return `${dayLabel(run.oddsDay)} · ${model} · ${source} · time not recorded`;
  if (stamp) return `${savedClock(stamp, zone)} · ${model} · ${source}`;
  return `time not recorded · ${model} · ${source}`;
}

export function RunsPage() {
  const [params, setParams] = useSearchParams();
  const model = allowed(params, 'model', MODEL_FILTERS);
  const status = allowed(
    params,
    'status',
    STATUS_OPTIONS.map(([value]) => value),
  );
  const source = allowed(
    params,
    'source',
    SOURCE_OPTIONS.map(([value]) => value),
  );
  const filters = { model, status, source };
  const filterParams = new URLSearchParams();
  if (model) filterParams.set('model', model);
  if (status) filterParams.set('status', status);
  if (source) filterParams.set('source', source);
  const searchString = filterParams.toString();
  const hasFilters = Boolean(model || status || source);

  function setFilter(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  }

  function clearFilters() {
    const next = new URLSearchParams(params);
    next.delete('model');
    next.delete('status');
    next.delete('source');
    setParams(next, { replace: true });
  }

  const query = useInfiniteQuery({
    queryKey: ['run-history', searchString],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => runs(pageParam, filters),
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
  const loadMore = () => query.fetchNextPage();
  const items = query.data?.pages.flatMap((page) => page.runs) ?? [];
  const masonryRef = useCatalogMasonry(items.length);
  if (query.isPending) return <Skeleton variant="list" label="Loading history." />;
  if (!query.data)
    return (
      <StateView
        kind="error"
        title="Saved runs could not be read."
        action={
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      />
    );

  return (
    <section className={`${shell.scrollPage} ${shell.cardPage}`}>
      <h1 className={shell.pageTitle}>Runs</h1>
      <p className={shell.help}>
        Immutable run ids stay after a same-day snapshot is replaced. Archived files stay in this list.
      </p>
      <div className={styles.bar}>
        <label className={styles.field}>
          Model
          <select aria-label="Model" value={model} onChange={(event) => setFilter('model', event.target.value)}>
            <option value="">All models</option>
            <option value="jev">Jev</option>
            <option value="tail-jev">Tail-Jev</option>
          </select>
        </label>
        <label className={styles.field}>
          Status
          <select aria-label="Status" value={status} onChange={(event) => setFilter('status', event.target.value)}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Source
          <select aria-label="Source" value={source} onChange={(event) => setFilter('source', event.target.value)}>
            <option value="">All sources</option>
            {SOURCE_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {hasFilters ? (
          <Button variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>
      <div className={shell.cardFrame}>
        <div ref={masonryRef} className={`${shell.catalog} ${shell.cardScroll}`}>
          {items.map((run) => {
            const counts = countsLine(run);
            return (
              <article key={run.id} className={`${shell.rowCard} ${shell.runCard} ${shell.compactCard}`} data-glass="">
                <h2 className={shell.sectionTitle}>{cardTitle(run)}</h2>
                <p>
                  <Badge tone="neutral">{run.status}</Badge> <span className={shell.help}>{run.scopeLabel}</span>
                </p>
                <p className={shell.help}>
                  {run.alias ? `Alias ${run.alias}` : 'Immutable id'} · {run.immutable ? 'kept' : 'current alias'}
                  {run.quoteAt != null ? ` · Odds ${run.quoteAge ?? 'not recorded'}` : ''}
                </p>
                {counts ? <p className={shell.help}>{counts}</p> : null}
                <p className={shell.idLine}>
                  <code className={shell.idText} title={run.id}>
                    {run.id}
                  </code>
                </p>
                <p className={shell.help}>{usageLine(run)}</p>
                {run.invalid ? <p className={shell.error}>This file is corrupt.</p> : null}
                <div className={shell.runActions}>
                  <CopyButton text={run.id} label="Copy id" />
                  {run.invalid ? null : (
                    <ButtonLink variant="ghost" to={`/runs/${run.id}`}>
                      Open
                    </ButtonLink>
                  )}
                  {!run.invalid && indexed.data?.runIds.includes(run.id) ? (
                    <ButtonLink variant="ghost" to={`/review/runs/${run.id}`}>
                      Review
                    </ButtonLink>
                  ) : null}
                  {!run.invalid ? (
                    <ButtonLink variant="ghost" to={`/compare?left=${run.id}`}>
                      Compare
                    </ButtonLink>
                  ) : null}
                </div>
              </article>
            );
          })}
          {!items.length ? (
            <StateView
              kind="empty"
              heading="p"
              title={hasFilters ? 'No runs match these filters.' : 'No saved runs yet.'}
            />
          ) : null}
        </div>
        {query.hasNextPage ? (
          <div className={shell.actions}>
            <Button variant="ghost" onClick={() => void loadMore()} disabled={query.isFetchingNextPage}>
              Show more
            </Button>
          </div>
        ) : null}
        {query.isFetchNextPageError ? (
          <Retry label="Older runs could not be read." onRetry={() => void loadMore()} />
        ) : null}
      </div>
    </section>
  );
}
