import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunSummaryDto } from '../../../../shared/contracts.js';
import { ApiError } from '../../app/api';
import { MotionProvider } from '../../motion/preferences';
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
  const row = {
    legacy: false as const,
    id: 'r1',
    eventId: 'e1',
    market: 'moneyline' as const,
    matchup: 'Arsenal @ Chelsea',
    team: 'Arsenal',
    opponent: 'Chelsea',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-01T17:30:00Z',
    kickoffLabel: 'Mon Dec 1, 12:30 PM ET',
    book: 'fanduel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'take' as const,
    actionLabel: 'Take',
    slip: 'Take Arsenal -150',
    comment: '',
    relevance: 0.9,
    verdict: 'supported' as const,
    confidence: 0.9,
    confidenceMeaning: 'verification-confidence' as const,
    eligibility: '',
    evidenceHash: null,
    warning: null,
  };

  function oneLeagueSlate() {
    return {
      runId,
      revision: 1,
      savedAt: '2026-12-01T23:00:00Z',
      status: 'succeeded' as const,
      model: 'jev',
      modelLabel: 'Jev',
      oddsSource: 'books',
      oddsSourceLabel: 'All books',
      oddsDay: '2026-12-01',
      oddsAt: '2026-12-01T23:00:00Z',
      provenance: 'structured' as const,
      sports: [{
        label: 'Soccer',
        leagues: [{
          label: 'Premier League',
          short: 'EPL',
          games: {
            title: 'Premier League games',
            note: null,
            kind: 'games' as const,
            // A fresh copy per slate, so a changed row is seen as new data.
            rows: [{ ...row }],
            tickets: [],
            quoteAt: null,
            quoteAge: null,
            cached: null,
            sourceHealth: 'not-recorded' as const,
            booksAnswered: null,
          },
          props: {
            title: 'Premier League props',
            note: 'No props.',
            kind: 'props' as const,
            rows: [],
            tickets: [],
            quoteAt: null,
            quoteAge: null,
            cached: null,
            sourceHealth: 'not-recorded' as const,
            booksAnswered: null,
          },
        }],
      }],
      counts: { favorites: 0, take: 1, lean: 0, pass: 0, noCall: 0, tickets: 0, legacy: false },
      warnings: [],
    };
  }

  function renderRouteAt(search: string) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <MemoryRouter initialEntries={[`/runs/${runId}${search}`]}>
            <Routes>
              <Route path="/runs/:runId" element={children} />
            </Routes>
          </MemoryRouter>
        </MotionProvider>
      </QueryClientProvider>
    );
    const view = render(<SlateRoute runId={runId} />, { wrapper });
    return { view, queryClient };
  }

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

  it('does not show another sport\'s board when the sport is not in the save', async () => {
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderRouteAt('?sport=Football');
    expect(await screen.findByText('Football is not in this save')).toBeTruthy();
    expect(screen.getByText('This run did not record a Football board. Nothing here was invented to fill the gap.')).toBeTruthy();
    expect(screen.queryByText('1 shown')).toBeNull();
  });

  it('opens the first sport when no sport was requested', async () => {
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderRouteAt('');
    expect(await screen.findByText('1 shown')).toBeTruthy();
  });

  it('sets the action filter from a count chip and clears it on a second press', async () => {
    const user = userEvent.setup();
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderRouteAt('');
    expect(await screen.findByText('1 shown')).toBeTruthy();
    const takeChip = screen.getAllByRole('button', { name: /Take/ }).find((el) => el.className.includes('countChip'));
    expect(takeChip).toBeTruthy();
    expect(takeChip!.getAttribute('aria-pressed')).toBe('false');
    await user.click(takeChip!);
    const select = screen.getByLabelText('Action') as HTMLSelectElement;
    expect(select.value).toBe('take');
    expect(takeChip!.getAttribute('aria-pressed')).toBe('true');
    await user.click(takeChip!);
    expect((screen.getByLabelText('Action') as HTMLSelectElement).value).toBe('');
  });

  it('returns the board scroller to the top when a filter changes', async () => {
    const user = userEvent.setup();
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderRouteAt('');
    expect(await screen.findByText('1 shown')).toBeTruthy();
    const scroller = document.querySelector('div[class*="scroll"]') as HTMLElement | null;
    expect(scroller).toBeTruthy();
    scroller!.scrollTop = 400;
    window.scrollTo(0, 400);
    await user.type(screen.getByLabelText('Search'), 'x');
    expect(scroller!.scrollTop).toBe(0);
    expect(window.scrollY).toBe(0);
  });

  it('updates an open dialog from a refreshed slate and closes when the row is gone', async () => {
    const user = userEvent.setup();
    api.slate.mockResolvedValue(oneLeagueSlate());
    api.runSummary.mockResolvedValue(summary('succeeded'));
    const { queryClient } = renderRouteAt('');
    expect(await screen.findByText('1 shown')).toBeTruthy();
    const rowButton = document.querySelector('[data-decision-row]') as HTMLElement | null;
    expect(rowButton).toBeTruthy();
    // jsdom has no dialog implementation.
    HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
    HTMLDialogElement.prototype.close = function close() { this.open = false; };
    await user.click(rowButton!);
    expect(await screen.findByText('Take Arsenal -150')).toBeTruthy();
    const changed = oneLeagueSlate();
    const changedRow = changed.sports[0]!.leagues[0]!.games.rows[0]!;
    if (changedRow.legacy) throw new Error('fixture row changed');
    changedRow.comment = 'Verified against the refreshed slate.';
    api.slate.mockResolvedValue(changed);
    await queryClient.refetchQueries({ queryKey: ['slate', runId] });
    expect(await screen.findByText('Verified against the refreshed slate.')).toBeTruthy();
    // The row that left the board closes the dialog.
    const emptied = oneLeagueSlate();
    emptied.sports[0]!.leagues[0]!.games.rows = [];
    api.slate.mockResolvedValue(emptied);
    await queryClient.refetchQueries({ queryKey: ['slate', runId] });
    await vi.waitFor(() => expect(screen.queryByText('Verified against the refreshed slate.')).toBeNull());
  });
});
