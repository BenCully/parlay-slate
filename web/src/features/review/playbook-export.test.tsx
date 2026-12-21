import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewPage } from './ReviewPage';

const reviewRuns = vi.hoisted(() => vi.fn());
const reviewLessons = vi.hoisted(() => vi.fn());
const reviewPlaybook = vi.hoisted(() => vi.fn());
const patchReviewLesson = vi.hoisted(() => vi.fn());

vi.mock('../../app/api', async () => {
  const actual = await vi.importActual<typeof import('../../app/api')>('../../app/api');
  return { ...actual, reviewRuns, reviewLessons, reviewPlaybook, patchReviewLesson };
});

afterEach(() => {
  cleanup();
  reviewRuns.mockReset();
  reviewLessons.mockReset();
  reviewPlaybook.mockReset();
  patchReviewLesson.mockReset();
  vi.restoreAllMocks();
});

function SearchProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderReviewAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        {children}
        <SearchProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<ReviewPage />, { wrapper });
}

describe('Runs empty states', () => {
  it('shows the import empty state only when no filters are active', async () => {
    reviewRuns.mockResolvedValue({ runs: [], nextCursor: null });
    renderReviewAt('/review?view=runs');
    expect(await screen.findByText('No runs imported yet.')).toBeTruthy();
    expect(screen.queryByText('No runs match these filters.')).toBeNull();
  });

  it('shows a filtered-empty state with Clear filters that preserves the view', async () => {
    const user = userEvent.setup();
    reviewRuns.mockResolvedValue({ runs: [], nextCursor: null });
    renderReviewAt('/review?view=runs&tag=high_vig_market');
    expect(await screen.findByText('No runs match these filters.')).toBeTruthy();
    expect(screen.queryByText('No runs imported yet.')).toBeNull();
    expect(screen.getByText('All grades')).toBeTruthy();
    expect(screen.queryByText('Needs attention')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('No runs imported yet.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Runs' })).toBeTruthy();
    // Clear filters drops the filter keys but keeps ?view= in the URL.
    const search = screen.getByTestId('location-search').textContent ?? '';
    expect(search).toContain('view=runs');
    expect(search).not.toContain('tag=');
  });
});

describe('Runs table', () => {
  it('puts each save on one row', async () => {
    reviewRuns.mockResolvedValue({
      runs: [
        {
          runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          savedAt: '2026-12-21T18:00:00Z',
          slateDay: '2026-12-21',
          oddsDay: null,
          model: 'jev',
          oddsSource: null,
          gradeState: 'partial',
          provenance: 'saved',
          riskLevel: 50,
          policyVersion: null,
          wins: 0,
          losses: 1,
          pushes: 0,
          voids: 0,
          pending: 3,
          shadowWins: 1,
          shadowLosses: 2,
          unmatched: 4,
          netUnits: -1,
          parlayWins: 0,
          parlayLosses: 1,
          tagCount: 1,
          criticalTags: 0,
          sports: ['Football', 'Hockey'],
          topTags: ['calibration_gap'],
        },
      ],
      nextCursor: null,
    });
    renderReviewAt('/review?view=runs');
    const link = await screen.findByRole('link', { name: 'Open review: 2026-12-21 Jev, Partial' });
    const row = link.closest('tr');
    expect(row).toBeTruthy();
    expect(row?.textContent).toContain('Football, Hockey');
    expect(row?.textContent).toContain('Calibration gap');
    expect(row?.textContent).toContain('0W–1L');
    expect(row?.textContent).toContain('-1.0');
    expect(screen.getByRole('columnheader', { name: 'Need a match' })).toBeTruthy();
    expect(within(row as HTMLElement).getByText('4')).toBeTruthy();
    expect(within(row as HTMLElement).getByText('3')).toBeTruthy();
  });
});

describe('Playbook export', () => {
  it('downloads the playbook markdown', async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:playbook';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    reviewRuns.mockResolvedValue({ runs: [] });
    reviewLessons.mockResolvedValue({ lessons: [] });
    reviewPlaybook.mockResolvedValue({
      lessons: [
        {
          title: 'Skip dogs',
          body: 'Watch the price.',
          status: 'open',
          category: 'calibration',
          targetArea: 'odds-filter',
          appliedRef: null,
        },
      ],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/review']}>{children}</MemoryRouter>
      </QueryClientProvider>
    );
    render(<ReviewPage />, { wrapper });
    await user.click(screen.getByRole('tab', { name: 'Playbook' }));
    await user.click(screen.getByRole('button', { name: 'Export playbook' }));
    expect(await screen.findByText('Playbook downloaded.')).toBeTruthy();
    expect(downloads).toEqual(['PLAYBOOK.md']);
    const text = await blobs[0]?.text();
    expect(text).toContain('# Playbook');
    expect(text).toContain('### Skip dogs');
    expect(text).toContain('Watch the price.');
  });

  it('patches a lesson status from the playbook', async () => {
    const user = userEvent.setup();
    reviewRuns.mockResolvedValue({ runs: [] });
    reviewLessons.mockResolvedValue({
      lessons: [
        {
          lessonId: 'les_aaaaaaaaaaaaaaaa',
          title: 'Skip dogs',
          body: 'Watch the price.',
          status: 'open',
          category: 'calibration',
          targetArea: 'odds-filter',
          appliedRef: null,
          scope: {},
          evidenceCount: 3,
          validation: null,
          origin: 'human',
          runIds: [],
          validatable: false,
          validateReason: 'Needs a holdout.',
        },
      ],
    });
    reviewPlaybook.mockResolvedValue({ lessons: [] });
    patchReviewLesson.mockResolvedValue({});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/review']}>{children}</MemoryRouter>
      </QueryClientProvider>
    );
    render(<ReviewPage />, { wrapper });
    await user.click(screen.getByRole('tab', { name: 'Playbook' }));
    await user.selectOptions(await screen.findByLabelText('Status'), 'rejected');
    await user.click(screen.getByRole('button', { name: 'Save status' }));
    expect(await screen.findByText('Lesson saved.')).toBeTruthy();
    expect(patchReviewLesson).toHaveBeenCalledWith('les_aaaaaaaaaaaaaaaa', { status: 'rejected' });
  });
});
