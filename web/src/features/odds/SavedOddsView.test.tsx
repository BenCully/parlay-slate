import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SavedOddsDto } from '../../../../shared/contracts.js';
import styles from './odds.module.css';
import { OddsPage } from './SavedOddsView';

const api = vi.hoisted(() => ({
  savedOdds: vi.fn(),
}));

vi.mock('../../app/api', () => ({
  savedOdds: api.savedOdds,
}));

const F1_NOTE = 'Formula 1 prices stay on FanDuel, including when this day was saved from another source.';

/** FanDuel first on purpose: the page must still put All books first. */
const fixture: SavedOddsDto = {
  days: [
    {
      day: '2026-11-20',
      source: 'fanduel',
      sourceLabel: 'FanDuel',
      slates: [{ sport: 'americanfootball_nfl', games: 2, from: null, to: null }],
      props: 4,
      f1Note: F1_NOTE,
    },
    {
      day: '2026-11-22',
      source: 'books',
      sourceLabel: 'All books',
      slates: [
        { sport: 'americanfootball_nfl', games: 3, from: null, to: null },
        { sport: 'motorsport_f1', games: 0, from: null, to: null },
      ],
      props: 7,
      f1Note: F1_NOTE,
    },
    {
      day: '2026-11-21',
      source: 'books',
      sourceLabel: 'All books',
      slates: [{ sport: 'soccer_epl', games: 1, from: null, to: null }],
      props: 0,
      f1Note: F1_NOTE,
    },
  ],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/odds']}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(<OddsPage />, { wrapper });
}

afterEach(() => {
  cleanup();
  api.savedOdds.mockReset();
});

describe('OddsPage', () => {
  it('groups days by source in the fixed order, with the F1 note once per section', async () => {
    api.savedOdds.mockResolvedValue(fixture);
    renderPage();

    expect(await screen.findByRole('heading', { level: 2, name: 'All books' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'All books',
      'FanDuel',
    ]);

    // Human day headings (ISO in title + sr-only), server order kept inside each section.
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Nov 22 (2026-11-22)',
      'Nov 21 (2026-11-21)',
      'Nov 20 (2026-11-20)',
    ]);
    expect(screen.getAllByRole('heading', { level: 3 })[0]?.getAttribute('title')).toBe('2026-11-22');
    expect(screen.getByText('7 prop slates saved')).toBeTruthy();
    expect(screen.queryByText('0 prop slates saved')).toBeNull();

    // F1 note once per page (ODDS-03).
    expect(screen.getAllByText(F1_NOTE)).toHaveLength(1);

    expect(
      screen.getByText(
        "Replay fills the New run form with this day's saved prices. Nothing is fetched or called until you start a run.",
      ),
    ).toBeTruthy();
    // ODDS-06: sticky source jump-chips with two groups.
    expect(screen.getByRole('navigation', { name: 'Saved odds sources' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'FanDuel' }).getAttribute('href')).toBe('#saved-odds-fanduel');

    // Zero-game league chip is dimmed; the title and count stay.
    const emptyChip = screen.getByTitle('motorsport_f1');
    expect(emptyChip.textContent).toBe('F1 · no games');
    expect(emptyChip.getAttribute('tabindex')).toBeNull();
    expect(emptyChip.className).toContain(styles.keyEmpty);
    for (const chip of screen.getAllByTitle('americanfootball_nfl')) {
      expect(chip.className).not.toContain(styles.keyEmpty);
    }

    expect(screen.getAllByRole('link', { name: 'Replay' }).map((link) => link.getAttribute('href'))).toEqual([
      '/runs/new?mode=odds-replay&oddsDay=2026-11-22&source=books',
      '/runs/new?mode=odds-replay&oddsDay=2026-11-21&source=books',
      '/runs/new?mode=odds-replay&oddsDay=2026-11-20&source=fanduel',
    ]);
  });

  it('keeps the plain empty state when there are no saved days', async () => {
    api.savedOdds.mockResolvedValue({ days: [] });
    renderPage();

    expect(await screen.findByText('No saved odds yet. A slate run stores prices in the local cache.')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Replay' })).toBeNull();
  });

  it('shows the retry state when saved odds cannot be read', async () => {
    api.savedOdds.mockRejectedValue(new Error('boom'));
    renderPage();

    expect(await screen.findByText('Saved odds could not be read. This does not call a book.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
