import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunSummaryDto } from '../../../../shared/contracts.js';
import { ApiError } from '../../app/api';
import { SlateRoute } from './SlateRoute';

const api = vi.hoisted(() => ({
  slate: vi.fn(),
  runSummary: vi.fn(),
  cancelRun: vi.fn(),
}));

vi.mock('../../app/api', async () => {
  const actual = await vi.importActual<typeof import('../../app/api')>('../../app/api');
  return { ...actual, slate: api.slate, runSummary: api.runSummary, cancelRun: api.cancelRun };
});

const runId = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function summary(status: RunSummaryDto['status']): RunSummaryDto {
  return {
    id: runId,
    alias: null,
    immutable: true,
    status,
    mode: 'current',
    model: 'jev',
    modelLabel: 'Jev',
    source: 'books',
    sourceLabel: 'All books',
    scopeLabel: 'All sports',
    savedAt: null,
    startedAt: '2026-12-01T00:00:00Z',
    finishedAt: null,
    oddsDay: null,
    quoteAt: null,
    quoteAge: null,
    warnings: 0,
    usageKnown: false,
    inputTokens: null,
    outputTokens: null,
    invalid: false,
  };
}

class FakeSource {
  onerror: (() => void) | null = null;
  addEventListener() {}
  close() {}
}

function renderRoute() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/runs/${runId}`]}>
        <Routes>
          <Route path="/runs/:runId" element={children} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<SlateRoute runId={runId} />, { wrapper });
}

afterEach(() => {
  cleanup();
  api.slate.mockReset();
  api.runSummary.mockReset();
  vi.unstubAllGlobals();
});

describe('SlateRoute', () => {
  it('shows a running analysis while the first board is still unsaved', async () => {
    vi.stubGlobal('EventSource', FakeSource);
    api.slate.mockRejectedValue(new ApiError(404, 'SLATE_NOT_READY', 'That run has not saved a board yet.', null));
    api.runSummary.mockResolvedValue(summary('running'));
    renderRoute();
    expect(await screen.findByRole('heading', { name: 'Analysis is running' })).toBeTruthy();
    expect(screen.getByText('Waiting for the first saved board.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel run' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('The slate could not be read.')).toBeNull();
  });

  it('says the run finished when it ends without a board', async () => {
    vi.stubGlobal('EventSource', FakeSource);
    api.slate.mockRejectedValue(new ApiError(404, 'SLATE_NOT_READY', 'That run has not saved a board yet.', null));
    api.runSummary.mockResolvedValue(summary('failed'));
    renderRoute();
    expect(await screen.findByRole('heading', { name: 'This run finished without a board.' })).toBeTruthy();
    expect(screen.getByText('The run failed.')).toBeTruthy();
    expect(screen.queryByText('The slate could not be read.')).toBeNull();
  });

  it('keeps the read error when the run does not exist', async () => {
    api.slate.mockRejectedValue(new ApiError(404, 'RUN_NOT_FOUND', 'No saved run uses that id.', null));
    api.runSummary.mockRejectedValue(new ApiError(404, 'RUN_NOT_FOUND', 'No saved run uses that id.', null));
    renderRoute();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('The slate could not be read.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Analysis is running' })).toBeNull();
  });
});
