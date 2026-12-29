import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, lazy, Suspense, useEffect, useRef, useState, ViewTransition } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatAmerican } from '../../../../shared/parlay-math.js';
import type { ReviewRunDto } from '../../../../shared/review-contracts.js';
import {
  ApiError,
  createReviewLesson,
  fetchReviewOutcomes,
  generateCritique,
  matchCandidates,
  matchLeg,
  patchPostmortem,
  resetLegOutcome,
  reviewRun,
  saveLegOutcome,
  saveRunNotes,
} from '../../app/api';
import { Badge, ResultBadge } from '../../components/Badge';
import { Button, ButtonLink } from '../../components/Button';
import { Field, fieldControlClass } from '../../components/Field';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import { TabBar } from '../../components/TabBar';
import shell from '../../styles/ui.module.css';
import { modelLabel } from '../analytics/analytics-format';
import { actionClass, printedAction } from '../format';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { OutcomeDialog } from './OutcomeDialog';
import type { PostmortemPatch } from './PostmortemPanel';
import { critiqueErrorText } from './tag-labels';

// PERF-02: the postmortem panel is its own chunk (the review gzip budget
// anticipated this split); it loads after the leg table, not with it.
const PostmortemPanel = lazy(() => import('./PostmortemPanel').then((mod) => ({ default: mod.PostmortemPanel })));

import styles from './review.module.css';
import { tagLabel } from './tag-labels';

type Leg = ReviewRunDto['legs'][number];
type Parlay = ReviewRunDto['parlays'][number];

function pctText(value: number) {
  return `${Math.round(value * 100)}%`;
}

function gradeLabel(state: string) {
  if (state === 'graded') return 'Graded';
  if (state === 'partial') return 'Partial';
  if (state === 'not-gradeable') return 'Not gradeable (legacy)';
  return 'Ungraded';
}

function gatesLine(gates: ReviewRunDto['run']['gates'] | null | undefined) {
  if (gates == null) return '';
  const recorded: string[] = [];
  if (gates.favoriteMin != null) recorded.push(`Favorite ≥ ${pctText(gates.favoriteMin)}`);
  if (gates.rerankMin != null)
    recorded.push(`Rerank ≥ ${pctText(gates.rerankMin)}${gates.topK != null ? ` (top ${gates.topK})` : ''}`);
  if (gates.verifyMin != null) recorded.push(`Verify ≥ ${pctText(gates.verifyMin)}`);
  const riskText =
    gates.risk != null ? `Risk ${gates.risk}` : 'Risk level not recorded — older run, old defaults apply';
  const head = recorded.length ? `Recorded gates: ${recorded.join(' · ')}` : 'Recorded gates';
  return `${head} · ${riskText}`;
}

function clvText(leg: Leg) {
  if (leg.clvPct == null || !Number.isFinite(leg.clvPct)) return 'CLV not available';
  const digits = Math.abs(leg.clvPct).toFixed(1);
  if (leg.clvPct > 0) return `CLV +${digits}% (beat the close)`;
  if (leg.clvPct < 0) return `CLV \u2212${digits}%`;
  return 'CLV 0.0%';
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
  // Legacy stored words (Ready, Review, ...) follow printedAction/actionClass.
  return ACTION_BADGES[leg.action] ?? { label: printedAction(leg.action), tone: actionClass(leg.action) };
}

