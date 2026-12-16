import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ApiError,
  fetchPendingOutcomes,
  importReview,
  patchReviewLesson,
  reviewLessons,
  reviewPlaybook,
  reviewRuns,
  validateReviewLesson,
} from '../../app/api';
import { ResultBadge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import { TabBar } from '../../components/TabBar';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { sharedSearch } from '../results/search-params';
import { LessonCard, type LessonPatch } from './LessonCard';
import { clearFilters, hasActiveReviewFilters, ReviewRunFilters } from './ReviewRunFilters';
import styles from './review.module.css';
import { WhatIfExplorer } from './WhatIfExplorer';

function recordTone(wins: number, losses: number) {
  if (losses > wins) return 'loss';
  if (wins > losses) return 'win';
  if (wins === 0 && losses === 0) return 'pending';
  return 'push';
}

function apiSearch(params: URLSearchParams) {
  const next = sharedSearch(params, ['grade', 'tag']);
  if (next.get('grade') === 'all') next.delete('grade');
  return next.toString();
}

const PLAYBOOK_STATUS = ['open', 'validated', 'applied', 'rejected'] as const;

function playbookMarkdown(
  lessons: {
    title: string;
    body: string;
    status: string;
    category: string;
    targetArea: string;
    appliedRef: string | null;
  }[],
) {
  const lines = ['# Playbook', ''];
  for (const status of PLAYBOOK_STATUS) {
    lines.push(`## ${status[0]!.toUpperCase()}${status.slice(1)}`, '');
    const rows = lessons.filter((lesson) => lesson.status === status);
    if (!rows.length) {
      lines.push('None.', '');
      continue;
    }
    for (const lesson of rows) {
      lines.push(
        `### ${lesson.title}`,
        '',
        lesson.body,
        '',
        `Category: ${lesson.category}. Target: ${lesson.targetArea}.`,
      );
      if (lesson.appliedRef) lines.push(`Applied: ${lesson.appliedRef}.`);
      lines.push('');
    }
  }
  return `${lines.join('\n')}\n`;
}

function gradeLabel(state: string) {
  if (state === 'graded') return 'Graded';
  if (state === 'partial') return 'Partial';
  if (state === 'not-gradeable') return 'Not gradeable (legacy)';
  return 'Ungraded';
}

function reviewError(error: unknown) {
  if (error instanceof ApiError && error.status === 503) return 'Review needs the review database.';
  if (error instanceof ApiError && error.status === 429) return 'Too many requests. Wait a minute and try again.';
  if (error instanceof ApiError && (error.status === 0 || error.code === 'NETWORK'))
    return 'The network request failed.';
  return 'Review could not be loaded.';
}

export function ReviewPage() {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const view = params.get('view') === 'playbook' ? 'playbook' : 'runs';
  const search = apiSearch(params);
  const runs = useInfiniteQuery({
    queryKey: ['review', 'runs', search],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => reviewRuns(search, pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });
  const lessons = useQuery({
    queryKey: ['review', 'lessons'],
    queryFn: reviewLessons,
    enabled: view === 'playbook',
  });
  const [exportNote, setExportNote] = useState('');
  const [actionNote, setActionNote] = useState('');
  const rows = runs.data?.pages.flatMap((page) => page.runs) ?? [];
  const rescan = useMutation({
    mutationFn: () => importReview(),
    onSuccess: async () => {
      setActionNote('Rescan finished.');
      await client.invalidateQueries({ queryKey: ['review'] });
      await client.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (error) => setActionNote(reviewError(error)),
  });
  const pending = useMutation({
    mutationFn: () => fetchPendingOutcomes(),
    onSuccess: async (result) => {
      setActionNote(`Settled ${result.settled}. ${result.stillPending} still pending.`);
      await client.invalidateQueries({ queryKey: ['review'] });
    },
    onError: (error) => setActionNote(reviewError(error)),
  });
  const validate = useMutation({
    mutationFn: (body: { id: string; holdoutDate: string }) => validateReviewLesson(body.id, body.holdoutDate),
    onSuccess: async () => {
      setActionNote('Lesson validated.');
      await client.invalidateQueries({ queryKey: ['review', 'lessons'] });
    },
    onError: (error) => setActionNote(error instanceof ApiError ? error.message : 'Not saved'),
  });
  const patchLesson = useMutation({
    mutationFn: (body: { id: string; patch: LessonPatch }) => patchReviewLesson(body.id, body.patch),
    onSuccess: async () => {
      setActionNote('Lesson saved.');
      await client.invalidateQueries({ queryKey: ['review', 'lessons'] });
    },
    onError: (error) => setActionNote(error instanceof ApiError ? error.message : 'Not saved'),
  });

  async function exportPlaybook() {
    setExportNote('');
    try {
      const book = await reviewPlaybook();
      const blob = new Blob([playbookMarkdown(book.lessons)], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'PLAYBOOK.md';
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportNote('Playbook downloaded.');
    } catch {
      setExportNote('The playbook could not be downloaded.');
    }
  }

  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>Review</h1>
      <p className={styles.help}>
        Grade past runs against real results. Grading reads ESPN only; it never calls a book or a model.
      </p>
      <p className={styles.help}>
        Shadow = gradeable legs that were not takes (leans, passes, dropped), graded as if bet.
      </p>
      <TabBar
        label="Review views"
        variant="segment"
        value={view}
        options={[
          { value: 'runs', label: 'Runs' },
          { value: 'playbook', label: 'Playbook' },
        ]}
        onChange={(value) => {
          const next = new URLSearchParams(params);
          next.set('view', value);
          setParams(next, { replace: true });
        }}
      />
      {view === 'runs' ? (
        <section aria-labelledby="review-runs">
          <h2 id="review-runs" className={shell.sectionTitle}>
            Runs
          </h2>
          <ReviewRunFilters />
          <div className={styles.row}>
            <Button variant="ghost" disabled={rescan.isPending} onClick={() => rescan.mutate()}>
              Rescan
            </Button>
            <Button variant="ghost" disabled={pending.isPending} onClick={() => pending.mutate()}>
              Fetch all pending
            </Button>
          </div>
          {actionNote ? <p role="status">{actionNote}</p> : null}
          {runs.isPending ? <Skeleton variant="list" label="Loading review runs." /> : null}
          {runs.isError ? (
            <StateView
              kind="error"
              title={reviewError(runs.error)}
              body={<p>Start the server once to create the database, or try again.</p>}
              action={
                <Button variant="ghost" onClick={() => void runs.refetch()}>
                  Try again
                </Button>
              }
            />
          ) : null}
          {runs.data && !rows.length ? (
            hasActiveReviewFilters(params) ? (
              <StateView
                kind="empty"
                title="No runs match these filters."
                action={
                  <Button onClick={() => setParams(clearFilters(params), { replace: true })}>Clear filters</Button>
                }
              />
            ) : (
              <StateView kind="empty" title="No runs imported yet.">
                <p>Run npm run review -- import or press Rescan.</p>
                <Button variant="ghost" onClick={() => rescan.mutate()}>
                  Rescan
                </Button>
              </StateView>
            )
          ) : null}
          <div className={styles.stack}>
            {rows.map((run) => (
              <article key={run.runId} data-pane="" className={styles.catalogRow}>
                <span>
                  {run.slateDay ?? 'Saved run'} · {run.model ?? 'Model not recorded'}
                </span>
                <span>
                  {gradeLabel(run.gradeState)} <ResultBadge result={recordTone(run.wins, run.losses)} />
                </span>
                <span>Risk {run.riskLevel ?? 'Pre-risk'}</span>
                <span>
                  Picks {run.wins}-{run.losses}
                </span>
                <span>
                  Shadow {run.shadowWins}-{run.shadowLosses}
                </span>
                {run.pending > 0 ? <span>{run.pending} pending</span> : null}
                <span>
                  {run.netUnits >= 0 ? '+' : ''}
                  {run.netUnits.toFixed(1)}u
                </span>
                <span>
                  parlays {run.parlayWins}-{run.parlayLosses}
                </span>
                <Link to={`/review/runs/${run.runId}`}>Open review</Link>
              </article>
            ))}
          </div>
          {runs.hasNextPage ? (
            <Button variant="ghost" disabled={runs.isFetchingNextPage} onClick={() => void runs.fetchNextPage()}>
              Load more
            </Button>
          ) : null}
        </section>
      ) : (
        <section aria-labelledby="playbook-title">
          <h2 id="playbook-title" className={shell.sectionTitle}>
            Playbook
          </h2>
          {actionNote ? <p role="status">{actionNote}</p> : null}
          {lessons.isPending ? <Skeleton variant="list" label="Loading lessons." /> : null}
          {lessons.isError ? (
            <StateView
              kind="error"
              heading="p"
              title="Lessons could not be loaded."
              action={
                <Button variant="ghost" onClick={() => void lessons.refetch()}>
                  Try again
                </Button>
              }
            />
          ) : null}
          <div className={styles.columns}>
            {(lessons.data?.lessons ?? []).map((lesson) => (
              <LessonCard
                key={lesson.lessonId}
                lesson={lesson}
                onValidate={(id, holdoutDate) => validate.mutate({ id, holdoutDate })}
                onPatch={(id, patch) => patchLesson.mutate({ id, patch })}
                patchBusy={patchLesson.isPending}
              />
            ))}
          </div>
          {lessons.data && !lessons.data.lessons.length ? (
            <StateView kind="empty" title="No lessons yet.">
              <p>Track a tag from a run review.</p>
            </StateView>
          ) : null}
          <WhatIfExplorer />
          <Button
            variant="ghost"
            onClick={() => {
              void exportPlaybook();
            }}
          >
            Export playbook
          </Button>
          {exportNote ? <p>{exportNote}</p> : null}
        </section>
      )}
    </section>
  );
}
