import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ProgressDto } from '../../../../shared/contracts.js';
import { trackUsage } from '../../telemetry/usage';

export type RunProgressSnapshot = {
  message: string;
  stage: string;
  sport: string | null;
  league: string | null;
  completed: number | null;
  total: number | null;
  /** Wire `level` when the server sends it; older events leave it unset. */
  level?: string | null;
};

/** States seen over the wire. `queued` is derived at render from the roster. */
export type LeagueRunState = 'building' | 'saved' | 'failed';

type ParsedProgress = Omit<ProgressDto, 'level'> & { level?: string | null };

const EMPTY: RunProgressSnapshot = {
  message: 'Waiting for progress.',
  stage: '',
  sport: null,
  league: null,
  completed: null,
  total: null,
};

function readProgress(raw: string): ParsedProgress | null {
  try {
    const body = JSON.parse(raw) as Partial<ProgressDto> & { level?: unknown };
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
      level: typeof body.level === 'string' ? body.level : null,
    };
  } catch {
    return null;
  }
}

function leagueKey(sport: string, league: string) {
  return `${sport}/${league}`;
}

/**
 * Fold one progress event into the seen-league states. Returns true when the
 * map changed. Terminal events change nothing: the checklist freezes at the
 * last pre-terminal state rather than inventing saves.
 */
function applyLeagueEvent(leagues: Map<string, LeagueRunState>, body: ParsedProgress): boolean {
  const sport = body.sport;
  const key = sport && body.league ? leagueKey(sport, body.league) : null;
  let changed = false;
  const set = (entry: string, state: LeagueRunState) => {
    if (leagues.get(entry) !== state) {
      leagues.set(entry, state);
      changed = true;
    }
  };
  const buildingForSportAs = (state: 'saved' | 'failed') => {
    for (const [entry, current] of leagues) {
      if (current === 'building' && (!sport || entry.startsWith(`${sport}/`))) set(entry, state);
    }
  };
  const markSeenBuildingForSport = () => {
    if (!sport) return;
    for (const entry of leagues.keys()) {
      if (entry.startsWith(`${sport}/`)) {
        const current = leagues.get(entry);
        if (current && current !== 'saved' && current !== 'failed') set(entry, 'building');
      }
    }
  };

  if (body.level === 'error') {
    if (key) set(key, 'failed');
    else if (sport) buildingForSportAs('failed');
    return changed;
  }
  if (body.stage === 'league-saved') {
    if (key) set(key, 'saved');
    else if (sport) buildingForSportAs('saved');
  } else if (body.stage === 'league') {
    if (key) {
      const current = leagues.get(key);
      if (!current || current === 'building') set(key, 'building');
    } else {
      markSeenBuildingForSport();
    }
  } else if (body.stage === 'checkpoint') {
    // A checkpoint is written after the built boards are saved. With a sport
    // it covers that sport; without one it covers everything built so far.
    buildingForSportAs('saved');
  } else if (body.stage === 'running') {
    if (key) {
      const current = leagues.get(key);
      if (!current || current === 'building') set(key, 'building');
    } else {
      markSeenBuildingForSport();
    }
  }
  return changed;
}

/** Opens the event stream only while this run id is live. A browser disconnect is not a stopped worker. */
export function useRunEvents(runId: string, live: boolean) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<RunProgressSnapshot>(EMPTY);
  const [disconnected, setDisconnected] = useState(false);
  const [leagues, setLeagues] = useState<ReadonlyMap<string, LeagueRunState>>(() => new Map());

  useEffect(() => {
    setProgress(EMPTY);
    setDisconnected(false);
    setLeagues(new Map());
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
        level: body.level ?? null,
      });
      setLeagues((current) => {
        const next = new Map(current);
        return applyLeagueEvent(next, body) ? next : current;
      });
      if (body.revision !== seenRevision) {
        seenRevision = body.revision;
        invalidateSlate();
      }
      if (body.terminal) {
        const status =
          body.stage === 'failed' || body.stage === 'interrupted'
            ? 'failed'
            : body.stage === 'cancelled'
              ? 'cancelled'
              : 'done';
        trackUsage('run_finished', { status });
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
      // The server ends a reset stream; closing here stops the browser from
      // reconnecting with the same stale cursor and looping the invalidation.
      stop();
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

  return { progress, disconnected, leagues };
}