function legSummary(leg: Leg) {
  const matchup = leg.opponent ? `${leg.team} vs ${leg.opponent}` : leg.team;
  const head = leg.player ? `${leg.player}${leg.line != null ? ` — ${leg.line}` : ''}` : matchup;
  const price = leg.americanPrice == null ? '' : formatAmerican(leg.americanPrice);
  return [head, leg.market, leg.player ? matchup : null, price].filter(Boolean).join(' · ');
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
  const query = useQuery({
    queryKey: ['review', 'run', runId],
    queryFn: () => reviewRun(runId),
    retry: false,
  });
  const [panel, setPanel] = useState<'legs' | 'parlays'>('legs');
  const [showShadow, setShowShadow] = useState(false);
  const [dialogLeg, setDialogLeg] = useState<Leg | null>(null);
  const [matchLegId, setMatchLegId] = useState<string | null>(null);
  const [matchEvents, setMatchEvents] = useState<{ espnEventId: string; label: string }[]>([]);
  const [matchChecked, setMatchChecked] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const matchRequest = useRef(0);
  const currentRunId = useRef(runId);
  currentRunId.current = runId;
  const originRunId = useRef('');
  const fromCurrentRun = () => originRunId.current === currentRunId.current;
  function clearMatch() {
    matchRequest.current += 1;
    setMatchLegId(null);
    setMatchEvents([]);
    setMatchChecked(false);
    setMatchError(null);
    setPickedEvent('');
  }
  const [saveError, setSaveError] = useState<string | null>(null);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [live, setLive] = useState('');
  // Critique feedback renders inside the postmortem panel only (REVIEW-13);
  // the page live region keeps every other action's status.
  const [panelMessage, setPanelMessage] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [pickedEvent, setPickedEvent] = useState('');

  // biome-ignore lint/correctness/useExhaustiveDependencies: matchLegId is the reset trigger when the matched leg changes
  useEffect(() => {
    setPickedEvent('');
  }, [matchLegId]);
  const fetch = useMutation({
    mutationFn: () => fetchReviewOutcomes(runId),
    onSuccess: async (result) => {
      if (!fromCurrentRun()) return;
      clearMatch();
      setLive(
        `Settled ${result.settled} legs, ${result.stillPending} still pending, ${result.unmatched} need a manual match.`,
      );
      await client.invalidateQueries({ queryKey: ['review'] });
      await client.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: () => {
      if (!fromCurrentRun()) return;
      setLive('');
    },
  });
  const save = useMutation({
    mutationFn: (body: { legId: string; result: string; note: string }) =>
      saveLegOutcome(body.legId, { result: body.result, note: body.note }),
    onSuccess: () => {
      if (!fromCurrentRun()) return;
      setSaveError(null);
      setDialogLeg(null);
      clearMatch();
    },
    onMutate: async (body) => {
      setSaveError(null);
      await client.cancelQueries({ queryKey: ['review', 'run', runId] });
      const previous = client.getQueryData<ReviewRunDto>(['review', 'run', runId]);
      if (previous) {
        client.setQueryData<ReviewRunDto>(['review', 'run', runId], {
          ...previous,
          legs: previous.legs.map((leg) =>
            leg.legId === body.legId
              ? {
                  ...leg,
                  result: body.result as Leg['result'],
                  overrideNote: body.note,
                  source: 'manual',
                }
              : leg,
          ),
        });
      }
      return { previous };
    },
    onError: (error, _body, context) => {
      if (context?.previous) client.setQueryData(['review', 'run', runId], context.previous);
      if (!fromCurrentRun()) return;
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
      setPanelMessage(
        provider === 'template'
          ? 'Template critique is ready.'
          : provider === 'jev'
            ? 'Jev critique is ready.'
            : 'Tail-Jev critique is ready.',
      );
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: (error) => {
      setPanelMessage(critiqueErrorText(error));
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
      if (!fromCurrentRun()) return;
      setSaveError(null);
      setDialogLeg(null);
      clearMatch();
      setLive('Reset to the automatic result.');
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: (error) => {
      if (!fromCurrentRun()) return;
      const reason = error instanceof ApiError ? error.message.replace(/\.+$/, '').trim() : '';
      setSaveError(`Automatic result not restored — ${reason || 'something went wrong'}. Try again.`);
      setLive('Result not saved.');
    },
  });
  const match = useMutation({
    mutationFn: (body: { legId: string; espnEventId: string }) => matchLeg(body.legId, body.espnEventId),
    onSuccess: async () => {
      if (!fromCurrentRun()) return;
      setLive('Matched to the ESPN event.');
      clearMatch();
      await client.invalidateQueries({ queryKey: ['review', 'run', runId] });
    },
    onError: () => {
      if (fromCurrentRun()) setLive('Not saved');
    },
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: runId is the reset trigger; clearMatch/notes.reset are stable actions read at switch time
  useEffect(() => {
    setNote(null);
    setSavedNote(null);
    setDialogLeg(null);
    clearMatch();
    setSaveError(null);
    setPickedEvent('');
    setLive('');
    setShowShadow(false);
    setPanel('legs');
    noteSaving.current = false;
    notes.reset();
  }, [runId]);
  const lesson = useMutation({
    mutationFn: (body: { title: string; body: string; category: string }) =>
      createReviewLesson({
        ...body,
        targetArea: body.category === 'gate-proposal' ? 'gates' : 'none',
        runId,
        origin: 'human',
      }),
    onSuccess: async () => {
      setLive('Tracked as a lesson.');
      await client.invalidateQueries({ queryKey: ['review', 'lessons'] });
    },
  });

  if (query.isPending) {
    return (
      <section className={styles.page}>
        <ResultsSwitch />
        <p>
          <Link className={styles.pageLink} to="/review">
            All reviews
          </Link>
        </p>
        <Skeleton label="Loading the run review." />
      </section>
    );
  }
  if (query.isError)
    return (
      <StateView
        kind="error"
        title="That run could not be read."
        action={
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      />
    );
  if (!query.data)
    return (
      <StateView
        kind="empty"
        title="That run is not in the review index."
        action={
          <ButtonLink to="/review" variant="ghost">
            All reviews
          </ButtonLink>
        }
      />
    );
  const data = query.data;
  const legs = data.legs.filter((leg) => showShadow || leg.action === 'take' || leg.action === 'lean');
  const bustingIds = new Set(data.parlays.flatMap((parlay) => (parlay.bustingLegId ? [parlay.bustingLegId] : [])));
  const gates = gatesLine(data.run.gates);
  const needMatch = data.legs.filter(
    (leg) => leg.action === 'take' && leg.result === 'pending' && !leg.espnEventId,
  ).length;
  const flipWins = data.run.flipWins ?? 0;
  const flipLosses = data.run.flipLosses ?? 0;
  const flipNetUnits = data.run.flipNetUnits ?? 0;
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
      <p>
        <Link className={styles.pageLink} to="/review">
          All reviews
        </Link>
      </p>
      <h1 className={shell.pageTitle}>
        {data.run.slateDay ?? 'Run'} · {modelLabel(data.run.model ?? 'Saved')}
      </h1>
      {gates ? <p className={styles.help}>{gates}</p> : null}
      <div className={styles.row}>
        <Button
          className={styles.tap}
          aria-busy={fetch.isPending}
          disabled={fetch.isPending}
          onClick={() => {
            originRunId.current = runId;
            fetch.mutate();
          }}
        >
          Fetch outcomes
        </Button>
        <Link className={styles.pageLink} to={`/runs/${runId}`}>
          Open slate
        </Link>
      </div>
      <p className={styles.live} role="status">
        {live}
      </p>
      {fetch.isError ? (
        <p className={styles.error} role="alert">
          {fetch.error instanceof ApiError ? fetch.error.message : 'Fetch outcomes could not be completed.'}
        </p>
      ) : null}
      <div className={styles.kpi}>
        <div className={styles.kpiStat}>
          <span className={styles.kpiLabel}>Grade state</span>{' '}
          <span className={styles.kpiValue}>{gradeLabel(data.run.gradeState)}</span>
        </div>
        <div className={styles.kpiStat}>
          <span className={styles.kpiLabel}>Taken</span>{' '}
          <span className={styles.kpiValue}>
            {data.run.wins}W–{data.run.losses}L
          </span>
          <div className={styles.sub}>
            {data.run.pushes} push · {data.run.voids} void
          </div>
        </div>
        {flipWins + flipLosses > 0 ? (
          <div className={styles.kpiStat}>
            <span className={styles.kpiLabel}>Flip (derived)</span>{' '}
            <span className={styles.kpiValue}>
              {flipWins}W–{flipLosses}L
            </span>
            <div className={styles.sub}>
              {flipNetUnits >= 0 ? '+' : ''}
              {flipNetUnits.toFixed(1)} units
            </div>
          </div>
        ) : null}
        <div className={styles.kpiStat}>
          <span className={styles.kpiLabel}>Shadow</span>{' '}
          <span className={styles.kpiValue}>
            {data.run.shadowWins}W–{data.run.shadowLosses}L
          </span>
          <div className={styles.sub}>
            Shadow: leans, passes and dropped legs, graded as if bet — kept separate from taken bets.
          </div>
        </div>
        <div className={styles.kpiStat}>
          <span className={styles.kpiLabel}>Units</span>{' '}
          <span className={styles.kpiValue}>
            {data.run.netUnits >= 0 ? '+' : ''}
            {data.run.netUnits.toFixed(1)} units
          </span>
        </div>
        <div className={styles.kpiStat}>
          <span className={styles.kpiLabel}>Parlays</span>{' '}
          <span className={styles.kpiValue}>
            {data.run.parlayWins}W–{data.run.parlayLosses}L
          </span>
        </div>
        <div className={styles.kpiStat}>
          <span className={styles.kpiLabel}>Pending</span> <span className={styles.kpiValue}>{data.run.pending}</span>
          {needMatch > 0 ? <div className={styles.sub}>{needMatch} need a match</div> : null}
        </div>
      </div>
      <div className={styles.layout}>
        <div>
          <TabBar
            label="Run sections"
            variant="segment"
            value={panel}
            options={[
              { value: 'legs', label: 'Legs' },
              { value: 'parlays', label: 'Parlays' },
            ]}
            onChange={(value) => setPanel(value as 'legs' | 'parlays')}
          />
          {panel === 'legs' ? (
            <>
              <label className={`${styles.field} ${styles.shadowToggle}`}>
                <input type="checkbox" checked={showShadow} onChange={(event) => setShowShadow(event.target.checked)} />{' '}
                Show passes and dropped legs
              </label>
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
                      <th scope="col">
                        <span className={styles.srOnly}>Actions</span>
                      </th>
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
                              <div className={styles.sub}>{clvText(leg)}</div>
                              <div className={styles.sub}>
                                <span className={styles.chips}>
                                  {badge.label ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
                                  {leg.derivedFrom === 'spread-flip' ? (
                                    <Badge tone="neutral">Derived flip</Badge>
                                  ) : null}
                                  {busting ? <Badge tone="call">Busting leg</Badge> : null}
                                </span>
                              </div>
                            </td>
                            <td data-label="Line">{leg.line ?? '—'}</td>
                            <td data-label="Market">{leg.market}</td>
                            <td data-label="Price">
                              {leg.americanPrice == null ? '—' : formatAmerican(leg.americanPrice) || '—'}
                            </td>
                            <td data-label="Fair vs Implied">{fairText(leg)}</td>
                            <td data-label="Result">
                              <ResultBadge result={leg.result} />
                            </td>
                            <td data-label="Actual">{actualText(leg)}</td>
                            <td data-label="Tags">
                              <span className={styles.chips}>
                                {leg.tags.map((tag) => (
                                  <Badge key={tag} tone="neutral">
                                    {tagLabel(tag)}
                                  </Badge>
                                ))}
                              </span>
                            </td>
                            <td data-label="Actions">
                              <span className={styles.chips}>
                                <Button
                                  variant="ghost"
                                  className={styles.tap}
                                  onClick={(event) => {
                                    setTrigger(event.currentTarget);
                                    setSaveError(null);
                                    setDialogLeg(leg);
                                  }}
                                >
                                  Set result
                                </Button>
                                {!leg.espnEventId && leg.result === 'pending' ? (
                                  <Button
                                    variant="ghost"
                                    className={styles.tap}
                                    onClick={() => {
                                      // Token per click (and per run, via clearMatch):
                                      // a slower earlier request must never overwrite
                                      // the picker now anchored to another leg.
                                      matchRequest.current += 1;
                                      const token = matchRequest.current;
                                      setMatchLegId(leg.legId);
                                      setMatchEvents([]);
                                      setMatchChecked(false);
                                      setMatchError(null);
                                      setPickedEvent('');
                                      void matchCandidates(leg.legId)
                                        .then((body) => {
                                          if (token !== matchRequest.current) return;
                                          setMatchEvents(body.events);
                                          setMatchChecked(true);
                                        })
                                        .catch(() => {
                                          if (token !== matchRequest.current) return;
                                          setMatchChecked(true);
                                          setMatchError(
                                            'Couldn\u2019t load cached ESPN events. Fetch outcomes first, or set the result manually.',
                                          );
                                        });
                                    }}
                                  >
                                    Match to ESPN event
                                  </Button>
                                ) : null}
                              </span>
                            </td>
                          </tr>
                          {isMatchLeg && !leg.espnEventId && leg.result === 'pending' ? (
                            <tr>
                              <td colSpan={9} data-label="ESPN event">
                                <div className={styles.matchPicker}>
                                  <strong>{leg.player ?? leg.team}</strong>
                                  {matchError ? (
                                    <p role="alert" className={styles.error}>
                                      {matchError}
                                    </p>
                                  ) : !matchChecked ? (
                                    <p role="status" className={styles.help}>
                                      Checking cached ESPN events…
                                    </p>
                                  ) : matchEvents.length === 0 ? (
                                    <p role="status" className={styles.help}>
                                      No cached ESPN event matches this leg yet — fetch outcomes first, or set the
                                      result manually.
                                    </p>
                                  ) : (
                                    <>
                                      <label className={styles.field}>
                                        ESPN event
                                        <select
                                          aria-label="ESPN event"
                                          value={pickedEvent}
                                          onChange={(event) => setPickedEvent(event.target.value)}
                                        >
                                          <option value="">Choose a cached event</option>
                                          {matchEvents.map((event) => (
                                            <option key={event.espnEventId} value={event.espnEventId}>
                                              {event.label}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                      <Button
                                        variant="ghost"
                                        disabled={
                                          !pickedEvent ||
                                          !matchEvents.some((event) => event.espnEventId === pickedEvent)
                                        }
                                        onClick={() => {
                                          if (
                                            pickedEvent &&
                                            matchEvents.some((event) => event.espnEventId === pickedEvent)
                                          ) {
                                            originRunId.current = runId;
                                            match.mutate({ legId: leg.legId, espnEventId: pickedEvent });
                                          }
                                        }}
                                      >
                                        Save match
                                      </Button>
                                    </>
                                  )}
                                  {matchError || (matchChecked && matchEvents.length === 0) ? (
                                    <Button variant="ghost" onClick={clearMatch}>
                                      Dismiss
                                    </Button>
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
                const pending = parlay.result === 'pending' || parlay.legsPending > 0;
                return (
                  <article key={parlay.parlayId} className={styles.card} data-pane="">
                    <div className={styles.row}>
                      <h3>
                        {parlay.legCount}-leg parlay · {parlay.sport}
                        {parlay.league ? ` · ${parlay.league}` : ''}
                      </h3>
                      <ResultBadge result={parlay.result} />
                    </div>
                    <ul>
                      {parlay.legs.map((leg) => (
                        <li key={leg.legId}>
                          {leg.team} <ResultBadge result={leg.result} />
                        </li>
                      ))}
                    </ul>
                    {pending ? (
                      <p>{price ? `Combined price ${price} · not settled yet` : 'Not settled yet'}</p>
                    ) : (
                      <p>
                        {price ? `${price} · ` : ''}
                        {parlay.netUnits >= 0 ? '+' : ''}
                        {parlay.netUnits.toFixed(1)} units{parlay.nearMiss ? ' · Near miss' : ''}
                      </p>
                    )}
                    <p>
                      Legs: {parlay.legsWon} won · {parlay.legsLost} lost · {parlay.legsPushed} pushed ·{' '}
                      {parlay.legsVoid} void
                      {parlay.legsPending > 0 ? ` · ${parlay.legsPending} pending` : ''}
                    </p>
                    {busting ? <p>Busting leg: {busting}</p> : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
        <div className={styles.sideColumn}>
          <ViewTransition default="field-fade">
            <Suspense fallback={<Skeleton label="Loading the postmortem panel." />}>
              <PostmortemPanel
                layerA={data.layerA}
                critiques={data.critiques}
                busy={critique.isPending}
                message={panelMessage}
                onGenerate={(provider) => critique.mutate(provider)}
                onTrack={(title, body, category) => lesson.mutate({ title, body, category })}
                onSaveReview={(id, patch) => reviewPatch.mutate({ id, patch })}
                saveBusy={reviewPatch.isPending}
              />
            </Suspense>
          </ViewTransition>
          <div className={styles.stack}>
            <Field label="Your notes" hint="Saves when you leave the box, or press Save note.">
              <textarea
                className={fieldControlClass}
                rows={4}
                value={currentNote}
                onChange={(event) => setNote(event.target.value)}
                onBlur={(event) => saveNoteText(event.currentTarget.value)}
              />
            </Field>
            <div className={styles.row}>
              <Button
                variant="ghost"
                disabled={notes.isPending || currentNote === savedText}
                onClick={() => saveNoteText(currentNote)}
              >
                Save note
              </Button>
              {notes.isSuccess || notes.isError ? <p role="status">{notes.isSuccess ? 'Saved' : 'Not saved'}</p> : null}
            </div>
          </div>
        </div>
      </div>
      <OutcomeDialog
        key={dialogLeg?.legId ?? 'closed'}
        open={dialogLeg != null}
        team={dialogLeg?.team ?? ''}
        summary={dialogLeg ? legSummary(dialogLeg) : undefined}
        autoResult={dialogLeg?.autoResult ?? null}
        error={saveError}
        returnFocus={trigger}
        onClose={() => {
          setDialogLeg(null);
          setSaveError(null);
        }}
        busy={save.isPending || reset.isPending}
        onSave={(result, text) => {
          if (dialogLeg) {
            originRunId.current = runId;
            save.mutate({ legId: dialogLeg.legId, result, note: text });
          }
        }}
        onReset={
          dialogLeg?.autoResult && ['win', 'loss', 'push', 'void'].includes(dialogLeg.autoResult)
            ? () => {
                originRunId.current = runId;
                reset.mutate(dialogLeg.legId);
              }
            : undefined
        }
      />
    </section>
  );
}
