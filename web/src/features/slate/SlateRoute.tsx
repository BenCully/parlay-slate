import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigationType } from 'react-router-dom';
import type { CapabilitiesDto, RunSummaryDto } from '../../../../shared/contracts.js';
import { Button, ButtonLink } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import shell from '../../styles/ui.module.css';
import { ApiError, cancelRun, reviewRunExists, runSummary, slate } from '../../app/api';
import { readTimeSetting } from '../format';
import { SlateView } from '../SlateView';
import { RunProgressPanel } from '../runs/RunProgress';
import { useRunEvents, type LeagueRunState, type RunProgressSnapshot } from '../runs/use-run-events';
import { GROUP_SORTS, MARKET_FACETS } from './grouping';
import { readStoredView, writeStoredView, type StoredView } from './last-view';
import { cleanedParams, paramsForSport, resolveSelection, setParam, smartSelection } from './params';
import { useSlateParams } from './use-slate-params';

const LIVE = new Set(['starting', 'running', 'cancelling']);
/** A live job id. A `file_` id is a saved snapshot and is still readable. */
const RUN_ID = /^run_[0-9a-f]{32}$/;
const FILE_ID = /^file_[0-9a-f]{24}$/;

export function slateNotReady(error: unknown) {
  return error instanceof ApiError && error.code === 'SLATE_NOT_READY';
}

export function runNotFound(error: unknown) {
  return error instanceof ApiError && error.code === 'RUN_NOT_FOUND';
}

function readableRunId(runId: string) {
  return RUN_ID.test(runId) || FILE_ID.test(runId);
}

function waitingCopy(progress: RunProgressSnapshot): RunProgressSnapshot {
  if (progress.message && progress.message !== 'Waiting for progress.') return progress;
  return { ...progress, message: 'The first board is saved when the first sport finishes.' };
}

function RunLoading({
  status,
  progress,
  disconnected,
  cancelPending,
  cancelError,
  onCancel,
  roster,
  startedAt,
  leagues,
}: {
  status: string;
  progress: RunProgressSnapshot;
  disconnected: boolean;
  cancelPending: boolean;
  cancelError: string;
  onCancel: () => void;
  roster?: string[];
  startedAt?: string | null;
  leagues?: ReadonlyMap<string, LeagueRunState>;
}) {
  return (
    <section className={shell.fill}>
      <h1 className={shell.pageTitle}>Analysis is running</h1>
      <RunProgressPanel
        status={status}
        progress={waitingCopy(progress)}
        disconnected={disconnected}
        cancelPending={cancelPending}
        cancelError={cancelError}
        onCancel={onCancel}
        roster={roster}
        startedAt={startedAt}
        leagues={leagues}
      />
      <Skeleton variant="slate" label="Waiting for the first saved board." />
    </section>
  );
}

export function NoSlate({ caps }: { caps: CapabilitiesDto }) {
  const jev = caps.models.find((model) => model.id === 'jev');
  const unset = caps.models.filter((model) => model.id !== 'jev' && model.missing.length > 0);
  return (
    <StateView
      kind="empty"
      title="No slate saved yet"
      heading="h1"
      action={<ButtonLink to="/runs/new">New run</ButtonLink>}
    >
      <p>Reading this page does not call a book or a model. Start an analysis when you want a new slate.</p>
      {jev?.configured ? (
        <p>Jev is configured on the server.</p>
      ) : (
        <p>Missing server configuration: {(jev?.missing ?? ['TYPESAFE_API_KEY']).join(', ')}.</p>
      )}
      {unset.length ? <p>{unset.map((model) => `${model.label} is not set on this host`).join('. ')}.</p> : null}
    </StateView>
  );
}

function RunNotFound() {
  useEffect(() => {
    document.title = 'Run not found · Parlay Slate';
  }, []);
  return (
    <StateView
      kind="empty"
      title="Run not found"
      heading="h1"
      action={<ButtonLink to="/runs">All runs</ButtonLink>}
      secondaryAction={<ButtonLink to="/runs/new">New run</ButtonLink>}
    >
      <p>No saved run uses that id.</p>
    </StateView>
  );
}

