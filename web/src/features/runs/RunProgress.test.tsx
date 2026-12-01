import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProgressDto } from '../../../../shared/contracts.js';
import { RunProgressPanel, progressLabel } from './RunProgress';
import { useRunEvents, type RunProgressSnapshot } from './use-run-events';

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
    expect(screen.getByRole('status').textContent).not.toContain('%');
    expect(screen.getByRole('status').textContent).toContain('running');

    rerender(
      <RunProgressPanel
        status="running"
        progress={{ ...waiting, stage: 'rank', sport: 'Football', league: 'NFL', completed: 1, total: 4, message: 'Ranking' }}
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
    await user.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(onCancel).toHaveBeenCalledOnce();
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
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['slate', 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'] });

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
});
