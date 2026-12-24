import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProgressDto } from '../../../../shared/contracts.js';
import { formatElapsed, progressLabel, RunProgressPanel } from './RunProgress';
import { type RunProgressSnapshot, useRunEvents } from './use-run-events';

const waiting: RunProgressSnapshot = {
  message: 'Waiting for progress.',
  stage: '',
  sport: null,
  league: null,
  completed: null,
  total: null,
};

function progress(over: Partial<ProgressDto> = {}): ProgressDto {
  return {
    runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    sequence: 1,
    stage: 'rank',
    message: 'Ranking',
    sport: 'Football',
    league: 'NFL',
    completed: 1,
    total: 4,
    at: '2026-12-01T00:00:00Z',
    revision: 1,
    terminal: false,
    ...over,
  };
}

class FakeSource {
  static instances: FakeSource[] = [];
  listeners = new Map<string, Array<(event: Event) => void>>();
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  emit(type: string, data: unknown) {
    const event = { data: JSON.stringify(data) } as MessageEvent;
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  close() {
    this.closed = true;
    this.onerror?.();
  }
}

function client() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, invalidate, wrapper };
}

afterEach(() => {
  cleanup();
  FakeSource.instances = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('RunProgressPanel', () => {
  it('shows a percentage only when the total is a positive number', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const { rerender } = render(
      <RunProgressPanel
        status="running"
        progress={waiting}
        disconnected={false}
        cancelPending={false}
        cancelError=""
        onCancel={onCancel}
      />,
    );
    // SLATE-08: the live region is the message <p> only, never the whole
    // panel (which would announce the elapsed clock every second).
    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]!.textContent).toBe('Waiting for progress.');
    expect(screen.getByText('running').textContent).not.toContain('%');

    rerender(
      <RunProgressPanel
        status="running"
        progress={{
          ...waiting,
          stage: 'rank',
          sport: 'Football',
          league: 'NFL',
          completed: 1,
          total: 4,
          message: 'Ranking',
        }}
        disconnected={false}
        cancelPending={false}
        cancelError=""
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText('Football · NFL · 25%')).toBeTruthy();
    expect(progressLabel('running', { ...waiting, completed: 0, total: 0 })).toBe('running');

    rerender(
      <RunProgressPanel
        status="running"
        progress={{ ...waiting, message: 'Still working' }}
        disconnected
        cancelPending={false}
        cancelError=""
        onCancel={onCancel}
      />,
    );
    const note = screen.getByText(/lost the event stream/);
    expect(note.textContent).not.toMatch(/stopped/i);
    expect(
      screen.getByText('A model request that already started can still be charged. Completed boards stay.'),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('renders the league checklist, the bar, and queued roster leagues', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <RunProgressPanel
        status="running"
        progress={{ ...waiting, message: 'Test engine started.' }}
        disconnected={false}
        cancelPending={false}
        cancelError=""
        onCancel={onCancel}
        roster={['Football/NFL', 'Football/NCAA', 'Soccer/Premier League', 'Soccer/La Liga']}
        leagues={
          new Map([
            ['Football/NFL', 'saved'],
            ['Football/NCAA', 'building'],
            ['Soccer/Premier League', 'failed'],
          ])
        }
      />,
    );
    expect(screen.getByText('Test engine started.')).toBeTruthy();
    // SLATE-07: the checklist collapses to a saved-count summary with an expand.
    expect(screen.getByText('1 of 4 leagues saved')).toBeTruthy();
    await user.click(screen.getByText('1 of 4 leagues saved'));
    expect(screen.getByText('Football')).toBeTruthy();
    expect(screen.getByText('NFL — Saved')).toBeTruthy();
    expect(screen.getByText('NCAA — Building')).toBeTruthy();
    expect(screen.getByText('Premier League — Failed')).toBeTruthy();
    expect(screen.getByText('La Liga — Queued')).toBeTruthy();
    const bar = screen.getByRole('progressbar', { name: 'Leagues finished' });
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('4');
    expect(bar.getAttribute('aria-valuenow')).toBe('2');
    // Percent appears once, in the leading header row.
    expect(screen.getByText('50%')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('ticks the elapsed clock from startedAt', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:03:30Z'));
    render(
      <RunProgressPanel
        status="running"
        progress={waiting}
        disconnected={false}
        cancelPending={false}
        cancelError=""
        onCancel={vi.fn()}
        startedAt="2026-12-01T00:00:00Z"
      />,
    );
    expect(screen.getByText('Elapsed 3:30')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('Elapsed 3:31')).toBeTruthy();

    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(65_000)).toBe('1:05');
    expect(formatElapsed(3_661_000)).toBe('1:01:01');
    expect(formatElapsed(-5000)).toBe('0:00');
  });
});

describe('useRunEvents', () => {
  it('follows revision changes and closes on a terminal event', () => {
    vi.stubGlobal('EventSource', FakeSource);
    const { invalidate, wrapper } = client();
    const { result } = renderHook(() => useRunEvents('run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', true), { wrapper });
    const source = FakeSource.instances[0];
    expect(source?.url).toBe('/api/v1/runs/run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/events');

    act(() => {
      source?.emit('progress', progress());
      source?.emit('progress', progress({ sequence: 2, message: 'Still ranking' }));
    });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['slate', 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
    });

    act(() => {
      source?.emit('progress', progress({ sequence: 3, revision: 2, terminal: true, message: 'Done' }));
    });
    expect(result.current.progress.message).toBe('Done');
    expect(result.current.disconnected).toBe(false);
    expect(source?.closed).toBe(true);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['bootstrap'] });
    const slateCalls = invalidate.mock.calls.filter((call) => {
      const key = (call[0] as { queryKey?: unknown[] } | undefined)?.queryKey;
      return key?.[0] === 'slate';
    });
    expect(slateCalls.length).toBe(3);
  });

  it('accumulates league states from building, saved, error, and checkpoint events', () => {
    vi.stubGlobal('EventSource', FakeSource);
    const { wrapper } = client();
    const { result } = renderHook(() => useRunEvents('run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', true), { wrapper });
    const source = FakeSource.instances[0];
    const emit = (over: Partial<ProgressDto>, extra: Record<string, unknown> = {}) => {
      source?.emit('progress', { ...progress(over), ...extra });
    };

    act(() => {
      emit({ stage: 'league', sport: 'Football', league: 'NFL' });
      emit({ stage: 'league', sport: 'Basketball', league: 'NBA' });
      emit({ stage: 'league', sport: 'Soccer', league: 'Premier League' });
      emit({ stage: 'league', sport: 'Soccer', league: 'La Liga' });
      emit({ stage: 'league', sport: 'Hockey', league: 'NHL' });
    });
    expect(result.current.leagues.get('Football/NFL')).toBe('building');
    expect(result.current.leagues.get('Soccer/La Liga')).toBe('building');

    act(() => {
      emit({ stage: 'league-saved', sport: 'Football', league: 'NFL' });
      emit({ stage: 'league', sport: 'Basketball', league: 'NBA' }, { level: 'error' });
      emit({ stage: 'checkpoint', sport: 'Soccer', league: null });
      emit({ stage: 'league', sport: 'Soccer', league: 'La Liga' }, { level: 'error' });
    });
    expect(result.current.leagues.get('Football/NFL')).toBe('saved');
    expect(result.current.leagues.get('Basketball/NBA')).toBe('failed');
    expect(result.current.leagues.get('Soccer/Premier League')).toBe('saved');
    expect(result.current.leagues.get('Soccer/La Liga')).toBe('failed');

    act(() => {
      // A sport-only running note must not downgrade a finished league, and a
      // bare checkpoint saves what is still building (the fake engine path).
      emit({ stage: 'running', sport: 'Basketball', league: null });
      emit({ stage: 'running', sport: 'Football', league: 'NFL' });
      emit({ stage: 'checkpoint', sport: null, league: null });
      emit({ stage: 'succeeded', sport: null, league: null, terminal: true }, {});
    });
    expect(result.current.leagues.get('Basketball/NBA')).toBe('failed');
    expect(result.current.leagues.get('Football/NFL')).toBe('saved');
    expect(result.current.leagues.get('Hockey/NHL')).toBe('saved');
    expect(result.current.leagues.size).toBe(5);
  });

  it('stays closed until the id is a live run', () => {
    vi.stubGlobal('EventSource', FakeSource);
    const { wrapper } = client();
    renderHook(() => useRunEvents('run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', false), { wrapper });
    renderHook(() => useRunEvents('2026-11-22-jev', true), { wrapper });
    expect(FakeSource.instances).toHaveLength(0);
  });

  it('marks a browser disconnect without closing the stream', () => {
    vi.stubGlobal('EventSource', FakeSource);
    const { wrapper } = client();
    const { result } = renderHook(() => useRunEvents('run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', true), { wrapper });
    const source = FakeSource.instances[0];
    act(() => {
      source?.onerror?.();
    });
    expect(result.current.disconnected).toBe(true);
    expect(source?.closed).toBe(false);
  });

  it('closes the stream when the server sends a reset instead of reconnecting', () => {
    vi.stubGlobal('EventSource', FakeSource);
    const { invalidate, wrapper } = client();
    renderHook(() => useRunEvents('run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', true), { wrapper });
    const source = FakeSource.instances[0];
    act(() => {
      source?.emit('reset', { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['slate', 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
    });
    expect(source?.closed).toBe(true);
  });
});
