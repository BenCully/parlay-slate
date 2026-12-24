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

type FixtureCounts = {
  favorites: number | null;
  take: number | null;
  lean: number | null;
  pass: number | null;
  noCall: number | null;
  tickets: number | null;
  legacy: boolean;
};

function summary(over: Partial<RunSummaryDto> & { counts?: FixtureCounts } = {}): RunSummaryDto {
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
  } as unknown as RunSummaryDto;
}

function renderPage(entry = '/runs') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(<RunsPage />, { wrapper });
}

afterEach(() => {
  cleanup();
  runs.mockReset();
});

describe('RunsPage', () => {
  it('keeps the title and filters while history is loading', () => {
    runs.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('heading', { name: 'Runs' })).toBeTruthy();
    expect(screen.getByLabelText('Model')).toBeTruthy();
    expect(screen.getByText('Loading history.')).toBeTruthy();
  });

  it('shows a weather chip only when that run used weather', async () => {
    runs.mockResolvedValue({
      runs: [
        summary({
          weather: {
            state: 'partial',
            label: 'Weather used · partial',
            detail: '3 of 5 outdoor games',
            used: 3,
            notApplicable: 1,
            unavailable: 2,
          },
        }),
        summary({ id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }),
      ],
      nextCursor: null,
    });
    renderPage();
    expect(await screen.findByText('Weather used · partial')).toBeTruthy();
    expect(screen.getAllByText('Weather used · partial')).toHaveLength(1);
  });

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
    expect(await screen.findByRole('link', { name: 'Open' })).toBeTruthy();
    const broken = screen.getByText('This file is corrupt.').closest('article');
    expect(broken?.querySelector('a')).toBeNull();
    expect(
      within(broken ?? screen.getByText('This file is corrupt.')).queryByRole('link', {
        name: 'Open',
      }),
    ).toBeNull();
    expect(screen.getAllByText("Kept copy — this run's link never changes").length).toBeGreaterThan(0);
    expect(screen.getAllByText('Token usage not recorded for this run').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByRole('heading', { name: /Tail-Jev/ })).toBeTruthy();
    expect(runs).toHaveBeenLastCalledWith('page-2', { model: '', status: '', source: '' });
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

  it('names the person who ran it, and uses the user id when they have no display name', async () => {
    runs.mockResolvedValue({
      runs: [
        summary({
          actorName: 'Ada',
          actorUserId: 'user-ada',
          actorHasAvatar: true,
          actorAvatarRevision: 'rev-ada',
        }),
        summary({
          id: 'run_dddddddddddddddddddddddddddddddd',
          actorName: null,
          actorUserId: 'user-no-name',
          actorHasAvatar: false,
        }),
        summary({
          id: 'run_ffffffffffffffffffffffffffffffff',
          actorName: null,
          actorUserId: '550e8400-e29b-41d4-a716-446655440000',
          actorHasAvatar: false,
        }),
        summary({ id: 'run_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee' }),
      ],
      nextCursor: null,
    });
    renderPage();
    const named = (await screen.findByText('Ada')).closest('p');
    expect(named?.querySelector('img')?.getAttribute('src')).toBe('/api/v1/actors/user-ada/avatar?v=rev-ada');
    const unnamed = screen.getByText('user-no-name').closest('p');
    expect(unnamed?.querySelector('img')).toBeNull();
    expect(unnamed?.textContent).toContain('U');
    expect(unnamed?.textContent).toContain('user-no-name');
    const member = screen.getByText('Member').closest('p');
    expect(member?.textContent).toContain('M');
    expect(member?.textContent).not.toContain('550e8400');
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
    expect(await screen.findByRole('heading', { name: 'time not recorded · Jev · All books · aaaa' })).toBeTruthy();
  });

  it('shows token usage when the run recorded it', async () => {
    runs.mockResolvedValue({
      runs: [
        summary({
          id: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          usageKnown: true,
          inputTokens: 1200,
          outputTokens: 300,
        }),
        summary({
          id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          usageKnown: true,
          inputTokens: null,
          outputTokens: 300,
        }),
        summary({
          id: 'run_cccccccccccccccccccccccccccccccc',
          usageKnown: true,
          inputTokens: null,
          outputTokens: null,
        }),
      ],
      nextCursor: null,
    });
    renderPage();
    expect(await screen.findByText('1200 in · 300 out (Jev tokens)')).toBeTruthy();
    expect(screen.getByText('— in · 300 out (Jev tokens)')).toBeTruthy();
    expect(screen.getByText('Usage recorded')).toBeTruthy();
    expect(screen.queryByText('Token usage not recorded for this run')).toBeNull();
  });

  it('shows counts and odds freshness on the card', async () => {
    const base = { lean: 1, pass: 0, noCall: 0 };
    runs.mockResolvedValue({
      runs: [
        summary({
          id: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          quoteAt: '2026-12-01T11:00:00Z',
          quoteAge: '1h',
          counts: { ...base, take: 3, favorites: 8, tickets: 2, legacy: false },
        }),
        summary({
          id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          counts: { ...base, take: 1, favorites: 1, tickets: 1, legacy: false },
        }),
        summary({
          id: 'run_cccccccccccccccccccccccccccccccc',
          counts: { ...base, take: 2, favorites: 5, tickets: 0, legacy: false },
        }),
        summary({
          id: 'run_dddddddddddddddddddddddddddddddd',
          counts: { ...base, take: 9, favorites: 9, tickets: 9, legacy: true },
        }),
      ],
      nextCursor: null,
    });
    renderPage();
    expect(await screen.findByText('3 takes · 8 favorites · 2 tickets')).toBeTruthy();
    expect(screen.getByText('1 take · 1 favorite · 1 ticket')).toBeTruthy();
    expect(screen.getByText('2 takes · 5 favorites')).toBeTruthy();
    expect(screen.getByText(/· Odds 1h/)).toBeTruthy();
    expect(screen.queryByText(/9 takes/)).toBeNull();
  });

  it('links to compare and hides run actions on a corrupt file', async () => {
    runs.mockResolvedValue({
      runs: [summary({}), summary({ id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', alias: null, invalid: true })],
      nextCursor: null,
    });
    renderPage();
    const compare = await screen.findByRole('link', { name: 'Compare' });
    expect(compare.getAttribute('href')).toBe('/compare?left=run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const card = compare.closest('article');
    expect(card).toBeTruthy();
    expect(
      within(card as HTMLElement)
        .getByRole('link', { name: 'Open' })
        .getAttribute('href'),
    ).toBe('/runs/run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const broken = screen.getByText('This file is corrupt.').closest('article');
    expect(broken).toBeTruthy();
    expect(within(broken as HTMLElement).queryByRole('link', { name: 'Compare' })).toBeNull();
    expect(within(broken as HTMLElement).queryByRole('link', { name: 'Open' })).toBeNull();
  });

  it('filters by URL params and refetches with the filters', async () => {
    const user = userEvent.setup();
    runs.mockResolvedValue({ runs: [summary({})], nextCursor: null });
    renderPage('/runs?model=jev');
    expect(await screen.findByRole('link', { name: 'Open' })).toBeTruthy();
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('jev');
    expect(runs).toHaveBeenCalledWith(null, { model: 'jev', status: '', source: '' });
    await user.selectOptions(screen.getByLabelText('Source'), 'fanduel');
    await vi.waitFor(() => expect(runs).toHaveBeenCalledWith(null, { model: 'jev', status: '', source: 'fanduel' }));
    expect((screen.getByLabelText('Source') as HTMLSelectElement).value).toBe('fanduel');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await vi.waitFor(() => expect(runs).toHaveBeenCalledWith(null, { model: '', status: '', source: '' }));
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('');
  });

  it('ignores unknown filter values in the URL', async () => {
    runs.mockResolvedValue({ runs: [summary({})], nextCursor: null });
    renderPage('/runs?model=bogus&status=nope&source=xyz');
    expect(await screen.findByRole('link', { name: 'Open' })).toBeTruthy();
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Source') as HTMLSelectElement).value).toBe('');
    expect(runs).toHaveBeenCalledWith(null, { model: '', status: '', source: '' });
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('draws named sports as chips and keeps a league scope as one line', async () => {
    runs.mockResolvedValue({
      runs: [summary({ scopeLabel: 'Football, Soccer, Formula 1' })],
      nextCursor: null,
    });
    renderPage();
    const list = await screen.findByRole('list', { name: 'Sports' });
    expect(within(list).getByText('Football')).toBeTruthy();
    expect(within(list).getByText('Soccer')).toBeTruthy();
    expect(within(list).getByText('Formula 1')).toBeTruthy();
    cleanup();
    runs.mockResolvedValue({ runs: [summary({ scopeLabel: 'NFL, NCAAF' })], nextCursor: null });
    renderPage();
    expect(await screen.findByText('NFL, NCAAF')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Sports' })).toBeNull();
  });

  it('distinguishes an empty filtered list from no runs at all', async () => {
    runs.mockResolvedValue({ runs: [], nextCursor: null });
    renderPage('/runs?model=jev');
    expect(await screen.findByText('No runs match these filters.')).toBeTruthy();
    cleanup();
    runs.mockResolvedValue({ runs: [], nextCursor: null });
    renderPage('/runs');
    expect(await screen.findByText('No saved runs yet.')).toBeTruthy();
  });
});
