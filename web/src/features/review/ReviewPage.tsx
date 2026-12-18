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
import { Badge, type BadgeTone } from '../../components/Badge';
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
import { tagLabel } from './tag-labels';
import { WhatIfExplorer } from './WhatIfExplorer';

/** Whole-run aggregate (REVIEW-08): a record word, never a leg result like Push/Pending. */
function aggregateRecord(wins: number, losses: number): { label: string; tone: BadgeTone } {
  if (wins === 0 && losses === 0) return { label: 'Not graded yet', tone: 'neutral' };
  if (wins > losses) return { label: 'Ahead', tone: 'win' };
  if (losses > wins) return { label: 'Behind', tone: 'loss' };
  return { label: 'Even', tone: 'neutral' };
}

function titleCase(value: string) {
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : value;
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
    lines.push(`## ${titleCase(status)}`, '');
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
        `Category: ${titleCase(lesson.category)}. Target: ${lesson.targetArea}.`,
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
  if (error instanceof ApiError && error.status === 400) return error.message || 'Review filters are not valid.';
  if (error instanceof ApiError && (error.status === 0 || error.code === 'NETWORK'))
    return 'The network request failed.';
  return 'Review could not be loaded.';
}

/** REVIEW-10: the body matches the failure kind, not one copy for all three. */
function reviewErrorBody(error: unknown) {
  if (error instanceof ApiError && error.status === 503) return 'Review storage is off or unavailable on this server.';
  if (error instanceof ApiError && error.status === 429)
    return 'Wait a minute, then try again — outcome fetching is limited to one try per run a minute.';
  if (error instanceof ApiError && error.status === 400) return 'Correct the filter fields above, then try again.';
  if (error instanceof ApiError && (error.status === 0 || error.code === 'NETWORK'))
    return 'Couldn’t reach the local server. Check it’s running, then try again.';
  return 'Something went wrong while loading Review. Try again.';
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
    onSuccess: async (result) => {
      setActionNote(`Rescan finished — imported ${result.imported} run(s).`);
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
        Shadow: leans, passes and dropped legs, graded as if bet — kept separate from taken bets.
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
            <Button
              variant="ghost"
              disabled={rescan.isPending}
              aria-busy={rescan.isPending}
              onClick={() => rescan.mutate()}
            >
              {rescan.isPending ? 'Rescanning…' : 'Re-import saved runs'}
            </Button>
            <Button
              variant="ghost"
              disabled={pending.isPending}
              aria-busy={pending.isPending}
              onClick={() => pending.mutate()}
            >
              {pending.isPending ? 'Fetching pending…' : 'Fetch pending results (last 7 days)'}
            </Button>
          </div>
          {actionNote ? <p role="status">{actionNote}</p> : null}
          {runs.isPending ? <Skeleton variant="list" label="Loading review runs." /> : null}
          {runs.isError ? (
            <StateView
              kind="error"
              title={reviewError(runs.error)}
              body={<p>{reviewErrorBody(runs.error)}</p>}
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
                <p>Run npm run review -- import or press Re-import saved runs.</p>
                <Button
                  variant="ghost"
                  disabled={rescan.isPending}
                  aria-busy={rescan.isPending}
                  onClick={() => rescan.mutate()}
                >
                  {rescan.isPending ? 'Rescanning…' : 'Re-import saved runs'}
                </Button>
              </StateView>
            )
          ) : null}
          <div className={styles.stack}>
            {rows.map((run) => {
              const day = run.slateDay ?? 'Saved run';
              const model =
                run.model === 'jev'
                  ? 'Jev'
                  : run.model === 'tail-jev'
                    ? 'Tail-Jev'
                    : (run.model ?? 'Model not recorded');
              const grade = gradeLabel(run.gradeState);
              const record = aggregateRecord(run.wins, run.losses);
              const topTag = run.topTags?.[0];
              return (
                <article key={run.runId} data-pane="" className={styles.catalogRow}>
                  <Link to={`/review/runs/${run.runId}`} aria-label={`Open review: ${day} ${model}, ${grade}`}>
                    {day} · {model}
                  </Link>
                  <span>
                    {grade}{' '}
                    <Badge tone={record.tone} size="sm">
                      {record.label}
                    </Badge>
                  </span>
                  {run.sports?.length ? <span>{run.sports.join(', ')}</span> : null}
                  {topTag ? (
                    <Badge tone="neutral" size="sm">
                      {tagLabel(topTag)}
                    </Badge>
                  ) : null}
                  <span>{run.riskLevel == null ? 'Risk: not recorded' : `Risk ${run.riskLevel}`}</span>
                  <span>
                    Taken {run.wins}W–{run.losses}L
                  </span>
                  <span>
                    Shadow {run.shadowWins}-{run.shadowLosses}
                  </span>
                  <span>
                    Parlays {run.parlayWins}W–{run.parlayLosses}L
                  </span>
                  <span>
                    {run.netUnits >= 0 ? '+' : ''}
                    {run.netUnits.toFixed(1)} units
                  </span>
                  {run.pending > 0 ? <span>{run.pending} pending</span> : null}
                  {run.unmatched > 0 ? <span>{run.unmatched} need a match</span> : null}
                </article>
              );
            })}
          </div>
          {rows.length ? (
            <div className={styles.row}>
              <span>Showing {rows.length} run(s)</span>
              {runs.hasNextPage ? (
                <Button variant="ghost" disabled={runs.isFetchingNextPage} onClick={() => void runs.fetchNextPage()}>
                  Load more
                </Button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : (
        <section aria-labelledby="playbook-title">
          <div className={styles.row}>
            <h2 id="playbook-title" className={shell.sectionTitle}>
              Playbook
            </h2>
            <Button
              variant="ghost"
              onClick={() => {
                void exportPlaybook();
              }}
            >
              Export playbook
            </Button>
          </div>
          {exportNote ? <p role="status">{exportNote}</p> : null}
          {actionNote ? <p role="status">{actionNote}</p> : null}
          {lessons.isPending ? <Skeleton variant="list" label="Loading lessons." /> : null}
          {lessons.isError ? (
            <StateView
              kind="error"
              title="Lessons could not be loaded."
              body={<p>{reviewErrorBody(lessons.error)}</p>}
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
                patchBusy={patchLesson.isPending && patchLesson.variables?.id === lesson.lessonId}
                validateBusy={validate.isPending && validate.variables?.id === lesson.lessonId}
              />
            ))}
          </div>
          {lessons.data && !lessons.data.lessons.length ? (
            <StateView kind="empty" title="No lessons yet.">
              <p>Track a tag from a run review.</p>
            </StateView>
          ) : null}
          <WhatIfExplorer />
        </section>
      )}
    </section>
  );
}
