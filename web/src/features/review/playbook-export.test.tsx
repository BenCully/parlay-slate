import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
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