export function SlateRoute({
  runId,
  serverTime,
  showAllRuns = false,
}: {
  runId: string;
  serverTime?: string;
  showAllRuns?: boolean;
}) {
  // Kickoffs are fetched Eastern and formatted in the browser, so the viewer's
  // zone is the browser's, not the server process zone.
  const local = readTimeSetting() === 'local';
  const queryClient = useQueryClient();
  const navigationType = useNavigationType();
  const { params, update, pendingRef } = useSlateParams();
  const knownId = readableRunId(runId);
  const query = useQuery({
    queryKey: ['slate', runId],
    queryFn: () => slate(runId, 'et'),
    enabled: knownId,
    retry: (count, error) => !slateNotReady(error) && !runNotFound(error) && count < 1,
    retryDelay: 0,
    refetchInterval: (current) => {
      if (current.state.data || !slateNotReady(current.state.error)) return false;
      const summary = queryClient.getQueryData<RunSummaryDto>(['run', runId]);
      if (summary && !LIVE.has(summary.status)) return false;
      return 2000;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const pendingBoard = !query.data && slateNotReady(query.error);
  const summary = useQuery({
    queryKey: ['run', runId],
    queryFn: () => runSummary(runId),
    enabled: RUN_ID.test(runId) && !query.data && !runNotFound(query.error),
    retry: (count, error) => !runNotFound(error) && count < 1,
    refetchInterval: (current) => {
      const status = current.state.data?.status;
      return status && LIVE.has(status) ? 2000 : false;
    },
  });
  const runStatus = summary.data?.status ?? '';
  // RunSummaryDto.scope is optional (older saves omit it); without it the
  // checklist shows only the leagues seen over the event stream.
  const summaryRoster = summary.data?.scope;
  const summaryStartedAt = summary.data?.startedAt ?? null;
  const slateLive =
    query.data?.status === 'starting' || query.data?.status === 'running' || query.data?.status === 'cancelling';
  const hardSlateError = query.error instanceof ApiError && !slateNotReady(query.error);
  const terminal = Boolean(summary.data && !LIVE.has(summary.data.status));
  // A refetch clears the slate error until it settles, so the wait reads the run
  // summary instead; otherwise the skeleton flashes over the panel every poll.
  // A finished status stays on the empty state. Cancel invalidates the summary,
  // and that refetch must not put "Analysis is running" back on the screen.
  const working = !query.data && !hardSlateError && !terminal && (summary.isFetching || LIVE.has(runStatus));
  const events = useRunEvents(runId, (slateLive || LIVE.has(runStatus) || pendingBoard) && RUN_ID.test(runId));
  const cancel = useMutation({
    mutationFn: () => cancelRun(runId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['slate', runId] });
      void queryClient.invalidateQueries({ queryKey: ['run', runId] });
    },
  });

  const urlQuery = params.get('q') ?? '';
  const [draftQuery, setDraftQuery] = useState(urlQuery);
  const [draftRunId, setDraftRunId] = useState(runId);
  const draftRef = useRef(draftQuery);
  const draftRunRef = useRef(runId);
  const queryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The smart landing is frozen for a run: computed once, when its slate is
  // first present, so boards saved mid-run do not move the opening board.
  const smartRef = useRef<{ runId: string; selection: ReturnType<typeof smartSelection> } | null>(null);
  // This route stays mounted when the run id changes. Reset during render so a
  // debounce that has not fired yet is cleared before it can write the previous
  // run's query onto the new one.
  if (draftRunId !== runId) {
    if (queryTimer.current) clearTimeout(queryTimer.current);
    queryTimer.current = null;
    draftRef.current = urlQuery;
    draftRunRef.current = runId;
    pendingRef.current = null;
    smartRef.current = null;
    setDraftRunId(runId);
    setDraftQuery(urlQuery);
  }
  // The field keeps every keystroke. The URL follows. Back and Forward write
  // the URL back over the field. A run change does that above.
  useEffect(() => {
    if (navigationType !== 'POP') return;
    if (queryTimer.current) clearTimeout(queryTimer.current);
    queryTimer.current = null;
    draftRef.current = urlQuery;
    setDraftQuery(urlQuery);
  }, [navigationType, urlQuery]);
  useEffect(
    () => () => {
      if (queryTimer.current) clearTimeout(queryTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!query.data) return;
    // A newer tab click is still in flight. Cleaning the stale router params
    // would put the previous sport back.
    if (pendingRef.current != null && pendingRef.current !== params.toString()) return;
    const cleaned = cleanedParams(params, query.data.sports);
    if (cleaned.changed) update(() => cleaned.next, { replace: true });
  }, [params, query.data, update, pendingRef]);

  function writeQuery(value: string) {
    const ownedRun = runId;
    draftRef.current = value;
    setDraftQuery(value);
    if (queryTimer.current) clearTimeout(queryTimer.current);
    const commit = () => {
      if (draftRunRef.current !== ownedRun) return;
      update((current) => setParam(current, 'q', draftRef.current), { replace: true });
    };
    if (!value) {
      queryTimer.current = null;
      commit();
    } else queryTimer.current = setTimeout(commit, 150);
  }

  const cancelError = cancel.error instanceof Error ? cancel.error.message : '';
  const onCancel = () => cancel.mutate();
  const indexed = /^run_[0-9a-f]{32}$|^file_[0-9a-f]{24}$/.test(runId);
  const review = useQuery({
    queryKey: ['review', 'exists', runId],
    queryFn: () => reviewRunExists(runId),
    enabled: indexed,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const reviewLink = review.data?.exists ? (
    <ButtonLink to={`/review/runs/${runId}`} variant="ghost">
      Review outcomes
    </ButtonLink>
  ) : null;
  const allRuns = showAllRuns ? (
    <ButtonLink to="/runs" variant="ghost">
      All runs
    </ButtonLink>
  ) : null;
  const withIndex = (node: ReactNode) => {
    if (!allRuns) return node;
    return (
      <>
        <div className={shell.backRow}>{allRuns}</div>
        {node}
      </>
    );
  };

  if (!knownId) return <RunNotFound />;
  if (pendingBoard && summary.data && !LIVE.has(summary.data.status)) {
    const statusNote =
      summary.data.status === 'cancelled' ? 'The run was cancelled.' : `The run ${summary.data.status}.`;
    const note =
      summary.data.status === 'cancelled'
        ? statusNote
        : events.progress.message && events.progress.message !== 'Waiting for progress.'
          ? events.progress.message
          : statusNote;
    return withIndex(
      <StateView
        kind="empty"
        title="This run finished without a board."
        heading="h1"
        action={
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
        secondaryAction={<ButtonLink to="/runs/new">New run</ButtonLink>}
      >
        <p>{note}</p>
      </StateView>,
    );
  }
  if (working || (pendingBoard && query.isFetching)) {
    return withIndex(
      <RunLoading
        status={runStatus || 'starting'}
        progress={events.progress}
        disconnected={events.disconnected}
        cancelPending={cancel.isPending}
        cancelError={cancelError}
        onCancel={onCancel}
        roster={summaryRoster}
        startedAt={summaryStartedAt}
        leagues={events.leagues}
      />,
    );
  }
  if (query.isPending) return withIndex(<Skeleton variant="slate" label="Loading the saved slate." />);
  if (query.error instanceof ApiError && query.error.code === 'SAVED_DATA_INVALID') {
    return withIndex(<StateView kind="error" title="This saved file is corrupt and was not shown as a slate." />);
  }
  if (runNotFound(query.error)) return <RunNotFound />;
  if (!query.data)
    return withIndex(
      <StateView
        kind="error"
        title="The slate could not be read."
        action={
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      />,
    );

  const data = query.data;
  // Per-field precedence (resolveSelection): each URL param wins its own
  // field, then this run's stored view, then the frozen smart pick. A known
  // sport param this save lacks keeps its empty state. Nothing here writes
  // defaults back into the URL.
  const storedRaw = readStoredView();
  const stored = storedRaw && storedRaw.runId === runId ? storedRaw : null;
  // Freeze the smart pick the first time this run's slate is present, even
  // when a URL param or the stored view wins this render.
  const frozenSmart = smartRef.current;
  let smart = frozenSmart && frozenSmart.runId === runId ? frozenSmart.selection : null;
  if (!smart) {
    smart = smartSelection(data);
    smartRef.current = { runId, selection: smart };
  }
  const selected = resolveSelection(params, data.sports, stored, smart);
  const sortParam = params.get('sort') ?? '';
  const sort = (GROUP_SORTS as readonly string[]).includes(sortParam) ? sortParam : 'kickoff';
  const marketParam = params.get('market') ?? '';
  const market = (MARKET_FACETS as readonly string[]).includes(marketParam) ? marketParam : '';
  // Board-shaped values cannot be validated here; SlateView checks the
  // value against the markets priced on the current board.
  const propMarket = params.get('propMarket') ?? '';
  const zoneLabel = local ? 'Local time, display only' : 'Eastern time';

  // Only a user sport/league/view choice is remembered, for this run only.
  const rememberView = (sportLabel: string, leagueLabel: string, viewValue: string) => {
    const view: StoredView['view'] = viewValue === 'props' || viewValue === 'tickets' ? viewValue : 'games';
    writeStoredView({ runId, sport: sportLabel, league: leagueLabel, view });
  };

  return (
    <section className={shell.fill}>
      {slateLive ? (
        <RunProgressPanel
          status={data.status}
          progress={events.progress}
          disconnected={events.disconnected}
          cancelPending={cancel.isPending}
          cancelError={cancelError}
          onCancel={onCancel}
          roster={summaryRoster}
          startedAt={summaryStartedAt}
          leagues={events.leagues}
        />
      ) : null}
      <SlateView
        slate={data}
        sport={selected.label}
        league={selected.league}
        view={selected.view}
        query={draftQuery}
        action={params.get('action') ?? ''}
        sort={sort}
        market={market}
        propMarket={propMarket}
        zoneLabel={zoneLabel}
        serverTime={serverTime}
        actions={
          <>
            {allRuns}
            {reviewLink}
            <ButtonLink to="/runs/new">New run</ButtonLink>
          </>
        }
        onSport={(value) => {
          const leagues = data.sports.find((item) => item.label === value)?.leagues ?? [];
          const leagueLabel = leagues.some((item) => item.label === selected.league)
            ? selected.league
            : (leagues[0]?.label ?? '');
          rememberView(value, leagueLabel, selected.view);
          update((current) => paramsForSport(current, data.sports, value));
        }}
        onLeague={(value) => {
          rememberView(selected.label, value, selected.view);
          update((current) => setParam(current, 'league', value));
        }}
        onView={(value) => {
          rememberView(selected.label, selected.league, value);
          update((current) => setParam(current, 'view', value));
        }}
        onQuery={writeQuery}
        onAction={(value) => update((current) => setParam(current, 'action', value))}
        onSort={(value) => update((current) => setParam(current, 'sort', value === 'kickoff' ? '' : value))}
        onMarket={(value) => update((current) => setParam(current, 'market', value))}
        onPropMarket={(value) => update((current) => setParam(current, 'propMarket', value))}
      />
    </section>
  );
}
