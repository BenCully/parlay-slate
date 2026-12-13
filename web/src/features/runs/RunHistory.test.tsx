import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunSummaryDto } from '../../../../shared/contracts.js';
import { RunsPage } from './RunHistory';

const runs = vi.hoisted(() => vi.fn());
const reviewRunIds = vi.hoisted(() => vi.fn(async () => ({ runIds: [] as string[] })));

vi.mock('../../app/api', () => ({ runs, reviewRunIds }));

function summary(over: Partial<RunSummaryDto>): RunSummaryDto {
  return {
    id: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    alias: '2026-12-01-jev',
    immutable: true,
    status: 'stored',
    mode: 'current',
    model: 'jev',
    modelLabel: 'Jev',
    source: 'books',
    sourceLabel: 'All books',
    scopeLabel: 'All sports',
    savedAt: '2026-12-01T12:00:00Z',
    startedAt: null,
    finishedAt: null,
    oddsDay: null,
    quoteAt: null,
    quoteAge: null,
    warnings: 0,
    usageKnown: false,
    inputTokens: null,
    outputTokens: null,
    invalid: false,
    ...over,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(<RunsPage />, { wrapper });
}

afterEach(() => {
  cleanup();
  runs.mockReset();
});

describe('RunsPage', () => {
  it('keeps a corrupt file readable and appends the next page', async () => {
    const user = userEvent.setup();
    const corrupt = summary({
      id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      alias: null,
      modelLabel: 'Saved',
      invalid: true,
    });
    const older = summary({
      id: 'run_cccccccccccccccccccccccccccccccc',
      alias: null,
      modelLabel: 'Tail-Jev',
    });
    runs.mockImplementation(async (cursor: string | null) => {
      if (!cursor) return { runs: [summary({}), corrupt], nextCursor: 'page-2' };
      return { runs: [older], nextCursor: null };
    });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Open' })).toBeTruthy();
    const broken = screen.getByText('This file is corrupt.').closest('article');
    expect(broken?.querySelector('a')).toBeNull();
    expect(within(broken ?? screen.getByText('This file is corrupt.')).queryByRole('button', { name: 'Open' })).toBeNull();
    expect(screen.getByText(/Alias 2026-12-01-jev/)).toBeTruthy();
    expect(screen.getAllByText('Usage not recorded').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText(/Tail-Jev/)).toBeTruthy();
    expect(runs).toHaveBeenLastCalledWith('page-2');
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('leads the card with the odds day and copies the id', async () => {
    runs.mockResolvedValue({ runs: [summary({ oddsDay: '2026-12-01' })], nextCursor: null });
    renderPage();
    expect(await screen.findByRole('heading', { name: /Dec 1 · Jev · All books · saved / })).toBeTruthy();
    const copy = screen.getByRole('button', { name: 'Copy id' });
    const card = copy.closest('article');
    const id = card?.querySelector('code');
    expect(id?.textContent).toBe('run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(id?.contains(copy)).toBe(false);
  });

  it('falls back to the saved clock when the save has no odds day', async () => {
    runs.mockResolvedValue({ runs: [summary({ oddsDay: null })], nextCursor: null });
    renderPage();
    expect(await screen.findByRole('heading', { name: /· Jev · All books/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /^Jev/ })).toBeNull();
  });

  it('uses the start time when a partial run has no saved clock', async () => {
    runs.mockResolvedValue({
      runs: [summary({ oddsDay: '2026-12-06', savedAt: null, startedAt: '2026-12-06T22:39:00.000Z' })],
      nextCursor: null,
    });
    renderPage();
    expect(await screen.findByRole('heading', { name: /Dec 6 · Jev · All books · started / })).toBeTruthy();
  });

  it('says the time was not recorded when both clocks are missing', async () => {
    runs.mockResolvedValue({
      runs: [summary({ oddsDay: null, savedAt: null, startedAt: null })],
      nextCursor: null,
    });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'time not recorded · Jev · All books' })).toBeTruthy();
  });
});
