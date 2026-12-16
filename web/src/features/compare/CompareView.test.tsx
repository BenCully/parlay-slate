import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompareDto, RunSummaryDto } from '../../../../shared/contracts.js';
import { MotionProvider } from '../../motion/preferences';
import { ComparePage } from './CompareView';

const api = vi.hoisted(() => ({
  runs: vi.fn(),
  compare: vi.fn(),
}));

vi.mock('../../app/api', () => api);

function summary(id: string): RunSummaryDto {
  return {
    id,
    alias: null,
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
    oddsDay: '2026-12-01',
    quoteAt: null,
    quoteAge: null,
    warnings: 0,
    usageKnown: false,
    inputTokens: null,
    outputTokens: null,
    invalid: false,
  };
}

function renderCompare(entry = '/compare') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <MotionProvider>{children}</MotionProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<ComparePage />, { wrapper });
}

afterEach(() => {
  cleanup();
  api.runs.mockReset();
  api.compare.mockReset();
});

describe('ComparePage', () => {
  it('prints a scope mismatch once', async () => {
    const user = userEvent.setup();
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue({
      left: { id: left, label: 'Left', model: 'jev', oddsDay: '2026-12-01', provenance: 'structured', sport: null, league: null },
      right: { id: right, label: 'Right', model: 'jev', oddsDay: '2026-12-06', provenance: 'structured', sport: null, league: null },
      inputMismatch: ['The saved sports differ.'],
      agreement: { comparable: 0, agreed: 0, rate: null, reason: 'Nothing overlaps.' },
      rows: [],
    } satisfies CompareDto);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MotionProvider>{children}</MotionProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    render(<ComparePage />, { wrapper });
    await screen.findAllByRole('option', { name: /aaaa/ });
    await user.selectOptions(screen.getByLabelText('Left run'), left);
    await user.selectOptions(screen.getByLabelText('Right run'), right);
    expect(await screen.findAllByText('The saved sports differ.')).toHaveLength(1);
  });

  it('preselects the left run from the URL', async () => {
    const user = userEvent.setup();
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue({
      left: { id: left, label: 'Left', model: 'jev', oddsDay: '2026-12-01', provenance: 'structured', sport: null, league: null },
      right: { id: right, label: 'Right', model: 'jev', oddsDay: '2026-12-06', provenance: 'structured', sport: null, league: null },
      inputMismatch: ['The saved sports differ.'],
      agreement: { comparable: 0, agreed: 0, rate: null, reason: 'Nothing overlaps.' },
      rows: [],
    } satisfies CompareDto);
    renderCompare(`/compare?left=${left}`);
    await screen.findAllByRole('option', { name: /aaaa/ });
    expect((screen.getByLabelText('Left run') as HTMLSelectElement).value).toBe(left);
    expect(api.compare).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Right run'), right);
    expect(await screen.findAllByText('The saved sports differ.')).toHaveLength(1);
  });
});
