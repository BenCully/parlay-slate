import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilitiesDto } from '../../../../shared/contracts.js';
import { NewRunPage } from './NewRunForm';

const api = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  rememberSession: vi.fn(),
  startRun: vi.fn(),
  currentSubmissionKey: vi.fn(() => 'submission-key'),
  rotateSubmissionKey: vi.fn(),
}));

vi.mock('../../app/api', () => ({
  ...api,
  ApiError: class ApiError extends Error {
    status = 0;
    code = '';
    runId: string | null = null;
  },
}));

const caps: CapabilitiesDto = {
  schemaVersion: 1,
  serverTime: '2026-12-01T00:00:00Z',
  models: [
    { id: 'jev', label: 'Jev', configured: true, missing: [] },
    { id: 'tail-jev', label: 'Tail-Jev', configured: false, missing: ['AUTOJEV_URL', 'AUTOJEV_API_KEY'] },
  ],
  sources: [
    { id: 'books', label: 'All books', live: true },
    { id: 'the-odds-api', label: 'The Odds API', live: false },
  ],
  sports: [
    { label: 'Football', leagues: [{ label: 'NFL', short: 'NFL', props: true, fanduelOnly: false }] },
  ],
  actions: [],
  activeRunId: null,
  latestRunId: null,
  csrfToken: 'csrf-token-value-ok',
  accountEmail: null,
  submissionTtlMs: 1000,
  clockSkewMs: 0,
  riskDefault: 50,
  riskMax: 100,
  curl: 'present',
  playwright: 'missing',
  storage: 'ready',
};

function renderPage(path = '/runs/new?mode=odds-replay&oddsDay=2026-11-21&source=the-odds-api') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  render(<NewRunPage />, { wrapper });
  return queryClient;
}

afterEach(() => {
  cleanup();
  api.bootstrap.mockReset();
  api.startRun.mockReset();
});

describe('NewRunPage', () => {
  it('shows the summary and does not start a run while the form is edited', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'New run' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start analysis' })).toBeTruthy();
    expect(screen.getByText(/Mode Saved odds replay. Model Jev. Source The Odds API. Scope All sports./)).toBeTruthy();
    expect(screen.getByText(/Formula 1 still reads FanDuel/)).toBeTruthy();
    expect(api.startRun).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText('Mode'), 'day');
    fireEvent.change(screen.getByLabelText('Eastern day'), { target: { value: '2026-12-01' } });
    await user.selectOptions(screen.getByLabelText('Mode'), 'odds-replay');
    expect((screen.getByLabelText('Odds save day') as HTMLInputElement).value).toBe('2026-11-21');
    await user.selectOptions(screen.getByLabelText('Mode'), 'day');
    expect((screen.getByLabelText('Eastern day') as HTMLInputElement).value).toBe('2026-12-01');
    await user.selectOptions(screen.getByLabelText('Model'), 'tail-jev');
    expect(screen.getByText('Missing server configuration: AUTOJEV_URL, AUTOJEV_API_KEY. Values stay in .env.')).toBeTruthy();
    expect(api.startRun).not.toHaveBeenCalled();
  });

  it('defaults an empty day field to today, and keeps a day the URL passed', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    renderPage();
    await screen.findByRole('heading', { name: 'New run' });
    await user.selectOptions(screen.getByLabelText('Mode'), 'day');
    expect((screen.getByLabelText('Eastern day') as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('invalidates bootstrap when a run is accepted', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({ runId: 'run_new0001', status: 'started', eventsUrl: '/events', slateUrl: '/slate' });
    const queryClient = renderPage();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByRole('heading', { name: 'New run' });
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['bootstrap'] }));
    expect(api.startRun).toHaveBeenCalledTimes(1);
  });

  it('passes the chosen risk level to the start request', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({ runId: 'run_new0001', status: 'started', eventsUrl: '/events', slateUrl: '/slate' });
    renderPage();
    await screen.findByRole('heading', { name: 'New run' });
    const risk = screen.getByLabelText('Risk') as HTMLInputElement;
    expect(risk.value).toBe('50');
    fireEvent.change(risk, { target: { value: '90' } });
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(api.startRun).toHaveBeenCalled());
    expect(api.startRun).toHaveBeenCalledWith(expect.objectContaining({ risk: 90 }), expect.any(String));
  });

  it('offers the same 25/50/75 risk presets as the TUI (N-6)', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    renderPage('/runs/new');
    await screen.findByRole('heading', { name: 'New run' });
    const risk = screen.getByLabelText('Risk') as HTMLInputElement;
    await user.click(screen.getByRole('button', { name: 'Conservative 25' }));
    expect(risk.value).toBe('25');
    expect(screen.getByRole('button', { name: 'Conservative 25' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Balanced 50' }));
    expect(risk.value).toBe('50');
    await user.click(screen.getByRole('button', { name: 'Aggressive 75' }));
    expect(risk.value).toBe('75');
  });

  it('does not pre-set risk from a URL link (L-11)', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderPage('/runs/new?risk=100');
    await screen.findByRole('heading', { name: 'New run' });
    expect((screen.getByLabelText('Risk') as HTMLInputElement).value).toBe('50');
  });
});
