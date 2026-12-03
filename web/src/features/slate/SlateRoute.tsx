import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CapabilitiesDto, RunSummaryDto } from '../../../../shared/contracts.js';
import { Button, ButtonLink } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { ApiError, cancelRun, runSummary, slate } from '../../app/api';
import { SlateView } from '../SlateView';
import { RunProgressPanel } from '../runs/RunProgress';
import { useRunEvents, type RunProgressSnapshot } from '../runs/use-run-events';
import { cleanedParams, paramsForSport, selectionFromParams, setParam } from './params';

const LIVE = new Set(['starting', 'running', 'cancelling']);

export function slateNotReady(error: unknown) {
  return error instanceof ApiError && error.code === 'SLATE_NOT_READY';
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
}: {
  status: string;
  progress: RunProgressSnapshot;
  disconnected: boolean;
  cancelPending: boolean;
  cancelError: string;
  onCancel: () => void;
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
      />
      <Skeleton variant="slate" label="Waiting for the first saved board." />
    </section>
  );
}

export function NoSlate({ caps }: { caps: CapabilitiesDto }) {
  const jev = caps.models.find((model) => model.id === 'jev');
  const unset = caps.models.filter((model) => model.id !== 'jev' && model.missing.length > 0);
  return (
    <EmptyState title="No slate saved yet" heading="h1" action={<ButtonLink to="/runs/new">New run</ButtonLink>}>
      <p>Reading this page does not call a book or a model. Start an analysis when you want a new slate.</p>
      {jev?.configured ? <p>Jev is configured on the server.</p> : <p>Missing server configuration: {(jev?.missing ?? ['TYPESAFE_API_KEY']).join(', ')}.</p>}
      {unset.length ? <p>{unset.map((model) => `${model.label} is not set on this host`).join('. ')}.</p> : null}
    </EmptyState>
  );
}

export function SlateRoute({ runId, serverTime }: { runId: string; serverTime?: string }) {
  // Kickoffs are fetched Eastern and formatted in the browser, so the viewer's
  // zone is the browser's, not the server process zone.
  const local = localStorage.getItem('parlay-time') === 'local';
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const query = useQuery({
    queryKey: ['slate', runId],
    queryFn: () => slate(runId, 'et'),
    retry: (count, error) => !slateNotReady(error) && count < 1,
    retryDelay: 0,
    refetchInterval: (current) => {
      if (current.state.data || !slateNotReady(current.state.error)) return false;
      const summary = queryClient.getQueryData<RunSummaryDto>(['run', runId]);
      if (summary && !LIVE.has(summary.status)) return false;
      return 2000;
    },
  });
  const pendingBoard = !query.data && slateNotReady(query.error);
  const summary = useQuery({
    queryKey: ['run', runId],
    queryFn: () => runSummary(runId),
    enabled: !query.data && /^run_/.test(runId),
    refetchInterval: (current) => {
      const status = current.state.data?.status;
      return status && LIVE.has(status) ? 2000 : false;
    },
  });
  const runStatus = summary.data?.status ?? '';
  const slateLive = query.data?.status === 'starting' || query.data?.status === 'running' || query.data?.status === 'cancelling';
  const hardSlateError = query.error instanceof ApiError && !slateNotReady(query.error);
  // A refetch clears the slate error until it settles, so the wait reads the run
  // summary instead; otherwise the skeleton flashes over the panel every poll.
  const working = !query.data && !hardSlateError && (summary.isFetching || LIVE.has(runStatus));
  const events = useRunEvents(runId, (slateLive || LIVE.has(runStatus)) && /^run_/.test(runId));
  const cancel = useMutation({
    mutationFn: () => cancelRun(runId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['slate', runId] });
      void queryClient.invalidateQueries({ queryKey: ['run', runId] });
    },
  });

  useEffect(() => {
    if (!query.data) return;
    const cleaned = cleanedParams(params, query.data.sports);
    if (cleaned.changed) setParams(cleaned.next, { replace: true });
  }, [params, query.data, setParams]);

  const cancelError = cancel.error instanceof Error ? cancel.error.message : '';
  const onCancel = () => cancel.mutate();

  if (working || (pendingBoard && query.isFetching)) {
    return (
      <RunLoading
        status={runStatus || 'starting'}
        progress={events.progress}
        disconnected={events.disconnected}
        cancelPending={cancel.isPending}
        cancelError={cancelError}
        onCancel={onCancel}
      />
    );
  }
  if (query.isPending) return <Skeleton variant="slate" label="Loading the saved slate." />;
  if (pendingBoard && summary.data && !LIVE.has(summary.data.status)) {
    const note = events.progress.message && events.progress.message !== 'Waiting for progress.'
      ? events.progress.message
      : `The run ${summary.data.status}.`;
    return (
      <EmptyState
        title="This run finished without a board."
        heading="h1"
        action={(
          <div className={shell.actions}>
            <Button variant="ghost" onClick={() => void query.refetch()}>Try again</Button>
            <ButtonLink to="/runs/new">New run</ButtonLink>
          </div>
        )}
      >
        <p>{note}</p>
      </EmptyState>
    );
  }
  if (query.error instanceof ApiError && query.error.code === 'SAVED_DATA_INVALID') {
    return <p className={shell.error} role="alert">This saved file is corrupt and was not shown as a slate.</p>;
  }
  if (!query.data) return <Retry label="The slate could not be read." onRetry={() => void query.refetch()} />;

  const data = query.data;
  const selected = selectionFromParams(params, data.sports);
  const zoneLabel = local ? 'Local time, display only' : 'Eastern time';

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
        />
      ) : null}
      <SlateView
        slate={data}
        sport={selected.label}
        league={selected.league?.label ?? ''}
        view={selected.view}
        query={params.get('q') ?? ''}
        action={params.get('action') ?? ''}
        zoneLabel={zoneLabel}
        serverTime={serverTime}
        actions={<ButtonLink to="/runs/new">New run</ButtonLink>}
        onSport={(value) => setParams(paramsForSport(params, data.sports, value))}
        onLeague={(value) => setParams(setParam(params, 'league', value))}
        onView={(value) => setParams(setParam(params, 'view', value))}
        onQuery={(value) => setParams(setParam(params, 'q', value))}
        onAction={(value) => setParams(setParam(params, 'action', value))}
      />
    </section>
  );
}
