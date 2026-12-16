import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionProvider } from '../../motion/preferences';
import { RunReviewPage } from './RunReviewPage';

const reviewRun = vi.hoisted(() => vi.fn());
const saveRunNotes = vi.hoisted(() => vi.fn(async () => ({ notes: '', updatedAt: '2026-12-13T00:00:00Z' })));

vi.mock('../../app/api', async () => {
  const actual = await vi.importActual<typeof import('../../app/api')>('../../app/api');
  return { ...actual, reviewRun, saveRunNotes };
});

function run(id: string, notes: string) {
  return {
    run: {
      runId: id, savedAt: '2026-12-01T00:00:00Z', slateDay: '2026-12-01', oddsDay: null, model: 'jev', oddsSource: 'books',
      gradeState: 'graded', promptVersions: null, wins: 0, losses: 5, pushes: 0, voids: 0, pending: 0,
      shadowWins: 0, shadowLosses: 1, netUnits: -5, parlayWins: 0, parlayLosses: 0,
      gates: { favoriteMin: 0.6, rerankMin: 0.6, topK: 8, verifyMin: 0.8 },
    },
    legs: [],
    parlays: [],
    layerA: null,
    critiques: [],
    notes,
    notesUpdatedAt: null,
  };
}

function Jump({ to }: { to: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(to)}>Open next run</button>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MotionProvider>
        <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
      </MotionProvider>
    </QueryClientProvider>
  );
  return render(
    <Routes>
      <Route path="/review/runs/:runId" element={<><RunReviewPage /><Jump to="/review/runs/run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" /></>} />
    </Routes>,
    { wrapper },
  );
}

afterEach(() => {
  cleanup();
  reviewRun.mockReset();
  saveRunNotes.mockClear();
});

describe('Run notes', () => {
  it('clears a note, reports Saved, and does not keep it on the next run', async () => {
    const user = userEvent.setup();
    reviewRun.mockImplementation(async (id: string) => run(id, id.endsWith('a') ? 'Keep this' : 'Second note'));
    const first = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    renderAt(`/review/runs/${first}`);
    const box = await screen.findByDisplayValue('Keep this');
    await user.clear(box);
    expect((box as HTMLTextAreaElement).value).toBe('');
    await user.tab();
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(saveRunNotes).toHaveBeenCalledWith(first, '');
    await user.click(screen.getByRole('button', { name: 'Open next run' }));
    expect(await screen.findByDisplayValue('Second note')).toBeTruthy();
    expect(screen.queryByDisplayValue('Keep this')).toBeNull();
  });

  it('shows Not saved when the note write fails', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(run(id, 'Keep this'));
    saveRunNotes.mockRejectedValueOnce(new Error('nope'));
    renderAt(`/review/runs/${id}`);
    const box = await screen.findByDisplayValue('Keep this');
    await user.clear(box);
    box.blur();
    expect(await screen.findByText('Not saved')).toBeTruthy();
  });

  it('shows Pre-risk for a slate with no risk block and Risk for a numbered run', async () => {
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(run(id, ''));
    renderAt(`/review/runs/${id}`);
    expect(await screen.findByText(/Pre-risk/)).toBeTruthy();
    reviewRun.mockResolvedValue({
      ...run(id, ''),
      run: { ...run(id, '').run, gates: { risk: 25, policyVersion: '1', favoriteMin: 0.65, rerankMin: 0.65, topK: 7, verifyMin: 0.85 } },
    });
    cleanup();
    renderAt(`/review/runs/${id}`);
    expect(await screen.findByText(/Risk 25/)).toBeTruthy();
  });
});
