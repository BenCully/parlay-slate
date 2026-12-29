import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Link, MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunSummaryDto } from '../../../../shared/contracts.js';
import { ApiError } from '../../app/api';
import { MotionProvider } from '../../motion/preferences';
import { SlateRoute } from './SlateRoute';

const api = vi.hoisted(() => ({
  slate: vi.fn(),
  runSummary: vi.fn(),
  cancelRun: vi.fn(),
  reviewRunExists: vi.fn(async () => ({ exists: false })),
}));

vi.mock('../../app/api', async () => {
  const actual = await vi.importActual<typeof import('../../app/api')>('../../app/api');
  return {
    ...actual,
    slate: api.slate,
    runSummary: api.runSummary,
    cancelRun: api.cancelRun,
    reviewRunExists: api.reviewRunExists,
  };
});

const runId = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const runB = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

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
  static instances: FakeSource[] = [];
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeSource.instances.push(this);
  }
  addEventListener() {}
  close() {
    this.closed = true;
  }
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

beforeEach(() => {
  localStorage.clear();
  api.runSummary.mockResolvedValue(summary('succeeded'));
});

afterEach(() => {
  cleanup();
  FakeSource.instances = [];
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

  function oneLeagueSlate(over: { id?: string; team?: string } = {}) {
    const id = over.id ?? runId;
    const team = over.team ?? 'Arsenal';
    return {
      runId: id,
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
      sports: [
        {
          label: 'Soccer',
          leagues: [
            {
              label: 'Premier League',
              short: 'EPL',
              games: {
                title: 'Premier League games',
                note: null,
                kind: 'games' as const,
                // A fresh copy per slate, so a changed row is seen as new data.
                rows: [{ ...row, team, matchup: `${team} @ Chelsea`, slip: `Take ${team} -150` }],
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
            },
          ],
        },
      ],
      counts: { favorites: 0, take: 1, lean: 0, pass: 0, noCall: 0, tickets: 0, legacy: false },
      warnings: [],
    };
  }

  /** Football first with only a Pass row; Soccer second with the Take row. */
  function twoBoardSlate() {
    const base = oneLeagueSlate();
    const league = base.sports[0]!.leagues[0]!;
    const passRow = {
      ...row,
      id: 'r-pass',
      team: 'Cowboys',
      matchup: 'Cowboys @ Eagles',
      slip: 'Pass Cowboys -150',
      action: 'pass' as const,
      actionLabel: 'Pass',
    };
    const nflLeague = { ...league, label: 'NFL', games: { ...league.games, rows: [passRow] } };
    const laLigaLeague = {
      ...league,
      label: 'La Liga',
      games: {
        ...league.games,
        rows: [{ ...passRow, id: 'r-pass-2', team: 'Sevilla', matchup: 'Sevilla @ Betis' }],
      },
    };
    return {
      ...base,
      sports: [
        { label: 'Football', leagues: [nflLeague] },
        { label: 'Soccer', leagues: [{ ...league, label: 'Premier League' }, laLigaLeague] },
      ],
    };
  }

  function withRows(rows: unknown[]) {
    const slate = oneLeagueSlate();
    (slate.sports[0]!.leagues[0]!.games as unknown as { rows: unknown[] }).rows = rows;
    return slate;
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

  function Address() {
    const location = useLocation();
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: test probe read back with getByLabelText
    return <p aria-label="Current address">{`${location.pathname}${location.search}`}</p>;
  }

  function SwitchableRun() {
    const params = useParams();
    return (
      <>
        <Link to={`/runs/${runB}`}>Attach to run</Link>
        <Address />
        <SlateRoute runId={params.runId ?? ''} />
      </>
    );
  }

  function renderSwitch(search: string) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <MemoryRouter initialEntries={[`/runs/${runId}${search}`]}>
            <Routes>
              <Route path="/runs/:runId" element={<SwitchableRun />} />
            </Routes>
          </MemoryRouter>
        </MotionProvider>
      </QueryClientProvider>,
    );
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

  it('closes the progress stream and drops Try again when a cancelled run never saved a board', async () => {
    vi.stubGlobal('EventSource', FakeSource);
    api.slate.mockRejectedValue(new ApiError(404, 'SLATE_NOT_READY', 'That run has not saved a board yet.', null));
    api.runSummary.mockResolvedValue(summary('cancelled'));
    renderRoute();
    expect(await screen.findByRole('heading', { name: 'This run finished without a board.' })).toBeTruthy();
    expect(screen.getByText('The run was cancelled.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(FakeSource.instances.filter((source) => !source.closed)).toHaveLength(0);
  });

  it('says the run was not found and does not retry', async () => {
    api.slate.mockRejectedValue(new ApiError(404, 'RUN_NOT_FOUND', 'No saved run uses that id.', null));
    api.runSummary.mockRejectedValue(new ApiError(404, 'RUN_NOT_FOUND', 'No saved run uses that id.', null));
    renderRoute();
    expect(await screen.findByRole('heading', { name: 'Run not found' })).toBeTruthy();
    expect(document.title).toBe('Run not found · Parlay Slate');
    expect(screen.getByRole('link', { name: 'All runs' })).toBeTruthy();
    expect(screen.queryByText('The slate could not be read.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(api.slate).toHaveBeenCalledTimes(1);
    expect(api.runSummary.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('does not call the api for a malformed run id', async () => {
    render(<SlateRoute runId="run_nonexistent123" />, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/runs/run_nonexistent123']}>
            <Routes>
              <Route path="/runs/:runId" element={children} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      ),
    });
    expect(await screen.findByRole('heading', { name: 'Run not found' })).toBeTruthy();
    expect(api.slate).not.toHaveBeenCalled();
    expect(api.runSummary).not.toHaveBeenCalled();
  });

  it("does not show another sport's board when the sport is not in the save", async () => {
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderRouteAt('?sport=Football');
    expect(await screen.findByText('Football is not in this save')).toBeTruthy();
    expect(
      screen.getByText('This run did not record a Football board. Nothing here was invented to fill the gap.'),
    ).toBeTruthy();
    expect(screen.queryByText('1 shown')).toBeNull();
  });

  it('keeps every search character and the last tab when clicks land together', async () => {
    const user = userEvent.setup({ delay: null });
    const slate = oneLeagueSlate();
    const league = slate.sports[0]!.leagues[0]!;
    const madrid = { ...row, id: 'r2', team: 'Real Madrid', matchup: 'Real Madrid @ Barcelona' };
    slate.sports = [
      { label: 'Football', leagues: [{ ...league, label: 'NFL' }] },
      {
        label: 'Soccer',
        leagues: [
          { ...league, label: 'Premier League' },
          { ...league, label: 'La Liga', games: { ...league.games, rows: [madrid] } },
        ],
      },
    ];
    api.slate.mockResolvedValue(slate);
    renderRouteAt('?sport=Football&league=NFL');
    expect(await screen.findByRole('heading', { level: 1, name: /Football/ })).toBeTruthy();
    const soccer = screen.getByRole('tab', { name: /^Soccer/ });
    const hockey = screen.getByRole('tab', { name: /^Hockey/ });
    fireEvent.click(soccer);
    fireEvent.click(hockey);
    expect(await screen.findByRole('heading', { level: 1, name: /Hockey/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Hockey/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /^Soccer/ }));
    fireEvent.click(await screen.findByRole('tab', { name: /^La Liga/ }));
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · La Liga/ })).toBeTruthy();
    const field = screen.getByLabelText('Search');
    await user.type(field, 'Cowboys');
    expect((field as HTMLInputElement).value).toBe('Cowboys');
    expect(screen.getByText('0 of 1 shown')).toBeTruthy();
    await user.clear(field);
    expect(screen.getByText('1 shown')).toBeTruthy();
  });

  it('drops the search draft when a link opens another run', async () => {
    const user = userEvent.setup({ delay: null });
    api.slate.mockImplementation(async (id: string) =>
      id === runB ? oneLeagueSlate({ id: runB, team: 'Packers' }) : oneLeagueSlate({ team: 'Cowboys' }),
    );
    renderSwitch('?q=Cowboys');
    const field = await screen.findByLabelText('Search');
    expect((field as HTMLInputElement).value).toBe('Cowboys');
    expect(screen.getByText('Cowboys')).toBeTruthy();
    expect(screen.getByText('1 of 1 shown')).toBeTruthy();
    await user.type(field, 's');
    expect((field as HTMLInputElement).value).toBe('Cowboyss');
    expect(screen.getByText('0 of 1 shown')).toBeTruthy();
    await user.click(screen.getByRole('link', { name: 'Attach to run' }));
    expect(await screen.findByText('Packers')).toBeTruthy();
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('1 shown')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('');
    expect(screen.getByLabelText('Current address').textContent).toBe(`/runs/${runB}`);
    expect(screen.getByText('Packers')).toBeTruthy();
    expect(screen.getByText('1 shown')).toBeTruthy();
  });

  it("does not write the previous run's search into the next run", async () => {
    const user = userEvent.setup({ delay: null });
    api.slate.mockImplementation(async (id: string) =>
      id === runB ? oneLeagueSlate({ id: runB, team: 'Packers' }) : oneLeagueSlate({ team: 'Cowboys' }),
    );
    renderSwitch('');
    const field = await screen.findByLabelText('Search');
    await user.type(field, 'Cowboys');
    await user.click(screen.getByRole('link', { name: 'Attach to run' }));
    expect(await screen.findByText('Packers')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('');
    expect(screen.getByLabelText('Current address').textContent).not.toContain('q=');
    expect(screen.getByText('1 shown')).toBeTruthy();
  });

  it('does not reuse a pending tab click on the next run', async () => {
    api.slate.mockImplementation(async (id: string) =>
      id === runB ? oneLeagueSlate({ id: runB, team: 'Packers' }) : oneLeagueSlate({ team: 'Cowboys' }),
    );
    renderSwitch('?sport=Football');
    expect(await screen.findByRole('heading', { level: 1, name: /Football/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Hockey/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Attach to run' }));
    expect(await screen.findByText('Packers')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Props' }));
    await vi.waitFor(() => {
      const address = screen.getByLabelText('Current address').textContent ?? '';
      expect(address.startsWith(`/runs/${runB}`)).toBe(true);
      expect(address).toContain('view=props');
      expect(address).not.toContain('Hockey');
      expect(address).not.toContain('q=');
    });
  });

  it('opens the first sport when no sport was requested', async () => {
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderRouteAt('');
    expect(await screen.findByText('1 shown')).toBeTruthy();
  });

  it('lands on the league with a take when no params or stored view apply', async () => {
    api.slate.mockResolvedValue(twoBoardSlate());
    renderRouteAt('');
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · Premier League/ })).toBeTruthy();
    expect(await screen.findByText('1 shown')).toBeTruthy();
  });

  it('restores the stored sport, league, and view for the same run', async () => {
    localStorage.setItem(
      'parlay-slate-view',
      JSON.stringify({ runId, sport: 'Soccer', league: 'La Liga', view: 'props' }),
    );
    api.slate.mockResolvedValue(twoBoardSlate());
    renderRouteAt('');
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · La Liga/ })).toBeTruthy();
    expect(await screen.findByText('La Liga has no Props in this run.')).toBeTruthy();
  });

  it('lets url sport and league beat the stored view from another sport', async () => {
    localStorage.setItem(
      'parlay-slate-view',
      JSON.stringify({ runId, sport: 'Football', league: 'NFL', view: 'props' }),
    );
    api.slate.mockResolvedValue(twoBoardSlate());
    renderRouteAt(`?sport=Soccer&league=${encodeURIComponent('La Liga')}`);
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · La Liga/ })).toBeTruthy();
    // The stored view belongs to Football, so the linked Soccer board opens
    // on Games instead of inheriting Props across sports.
    expect(await screen.findByText('1 shown')).toBeTruthy();
  });

  it('keeps the landed sport when clicking a league tab, then a view tab', async () => {
    const user = userEvent.setup();
    api.slate.mockResolvedValue(twoBoardSlate());
    renderRouteAt('');
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · Premier League/ })).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: /^La Liga/ }));
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · La Liga/ })).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Props' }));
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · La Liga/ })).toBeTruthy();
    expect(await screen.findByText('La Liga has no Props in this run.')).toBeTruthy();
  });

  it('ignores a stored view from another run and lands on the smart board', async () => {
    localStorage.setItem(
      'parlay-slate-view',
      JSON.stringify({ runId: runB, sport: 'Football', league: 'NFL', view: 'props' }),
    );
    api.slate.mockResolvedValue(twoBoardSlate());
    renderRouteAt('');
    expect(await screen.findByRole('heading', { level: 1, name: /Soccer · Premier League/ })).toBeTruthy();
    expect(await screen.findByText('1 shown')).toBeTruthy();
  });

  it('sets the action filter from a count chip and clears it on a second press', async () => {
    const user = userEvent.setup();
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderRouteAt('');
    expect(await screen.findByText('1 shown')).toBeTruthy();
    // SLATE-03: count chips are the Action filter now (no <select>); the
    // chip's aria-label leads with the visible badge + count and carries the
    // plain-language action meaning behind it (WCAG 2.5.3).
    const takeChip = screen.getByRole('button', { name: /— passed every check/ });
    expect(takeChip.getAttribute('aria-pressed')).toBe('false');
    await user.click(takeChip);
    expect(takeChip.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByLabelText('Action')).toBeNull();
    await user.click(takeChip);
    expect(takeChip.getAttribute('aria-pressed')).toBe('false');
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

  it('orders game groups by implied when sort=implied is in the url', async () => {
    const low = {
      ...row,
      id: 'r-low',
      eventId: 'e-low',
      team: 'LowTeam',
      matchup: 'LowTeam @ Opp',
      slip: 'Take LowTeam -150',
      implied: 0.55,
      kickoff: '2026-12-01T17:30:00Z',
    };
    const high = {
      ...row,
      id: 'r-high',
      eventId: 'e-high',
      team: 'HighTeam',
      matchup: 'HighTeam @ Opp',
      slip: 'Take HighTeam -150',
      implied: 0.75,
      kickoff: '2026-12-02T17:30:00Z',
    };
    api.slate.mockResolvedValue(withRows([low, high]));
    renderRouteAt('?sort=implied');
    expect(await screen.findByText('2 shown')).toBeTruthy();
    expect((screen.getByLabelText('Sort') as HTMLSelectElement).value).toBe('implied');
    const buttons = Array.from(document.querySelectorAll('[data-decision-row]'));
    expect(buttons).toHaveLength(2);
    // Kickoff alone would put the earlier LowTeam group first.
    expect(buttons[0]!.textContent).toContain('HighTeam');
    expect(buttons[1]!.textContent).toContain('LowTeam');
  });

  it('labels a saved-day odds fallback separately from a recorded odds capture', async () => {
    const slate = {
      ...oneLeagueSlate(),
      oddsAt: null,
      oddsDayFromSavedAt: true,
    };
    api.slate.mockResolvedValue(slate);
    renderRouteAt('');
    expect(await screen.findByText('Saved day 2026-12-01 Eastern (odds capture not recorded)')).toBeTruthy();
    expect(screen.getByText('Odds captured: not recorded')).toBeTruthy();
  });

  it('shows only spread rows for ?market=spread and reset clears the facet', async () => {
    const user = userEvent.setup();
    const moneyline = { ...row, id: 'r-ml' };
    const spread = { ...row, id: 'r-sp', market: 'spread' as const, side: 'favorite', point: -3.5 };
    const total = { ...row, id: 'r-tot', market: 'total' as const, side: 'Over', point: 47.5 };
    api.slate.mockResolvedValue(withRows([moneyline, spread, total]));
    renderSwitch('?market=spread');
    expect(await screen.findByText('1 of 3 shown')).toBeTruthy();
    expect((screen.getByLabelText('Market') as HTMLSelectElement).value).toBe('spread');
    const buttons = Array.from(document.querySelectorAll('[data-decision-row]'));
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toContain('Arsenal -3.5');
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(await screen.findByText('3 shown')).toBeTruthy();
    expect((screen.getByLabelText('Market') as HTMLSelectElement).value).toBe('');
    await vi.waitFor(() => {
      expect(screen.getByLabelText('Current address').textContent ?? '').not.toContain('market=');
    });
  });

  it('Reset filters clears sort=implied back to Kickoff', async () => {
    const user = userEvent.setup();
    api.slate.mockResolvedValue(oneLeagueSlate());
    renderSwitch('?sort=implied&action=pass');
    expect(await screen.findByText('0 of 1 shown')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(await screen.findByText('1 shown')).toBeTruthy();
    await vi.waitFor(() => {
      const address = screen.getByLabelText('Current address').textContent ?? '';
      expect(address).not.toContain('sort=');
    });
    expect((screen.getByLabelText('Sort') as HTMLSelectElement).value).toBe('kickoff');
  });

  it('Tickets view keeps tickets visible and stops claiming an action filter applies', async () => {
    const slate = oneLeagueSlate();
    const ticket = {
      legacy: false as const,
      id: 't1',
      summary: 'Coastal Ravens -150 + Harbor FC -150',
      legs: [
        {
          team: 'Coastal Ravens',
          priceText: '-150',
          book: 'FanDuel',
          kickoff: '2026-12-01T18:00:00Z',
          eventId: 'e1',
          decisionId: 'r1',
        },
      ],
      marketProduct: 0.36,
      decimalProduct: 2.78,
      assumptions: [],
      comment: null,
    };
    (slate.sports[0]!.leagues[0]!.games as unknown as { tickets: unknown[] }).tickets = [ticket];
    api.slate.mockResolvedValue(slate);
    renderRouteAt('?view=tickets&action=pass');
    expect(await screen.findByText('Coastal Ravens -150 + Harbor FC -150')).toBeTruthy();
    expect(screen.queryByText('Filtered: Pass')).toBeNull();
    expect(screen.getByText('Action filter does not apply to tickets.')).toBeTruthy();
  });

  it('shows only points rows for ?propMarket=player_points on props and reset clears it', async () => {
    const user = userEvent.setup();
    const slate = oneLeagueSlate();
    const points = {
      ...row,
      id: 'e1:player_points:alice:over',
      market: 'prop' as const,
      marketKey: 'player_points',
      player: 'Alice',
      side: 'Over',
      point: 10.5,
    };
    const rebounds = {
      ...row,
      id: 'e1:player_rebounds:alice:over',
      market: 'prop' as const,
      marketKey: 'player_rebounds',
      player: 'Alice',
      side: 'Over',
      point: 5.5,
    };
    (slate.sports[0]!.leagues[0]!.props as unknown as { rows: unknown[] }).rows = [points, rebounds];
    api.slate.mockResolvedValue(slate);
    renderSwitch('?view=props&propMarket=player_points');
    expect(await screen.findByText('1 of 2 shown')).toBeTruthy();
    expect((screen.getByLabelText('Market') as HTMLSelectElement).value).toBe('player_points');
    const buttons = Array.from(document.querySelectorAll('[data-decision-row]'));
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toContain('Over 10.5 points');
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(await screen.findByText('2 shown')).toBeTruthy();
    expect((screen.getByLabelText('Market') as HTMLSelectElement).value).toBe('');
    await vi.waitFor(() => {
      expect(screen.getByLabelText('Current address').textContent ?? '').not.toContain('propMarket=');
    });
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
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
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
