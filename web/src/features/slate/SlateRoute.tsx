import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CapabilitiesDto } from '../../../../shared/contracts.js';
import { ButtonLink } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { ApiError, cancelRun, slate } from '../../app/api';
import { SlateView } from '../SlateView';
import { RunProgressPanel } from '../runs/RunProgress';
import { useRunEvents } from '../runs/use-run-events';
import { cleanedParams, paramsForSport, selectionFromParams, setParam } from './params';

export function NoSlate({ caps }: { caps: CapabilitiesDto }) {
  const missing = caps.models.flatMap((model) => model.missing.map((name) => `${model.label}: ${name}`));
  return (
    <EmptyState title="No slate saved yet" heading="h1" action={<ButtonLink to="/runs/new">New run</ButtonLink>}>
      <p>Reading this page does not call a book or a model. Start an analysis when you want a new slate.</p>
      {missing.length ? <p>Missing server configuration: {missing.join(', ')}. Values stay in .env.</p> : <p>Jev is configured on the server.</p>}
    </EmptyState>
  );
}

export function SlateRoute({ runId, serverTime }: { runId: string; serverTime?: string }) {
  const zone = localStorage.getItem('parlay-time') === 'local' ? 'local' : 'et';
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const query = useQuery({ queryKey: ['slate', runId, zone], queryFn: () => slate(runId, zone) });
  const live = query.data?.status === 'starting' || query.data?.status === 'running' || query.data?.status === 'cancelling';
  const events = useRunEvents(runId, live);
  const cancel = useMutation({
    mutationFn: () => cancelRun(runId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['slate', runId] });
    },
  });

  useEffect(() => {
    if (!query.data) return;
    const cleaned = cleanedParams(params, query.data.sports);
    if (cleaned.changed) setParams(cleaned.next, { replace: true });
  }, [params, query.data, setParams]);

  if (query.isPending) return <Skeleton variant="slate" label="Loading the saved slate." />;
  if (query.error instanceof ApiError && query.error.code === 'SAVED_DATA_INVALID') {
    return <p className={shell.error} role="alert">This saved file is corrupt and was not shown as a slate.</p>;
  }
  if (!query.data) return <Retry label="The slate could not be read." onRetry={() => void query.refetch()} />;

  const data = query.data;
  const selected = selectionFromParams(params, data.sports);
  const zoneLabel = zone === 'local' ? 'Local time, display only' : 'Eastern time';
  const cancelError = cancel.error instanceof Error ? cancel.error.message : '';

  return (
    <section>
      {live ? (
        <RunProgressPanel
          status={data.status}
          progress={events.progress}
          disconnected={events.disconnected}
          cancelPending={cancel.isPending}
          cancelError={cancelError}
          onCancel={() => cancel.mutate()}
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
