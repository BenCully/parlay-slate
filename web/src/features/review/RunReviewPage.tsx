import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatAmerican } from '../../../../shared/parlay-math.js';
import { ApiError, createReviewLesson, fetchReviewOutcomes, generateCritique, matchCandidates, matchLeg, patchPostmortem, resetLegOutcome, reviewRun, saveLegOutcome, saveRunNotes } from '../../app/api';
import { Badge } from '../../components/Badge';
import { Button, ButtonLink } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import { TabBar } from '../../components/TabBar';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { OutcomeDialog } from './OutcomeDialog';
import { PostmortemPanel, type PostmortemPatch } from './PostmortemPanel';
import { ResultPill } from './ResultPill';
import { tagLabel } from './tag-labels';
import styles from './review.module.css';
import type { ReviewRunDto } from '../../../../shared/review-contracts.js';

type Leg = ReviewRunDto['legs'][number];
type Parlay = ReviewRunDto['parlays'][number];

function pctText(value: number) {
  return `${Math.round(value * 100)}%`;
}

function gatesLine(gates: ReviewRunDto['run']['gates'] | null | undefined) {
  const segments: string[] = [];
  if (gates?.favoriteMin != null) segments.push(`Favorite ≥ ${pctText(gates.favoriteMin)}`);
  if (gates?.rerankMin != null) segments.push(`Rerank ≥ ${gates.rerankMin.toFixed(2)}${gates.topK != null ? `, top ${gates.topK}` : ''}`);
  if (gates?.verifyMin != null) segments.push(`Verify ≥ ${gates.verifyMin.toFixed(2)}`);
  if (gates?.risk != null) segments.push(`Risk ${gates.risk}`);
  else if (gates != null) segments.push('Pre-risk');
  return segments.join(' · ');
}

function fairText(leg: Leg) {
  const segments: string[] = [];
  if (leg.fairProb != null) segments.push(`Fair ${pctText(leg.fairProb)}`);
  if (leg.impliedProb != null) segments.push(`Implied ${pctText(leg.impliedProb)}`);
  return segments.length ? segments.join(' · ') : '—';
}

function actualText(leg: Leg) {
  if (leg.actualText) return leg.actualText;
  if (leg.actualValue != null) return `Actual ${leg.actualValue}${leg.line != null ? ` vs ${leg.line}` : ''}`;
  return '—';
}

const ACTION_BADGES: Record<string, { label: string; tone: 'take' | 'lean' | 'pass' | 'call' | 'neutral' }> = {
  take: { label: 'Take', tone: 'take' },
  lean: { label: 'Lean', tone: 'lean' },
  pass: { label: 'Pass', tone: 'pass' },
  dropped: { label: 'Dropped', tone: 'pass' },
  'no-call': { label: 'No call', tone: 'call' },
  'no-line': { label: 'No call', tone: 'call' },
};

function actionBadge(leg: Leg) {
  return ACTION_BADGES[leg.action] ?? { label: leg.action, tone: 'neutral' as const };
}

function legSummary(leg: Leg) {
  const lead = leg.player ?? leg.team;
  const head = leg.line != null ? `${lead} — ${leg.line}` : lead;
  const matchup = leg.opponent ? `${leg.team} vs ${leg.opponent}` : leg.team;
  const price = leg.americanPrice == null ? '' : formatAmerican(leg.americanPrice);
  return [head, leg.market, matchup, price].filter(Boolean).join(' · ');
}

function bustingTeam(parlay: Parlay, legs: Leg[]) {
  if (!parlay.bustingLegId) return null;
  const inParlay = parlay.legs.find((leg) => leg.legId === parlay.bustingLegId);
  if (inParlay) return inParlay.team;
  const inRun = legs.find((leg) => leg.legId === parlay.bustingLegId);
  return inRun ? (inRun.player ?? inRun.team) : null;
}

