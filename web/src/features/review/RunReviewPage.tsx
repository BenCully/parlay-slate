import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, createReviewLesson, fetchReviewOutcomes, generateCritique, matchCandidates, matchLeg, resetLegOutcome, reviewRun, saveLegOutcome, saveRunNotes } from '../../app/api';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { TabBar } from '../../components/TabBar';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { OutcomeDialog } from './OutcomeDialog';
import { PostmortemPanel } from './PostmortemPanel';
import { ResultPill } from './ResultPill';
import styles from './review.module.css';
import type { ReviewRunDto } from '../../../../shared/review-contracts.js';

export function RunReviewPage() {
  const { runId = '' } = useParams();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['review', 'run', runId], queryFn: () => reviewRun(runId), retry: false });
  const [panel, setPanel] = useState<'legs' | 'parlays'>('legs');
  const [showShadow, setShowShadow] = useState(false);
  const [active, setActive] = useState<ReviewRunDto['legs'][number] | null>(null);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [live, setLive] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [events, setEvents] = useState<{ espnEventId: string; label: string }[]>([]);
  const [pickedEvent, setPickedEvent] = useState('');
  const fetch = useMutation({
    mutationFn: () => fetchReviewOutcomes(runId),
    onSuccess: async (result) => {
      setLive(`Settled ${result.settled} legs, ${result.stillPending} still pending, ${result.unmatched} need a manual match.`);
      await client.invalidateQueries({ queryKey: ['review'] });
      await client.invalidateQueries({ queryKey: ['analytics'] });
    },
  });
  const save = useMutation({
    mutationFn: (body: { legId: string; result: string; note: string }) => saveLegOutcome(body.legId, body),
    onMutate: async (body) => {
      await client.cancelQueries({ queryKey: ['review', 'run', runId] });
      const previous = client.getQueryData<ReviewRunDto>(['review', 'run', runId]);
      if (previous) {
        client.setQueryData<ReviewRunDto>(['review', 'run', runId], {
          ...previous,
          legs: previous.legs.map((leg) => leg.legId === body.legId ? { ...leg, result: body.result as ReviewRunDto['legs'][number]['result'], overrideNote: body.note, source: 'manual' } : leg),
        });
      }
      return { previous };
    },
    onError: (_error, _body, context) => {
      if (context?.previous) client.setQueryData(['review', 'run', runId], context.previous);
    },
    onSettled: async () => {
      setActive(null);
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
      await client.invalidateQueries({ queryKey: ['analytics'] });
    },
  });
  const critique = useMutation({
    mutationFn: (provider: 'template' | 'jev' | 'tail-jev') => generateCritique(runId, provider),
    onSuccess: async () => {
      setLive('Template critique is ready.');
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: (error) => {
      setLive(error instanceof ApiError ? error.message : 'That critique is not configured.');
    },
  });
  const notes = useMutation({
    mutationFn: (text: string) => saveRunNotes(runId, text),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
  });
  const reset = useMutation({
    mutationFn: (legId: string) => resetLegOutcome(legId),
    onSuccess: async () => {
      setActive(null);
      setLive('Reset to the automatic result.');
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: () => setLive('Not saved'),
  });
  const match = useMutation({
    mutationFn: (body: { legId: string; espnEventId: string }) => matchLeg(body.legId, body.espnEventId),
    onSuccess: async () => {
      setLive('Matched to the ESPN event.');
      setEvents([]);
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: () => setLive('Not saved'),
  });
  useEffect(() => {
    setNote(null);
    setActive(null);
    setLive('');
    setShowShadow(false);
    setPanel('legs');
    setEvents([]);
    notes.reset();
  }, [runId]);
  const lesson = useMutation({
    mutationFn: (body: { title: string; body: string; category: string }) => createReviewLesson({ ...body, targetArea: body.category === 'gate-proposal' ? 'gates' : 'none', runId, origin: 'human' }),
    onSuccess: async () => {
      setLive('Tracked as a lesson.');
      await client.invalidateQueries({ queryKey: ['review', 'lessons'] });
    },
  });

  if (query.isPending) return <Skeleton variant="list" label="Loading the run review." />;
  if (!query.data) return <EmptyState title="That run is not in the review index."><Link to="/review">All reviews</Link></EmptyState>;
  const data = query.data;
  const legs = data.legs.filter((leg) => showShadow || leg.action === 'take' || leg.action === 'lean');
  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <p><Link to="/review">All reviews</Link></p>
      <h1 className={shell.pageTitle}>{data.run.slateDay ?? 'Run'} · {data.run.model ?? 'Saved'}</h1>
      <p className={styles.help}>Favorite ≥ {Math.round(data.run.gates.favoriteMin * 100)}% · Rerank ≥ {data.run.gates.rerankMin.toFixed(2)}, top {data.run.gates.topK} · Verify ≥ {data.run.gates.verifyMin.toFixed(2)} · {data.run.gates.risk != null ? `Risk ${data.run.gates.risk}` : 'Pre-risk'}</p>
      <div className={styles.row}>
        <Button className={styles.tap} aria-busy={fetch.isPending} disabled={fetch.isPending} onClick={() => fetch.mutate()}>Fetch outcomes</Button>
        <Link to={`/runs/${runId}`}>Open slate</Link>
      </div>
      <p className={styles.live} role="status">{live}</p>
      <div className={styles.kpi}>
        <p>Picks {data.run.wins}-{data.run.losses} · Shadow {data.run.shadowWins}-{data.run.shadowLosses}</p>
        <p>{data.run.pushes} push · {data.run.voids} void · {data.run.pending} pending</p>
        <p>Units {data.run.netUnits >= 0 ? '+' : ''}{data.run.netUnits.toFixed(1)}u</p>
        <p>Parlays {data.run.parlayWins}-{data.run.parlayLosses}</p>
      </div>
      <div className={styles.layout}>
        <div>
          <TabBar label="Run sections" variant="segment" value={panel} options={[{ value: 'legs', label: 'Legs' }, { value: 'parlays', label: 'Parlays' }]} onChange={(value) => setPanel(value as 'legs' | 'parlays')} />
          {panel === 'legs' ? (
            <>
              <label className={styles.field}><input type="checkbox" checked={showShadow} onChange={(event) => setShowShadow(event.target.checked)} /> Show passes and dropped</label>
              <table className={styles.table}>
                <thead><tr><th>Pick</th><th>Market</th><th>Price</th><th>Result</th><th></th></tr></thead>
                <tbody>
                  {legs.map((leg) => (
                    <tr key={leg.legId}>
                      <td>{leg.team}</td>
                      <td>{leg.market}</td>
                      <td>{leg.americanPrice ?? '—'}</td>
                      <td><ResultPill result={leg.result} /></td>
                      <td><Button variant="ghost" className={styles.tap} onClick={(event) => { setTrigger(event.currentTarget); setActive(leg); setEvents([]); }}>Set result</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className={styles.cards}>
                {legs.map((leg) => (
                  <article key={leg.legId} className={styles.leg}>
                    <div className={styles.row}><strong>{leg.team}</strong><ResultPill result={leg.result} /></div>
                    <p>{leg.market} · {leg.americanPrice ?? 'No price'}</p>
                    <p>{leg.slip}</p>
                    <Button variant="ghost" className={styles.tap} onClick={(event) => { setTrigger(event.currentTarget); setActive(leg); setEvents([]); }}>Set result for {leg.team}</Button>
                    {!leg.espnEventId && leg.result === 'pending' ? <Button variant="ghost" className={styles.tap} onClick={() => { void matchCandidates(leg.legId).then((body) => { setActive(leg); setEvents(body.events); }).catch(() => setLive('Not saved')); }}>Match to ESPN event</Button> : null}
                  </article>
                ))}
              </div>
            </>
          ) : (
            <div className={styles.stack}>
              {data.parlays.map((parlay) => (
                <article key={parlay.parlayId} className={styles.card}>
                  <div className={styles.row}><h3>Parlay</h3><ResultPill result={parlay.result} /></div>
                  <ul>{parlay.legs.map((leg, index) => <li key={`${leg.team}-${index}`}>{leg.team} <ResultPill result={leg.result} /></li>)}</ul>
                  <p>{parlay.netUnits >= 0 ? '+' : ''}{parlay.netUnits.toFixed(1)}u {parlay.nearMiss ? '· Near miss' : ''}</p>
                </article>
              ))}
            </div>
          )}
        </div>
        <PostmortemPanel
          layerA={data.layerA}
          critiques={data.critiques}
          busy={critique.isPending}
          message=""
          onGenerate={(provider) => critique.mutate(provider)}
          onTrack={(title, body, category) => lesson.mutate({ title, body, category })}
        />
      </div>
      {events.length && active ? (
        <label className={styles.field}>ESPN event
          <select aria-label="ESPN event" value={pickedEvent} onChange={(event) => setPickedEvent(event.target.value)}>
            <option value="">Choose a cached event</option>
            {events.map((event) => <option key={event.espnEventId} value={event.espnEventId}>{event.label}</option>)}
          </select>
          <Button variant="ghost" disabled={!pickedEvent} onClick={() => { if (active && pickedEvent) match.mutate({ legId: active.legId, espnEventId: pickedEvent }); }}>Save match</Button>
        </label>
      ) : null}
      <label className={styles.field}>Your notes
        <textarea className={styles.note} value={note ?? data.notes} onChange={(event) => setNote(event.target.value)} onBlur={() => {
          const next = note ?? data.notes;
          if (next !== data.notes) notes.mutate(next);
        }} />
      </label>
      {notes.isSuccess || notes.isError ? <p role="status">{notes.isSuccess ? 'Saved' : 'Not saved'}</p> : null}
      <OutcomeDialog
        key={active?.legId ?? 'closed'}
        open={active != null}
        team={active?.team ?? ''}
        autoResult={active?.autoResult ?? null}
        returnFocus={trigger}
        onClose={() => setActive(null)}
        onSave={(result, text) => { if (active) save.mutate({ legId: active.legId, result, note: text }); }}
        onReset={active ? () => reset.mutate(active.legId) : undefined}
      />
    </section>
  );
}
