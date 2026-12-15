import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ProgressDto } from '../../../../shared/contracts.js';

export type RunProgressSnapshot = {
  message: string;
  stage: string;
  sport: string | null;
  league: string | null;
  completed: number | null;
  total: number | null;
};

const EMPTY: RunProgressSnapshot = {
  message: 'Waiting for progress.',
  stage: '',
  sport: null,
  league: null,
  completed: null,
  total: null,
};

function readProgress(raw: string): ProgressDto | null {
  try {
    const body = JSON.parse(raw) as Partial<ProgressDto>;
    if (typeof body.revision !== 'number' || typeof body.terminal !== 'boolean') return null;
    return {
      runId: typeof body.runId === 'string' ? body.runId : '',
      sequence: typeof body.sequence === 'number' ? body.sequence : 1,
      stage: typeof body.stage === 'string' ? body.stage : '',
      message: typeof body.message === 'string' ? body.message : '',
      sport: typeof body.sport === 'string' ? body.sport : null,
      league: typeof body.league === 'string' ? body.league : null,
      completed: typeof body.completed === 'number' ? body.completed : null,
      total: typeof body.total === 'number' ? body.total : null,
      at: typeof body.at === 'string' ? body.at : '',
      revision: body.revision,
      terminal: body.terminal,
    };
  } catch {
    return null;
  }
}

/** Opens the event stream only while this run id is live. A browser disconnect is not a stopped worker. */
export function useRunEvents(runId: string, live: boolean) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<RunProgressSnapshot>(EMPTY);
  const [disconnected, setDisconnected] = useState(false);

  useEffect(() => {
    setProgress(EMPTY);
    setDisconnected(false);
    if (!live || !/^run_/.test(runId)) return;
    const source = new EventSource(`/api/v1/runs/${runId}/events`);
    let seenRevision: number | null = null;
    let closed = false;
    const stop = () => {
      closed = true;
      source.close();
    };
    const invalidateSlate = () => {
      void queryClient.invalidateQueries({ queryKey: ['slate', runId] });
    };
    source.addEventListener('progress', (event) => {
      const body = readProgress(String((event as MessageEvent).data ?? ''));
      if (!body) return;
      setDisconnected(false);
      setProgress({
        message: body.message || body.stage || 'Working',
        stage: body.stage,
        sport: body.sport,
        league: body.league,
        completed: body.completed,
        total: body.total,
      });
      if (body.revision !== seenRevision) {
        seenRevision = body.revision;
        invalidateSlate();
      }
      if (body.terminal) {
        invalidateSlate();
        void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
        void queryClient.invalidateQueries({ queryKey: ['run', runId] });
        void queryClient.invalidateQueries({ queryKey: ['run-history'] });
        void queryClient.invalidateQueries({ queryKey: ['compare-runs'] });
        void queryClient.invalidateQueries({ queryKey: ['odds'] });
        stop();
      }
    });
    source.addEventListener('reset', () => {
      invalidateSlate();
    });
    source.onerror = () => {
      if (!closed) setDisconnected(true);
    };
    // Leaving before a terminal event closes the stream without refreshing
    // anything, so the busy banner would keep a run that already ended.
    return () => {
      source.close();
      if (!closed) {
        void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
        void queryClient.invalidateQueries({ queryKey: ['run-history'] });
        void queryClient.invalidateQueries({ queryKey: ['compare-runs'] });
        void queryClient.invalidateQueries({ queryKey: ['odds'] });
      }
      closed = true;
    };
  }, [live, runId, queryClient]);

  return { progress, disconnected };
}