export function RunReviewPage() {
  const { runId = '' } = useParams();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['review', 'run', runId], queryFn: () => reviewRun(runId), retry: false });
  const [panel, setPanel] = useState<'legs' | 'parlays'>('legs');
  const [showShadow, setShowShadow] = useState(false);
  const [dialogLeg, setDialogLeg] = useState<Leg | null>(null);
  const [matchLegId, setMatchLegId] = useState<string | null>(null);
  const [matchEvents, setMatchEvents] = useState<{ espnEventId: string; label: string }[]>([]);
  const [matchChecked, setMatchChecked] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [live, setLive] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [pickedEvent, setPickedEvent] = useState('');

  useEffect(() => {
    setPickedEvent('');
  }, [matchLegId]);
  const fetch = useMutation({
    mutationFn: () => fetchReviewOutcomes(runId),
    onSuccess: async (result) => {
      setLive(`Settled ${result.settled} legs, ${result.stillPending} still pending, ${result.unmatched} need a manual match.`);
      await client.invalidateQueries({ queryKey: ['review'] });
      await client.invalidateQueries({ queryKey: ['analytics'] });
    },
  });
  const save = useMutation({
    mutationFn: (body: { legId: string; result: string; note: string }) => saveLegOutcome(body.legId, { result: body.result, note: body.note }),
    onSuccess: () => {
      setSaveError(null);
      setDialogLeg(null);
    },
    onMutate: async (body) => {
      setSaveError(null);
      await client.cancelQueries({ queryKey: ['review', 'run', runId] });
      const previous = client.getQueryData<ReviewRunDto>(['review', 'run', runId]);
      if (previous) {
        client.setQueryData<ReviewRunDto>(['review', 'run', runId], {
          ...previous,
          legs: previous.legs.map((leg) => leg.legId === body.legId ? { ...leg, result: body.result as Leg['result'], overrideNote: body.note, source: 'manual' } : leg),
        });
      }
      return { previous };
    },
    onError: (error, _body, context) => {
      if (context?.previous) client.setQueryData(['review', 'run', runId], context.previous);
      const reason = error instanceof ApiError ? error.message.replace(/\.+$/, '').trim() : '';
      setSaveError(`Result not saved — ${reason || 'something went wrong'}. Try again.`);
      setLive('Result not saved.');
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
      await client.invalidateQueries({ queryKey: ['analytics'] });
    },
  });
  const critique = useMutation({
    mutationFn: (provider: 'template' | 'jev' | 'tail-jev') => generateCritique(runId, provider),
    onSuccess: async (_data, provider) => {
      setLive(provider === 'template' ? 'Template critique is ready.' : provider === 'jev' ? 'Jev critique is ready.' : 'Tail-Jev critique is ready.');
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: (error) => {
      setLive(error instanceof ApiError ? error.message : 'That critique is not configured.');
    },
  });
  const reviewPatch = useMutation({
    mutationFn: (body: { id: string; patch: PostmortemPatch }) => patchPostmortem(body.id, body.patch),
    onSuccess: async () => {
      setLive('Review saved.');
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: () => setLive('Not saved'),
  });
  const noteSaving = useRef(false);
  const notes = useMutation({
    mutationFn: (text: string) => saveRunNotes(runId, text),
    onSuccess: async (_data, text) => {
      setSavedNote(text);
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onSettled: () => {
      noteSaving.current = false;
    },
  });
  const reset = useMutation({
    mutationFn: (legId: string) => resetLegOutcome(legId),
    onSuccess: async () => {
      setSaveError(null);
      setDialogLeg(null);
      setLive('Reset to the automatic result.');
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: () => setLive('Not saved'),
  });
  const match = useMutation({
    mutationFn: (body: { legId: string; espnEventId: string }) => matchLeg(body.legId, body.espnEventId),
    onSuccess: async () => {
      setLive('Matched to the ESPN event.');
      setMatchEvents([]);
      setMatchChecked(false);
      setMatchLegId(null);
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: () => setLive('Not saved'),
  });
  useEffect(() => {
    setNote(null);
    setSavedNote(null);
    setDialogLeg(null);
    setMatchLegId(null);
    setMatchEvents([]);
    setMatchChecked(false);
    setSaveError(null);
    setPickedEvent('');
    setLive('');
    setShowShadow(false);
    setPanel('legs');
    noteSaving.current = false;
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
  if (query.isError) return <StateView kind="error" title="That run could not be read." action={<Button variant="ghost" onClick={() => void query.refetch()}>Try again</Button>} />;
  if (!query.data) return <StateView kind="empty" title="That run is not in the review index." action={<ButtonLink to="/review" variant="ghost">All reviews</ButtonLink>} />;
  const data = query.data;
  const legs = data.legs.filter((leg) => showShadow || leg.action === 'take' || leg.action === 'lean');
  const bustingIds = new Set(data.parlays.flatMap((parlay) => parlay.bustingLegId ? [parlay.bustingLegId] : []));
  const gates = gatesLine(data.run.gates);
  const savedText = savedNote ?? data.notes;
  const currentNote = note ?? data.notes;
  function saveNoteText(next: string) {
    // Blur fires before a click on Save note, so the in-flight guard keeps
    // the same save from running twice; savedText blocks later repeats.
    if (noteSaving.current || next === savedText) return;
    noteSaving.current = true;
    notes.mutate(next);
  }
  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <p><Link to="/review">All reviews</Link></p>
      <h1 className={shell.pageTitle}>{data.run.slateDay ?? 'Run'} · {data.run.model ?? 'Saved'}</h1>
      {gates ? <p className={styles.help}>{gates}</p> : null}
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
      <p className={styles.help}>Shadow = gradeable legs that were not takes (leans, passes, dropped), graded as if bet.</p>
      <div className={styles.layout}>
        <div>
          <TabBar label="Run sections" variant="segment" value={panel} options={[{ value: 'legs', label: 'Legs' }, { value: 'parlays', label: 'Parlays' }]} onChange={(value) => setPanel(value as 'legs' | 'parlays')} />
          {panel === 'legs' ? (
            <>
              <label className={styles.field}><input type="checkbox" checked={showShadow} onChange={(event) => setShowShadow(event.target.checked)} /> Show passes and dropped</label>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Pick</th>
                      <th scope="col">Line</th>
                      <th scope="col">Market</th>
                      <th scope="col">Price</th>
                      <th scope="col">Fair vs Implied</th>
                      <th scope="col">Result</th>
                      <th scope="col">Actual</th>
                      <th scope="col">Tags</th>
                      <th scope="col"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {legs.map((leg) => {
                      const busting = bustingIds.has(leg.legId);
                      const badge = actionBadge(leg);
                      const isMatchLeg = matchLegId === leg.legId;
                      return (
                        <Fragment key={leg.legId}>
                          <tr className={busting ? styles.busting : undefined}>
                            <td data-label="Pick" className={styles.pickCell}>
                              <strong>{leg.player ?? leg.team}</strong>
                              {leg.player ? <div className={styles.sub}>{leg.team}</div> : null}
                              <div className={styles.sub}>
                                <span className={styles.chips}>
                                  <Badge tone={badge.tone}>{badge.label}</Badge>
                                  {busting ? <Badge tone="call">Busting leg</Badge> : null}
                                </span>
                              </div>
                            </td>
                            <td data-label="Line">{leg.line ?? '—'}</td>
                            <td data-label="Market">{leg.market}</td>
                            <td data-label="Price">{leg.americanPrice == null ? '—' : formatAmerican(leg.americanPrice) || '—'}</td>
                            <td data-label="Fair vs Implied">{fairText(leg)}</td>
                            <td data-label="Result"><ResultPill result={leg.result} /></td>
                            <td data-label="Actual">{actualText(leg)}</td>
                            <td data-label="Tags">
                              <span className={styles.chips}>
                                {leg.tags.map((tag) => <Badge key={tag} tone="neutral">{tagLabel(tag)}</Badge>)}
                              </span>
                            </td>
                            <td data-label="Actions">
                              <span className={styles.chips}>
                                <Button variant="ghost" className={styles.tap} onClick={(event) => { setTrigger(event.currentTarget); setSaveError(null); setDialogLeg(leg); }}>Set result</Button>
                                {!leg.espnEventId && leg.result === 'pending' ? (
                                  <Button
                                    variant="ghost"
                                    className={styles.tap}
                                    onClick={() => {
                                      setMatchLegId(leg.legId);
                                      setMatchEvents([]);
                                      setMatchChecked(false);
                                      setPickedEvent('');
                                      void matchCandidates(leg.legId)
                                        .then((body) => { setMatchEvents(body.events); setMatchChecked(true); })
                                        .catch(() => { setMatchLegId(null); setMatchEvents([]); setMatchChecked(false); setLive('Not saved'); });
                                    }}
                                  >
                                    Match to ESPN event
                                  </Button>
                                ) : null}
                              </span>
                            </td>
                          </tr>
                          {isMatchLeg ? (
                            <tr>
                              <td colSpan={9} data-label="ESPN event">
                                <div className={styles.matchPicker}>
                                  <strong>{leg.player ?? leg.team}</strong>
                                  {matchChecked && matchEvents.length === 0 ? (
                                    <p className={styles.help}>No cached ESPN event matches this leg yet — fetch outcomes first, or set the result manually.</p>
                                  ) : matchEvents.length ? (
                                    <>
                                      <label className={styles.field}>ESPN event
                                        <select aria-label="ESPN event" value={pickedEvent} onChange={(event) => setPickedEvent(event.target.value)}>
                                          <option value="">Choose a cached event</option>
                                          {matchEvents.map((event) => <option key={event.espnEventId} value={event.espnEventId}>{event.label}</option>)}
                                        </select>
                                      </label>
                                      <Button variant="ghost" disabled={!pickedEvent} onClick={() => { if (pickedEvent) match.mutate({ legId: leg.legId, espnEventId: pickedEvent }); }}>Save match</Button>
                                    </>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className={styles.stack}>
              {data.parlays.map((parlay) => {
                const price = formatAmerican(parlay.settledAmerican ?? parlay.combinedAmerican);
                const busting = bustingTeam(parlay, data.legs);
                return (
                  <article key={parlay.parlayId} className={styles.card}>
                    <div className={styles.row}><h3>Parlay</h3><ResultPill result={parlay.result} /></div>
                    <ul>{parlay.legs.map((leg, index) => <li key={`${leg.team}-${index}`}>{leg.team} <ResultPill result={leg.result} /></li>)}</ul>
                    <p>{price ? `${price} · ` : ''}{parlay.netUnits >= 0 ? '+' : ''}{parlay.netUnits.toFixed(1)}u {parlay.nearMiss ? '· Near miss' : ''}</p>
                    <p>Legs {parlay.legsWon}W · {parlay.legsLost}L · {parlay.legsPushed}P · {parlay.legsVoid}V</p>
                    {busting ? <p>Busting leg: {busting}</p> : null}
                  </article>
                );
              })}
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
          onSaveReview={(id, patch) => reviewPatch.mutate({ id, patch })}
          saveBusy={reviewPatch.isPending}
        />
      </div>
      <label className={styles.field}>Your notes
        <textarea className={styles.note} value={currentNote} onChange={(event) => setNote(event.target.value)} onBlur={(event) => saveNoteText(event.currentTarget.value)} />
      </label>
      <div className={styles.row}>
        <Button variant="ghost" disabled={notes.isPending || currentNote === savedText} onClick={() => saveNoteText(currentNote)}>Save note</Button>
      </div>
      {notes.isSuccess || notes.isError ? <p role="status">{notes.isSuccess ? 'Saved' : 'Not saved'}</p> : null}
      <OutcomeDialog
        key={dialogLeg?.legId ?? 'closed'}
        open={dialogLeg != null}
        team={dialogLeg?.team ?? ''}
        summary={dialogLeg ? legSummary(dialogLeg) : undefined}
        autoResult={dialogLeg?.autoResult ?? null}
        error={saveError}
        returnFocus={trigger}
        onClose={() => { setDialogLeg(null); setSaveError(null); }}
        onSave={(result, text) => { if (dialogLeg) save.mutate({ legId: dialogLeg.legId, result, note: text }); }}
        onReset={dialogLeg && dialogLeg.autoResult && ['win', 'loss', 'push', 'void'].includes(dialogLeg.autoResult) ? () => reset.mutate(dialogLeg.legId) : undefined}
      />
    </section>
  );
}
