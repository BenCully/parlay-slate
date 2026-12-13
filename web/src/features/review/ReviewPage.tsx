import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { reviewLessons, reviewPlaybook, reviewRuns } from '../../app/api';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { TabBar } from '../../components/TabBar';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { LessonCard } from './LessonCard';
import { ReviewRunFilters } from './ReviewRunFilters';
import { ResultPill } from './ResultPill';
import styles from './review.module.css';

function apiSearch(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const key of ['grade', 'sport', 'model', 'from', 'to']) {
    const value = params.get(key);
    if (value && value !== 'all') next.set(key, value);
  }
  return next.toString();
}

const PLAYBOOK_STATUS = ['open', 'validated', 'applied', 'rejected'] as const;

function playbookMarkdown(lessons: { title: string; body: string; status: string; category: string; targetArea: string; appliedRef: string | null }[]) {
  const lines = ['# Playbook', ''];
  for (const status of PLAYBOOK_STATUS) {
    lines.push(`## ${status[0]!.toUpperCase()}${status.slice(1)}`, '');
    const rows = lessons.filter((lesson) => lesson.status === status);
    if (!rows.length) {
      lines.push('None.', '');
      continue;
    }
    for (const lesson of rows) {
      lines.push(`### ${lesson.title}`, '', lesson.body, '', `Category: ${lesson.category}. Target: ${lesson.targetArea}.`);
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

export function ReviewPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'playbook' ? 'playbook' : 'runs';
  const runs = useQuery({ queryKey: ['review', 'runs', apiSearch(params)], queryFn: () => reviewRuns(apiSearch(params)) });
  const lessons = useQuery({ queryKey: ['review', 'lessons'], queryFn: reviewLessons, enabled: view === 'playbook' });
  const [exportNote, setExportNote] = useState('');
  const tag = params.get('tag');
  const rows = (runs.data?.runs ?? []).filter((run) => !tag || run.topTags.includes(tag));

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
      <p className={styles.help}>Grade past runs against real results. Grading reads ESPN only; it never calls a book or a model.</p>
      <TabBar
        label="Review views"
        variant="segment"
        value={view}
        options={[{ value: 'runs', label: 'Runs' }, { value: 'playbook', label: 'Playbook' }]}
        onChange={(value) => {
          const next = new URLSearchParams(params);
          next.set('view', value);
          setParams(next, { replace: true });
        }}
      />
      {view === 'runs' ? (
        <section aria-labelledby="review-runs">
          <h2 id="review-runs" className={shell.sectionTitle}>Runs</h2>
          <ReviewRunFilters />
          {runs.isPending ? <Skeleton variant="list" label="Loading review runs." /> : null}
          {runs.isError ? <EmptyState title="Review needs the review database."><p>Start the server once to create it.</p></EmptyState> : null}
          {runs.data && !rows.length ? <EmptyState title="No runs imported yet."><p>Run npm run review -- import or press Rescan.</p></EmptyState> : null}
          <div className={styles.stack}>
            {rows.map((run) => (
              <article key={run.runId} className={styles.card}>
                <h3>{run.slateDay ?? 'Saved run'} · {run.model ?? 'Model not recorded'}</h3>
                <p>{gradeLabel(run.gradeState)} · <ResultPill result={run.wins || run.losses ? 'win' : 'pending'} /> {run.wins}-{run.losses}-{run.pushes}</p>
                <p>{run.netUnits >= 0 ? '+' : ''}{run.netUnits.toFixed(1)}u · parlays {run.parlayWins}-{run.parlayLosses}</p>
                <Link to={`/review/runs/${run.runId}`}>Open review</Link>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <section aria-labelledby="playbook-title">
          <h2 id="playbook-title" className={shell.sectionTitle}>Playbook</h2>
          {lessons.isPending ? <Skeleton variant="list" label="Loading lessons." /> : null}
          <div className={styles.columns}>
            {(lessons.data?.lessons ?? []).map((lesson) => <LessonCard key={lesson.lessonId} lesson={lesson} />)}
          </div>
          {lessons.data && !lessons.data.lessons.length ? <EmptyState title="No lessons yet."><p>Track a tag from a run review.</p></EmptyState> : null}
          <Button variant="ghost" onClick={() => { void exportPlaybook(); }}>Export playbook</Button>
          {exportNote ? <p>{exportNote}</p> : null}
        </section>
      )}
    </section>
  );
}
