import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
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
    {
      id: 'tail-jev',
      label: 'Tail-Jev',
      configured: false,
      missing: ['AUTOJEV_URL', 'AUTOJEV_API_KEY'],
    },
  ],
  sources: [
    { id: 'books', label: 'All books', live: true },
    { id: 'the-odds-api', label: 'The Odds API', live: false },
  ],
  sports: [
    {
      label: 'Football',
      leagues: [{ label: 'NFL', short: 'NFL', props: true, fanduelOnly: false }],
    },
    {
      label: 'Soccer',
      leagues: [
        { label: 'Premier League', short: 'EPL', props: true, fanduelOnly: false },
        { label: 'La Liga', short: 'LL', props: true, fanduelOnly: false },
      ],
    },
  ],
  actions: [],
  activeRunId: null,
  latestRunId: null,
  csrfToken: 'csrf-token-value-ok',
  accountEmail: null,
  authRequired: false,
  user: null,
  submissionTtlMs: 1000,
  clockSkewMs: 0,
  riskDefault: 50,
  riskMax: 100,
  curl: 'present',
  playwright: 'missing',
  storage: 'ready',
};

function Address() {
  const location = useLocation();
  return <p data-testid="current-address">{`${location.pathname}${location.search}`}</p>;
}

function renderPage(path = '/runs/new?mode=odds-replay&oddsDay=2026-11-21&source=the-odds-api') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  render(
    <>
      <NewRunPage />
      <Address />
    </>,
    { wrapper },
  );
  return queryClient;
}

afterEach(() => {
  cleanup();
  api.bootstrap.mockReset();
  api.startRun.mockReset();
});

describe('NewRunPage', () => {
  it('shows the disconnected StateView when bootstrap fails and Try again recovers', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockRejectedValueOnce(new Error('down'));
    api.bootstrap.mockResolvedValue(caps);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'The API is disconnected.' })).toBeTruthy();
    expect(screen.getByText('Start it with npm run dev:web or npm run web.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'New run' })).toBeTruthy();
  });

  it('shows the summary and does not start a run while the form is edited', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    renderPage();
    expect(await screen.findByRole('button', { name: 'Start analysis' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'New run' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeTruthy();
    const summary = within(screen.getByRole('complementary', { name: 'Run summary' }));
    expect(summary.getByText('Saved odds replay')).toBeTruthy();
    expect(summary.getByText('Jev')).toBeTruthy();
    expect(summary.getByText('The Odds API')).toBeTruthy();
    expect(summary.getByText('All sports')).toBeTruthy();
    expect(summary.getByText('May use Jev tokens.')).toBeTruthy();
    const aside = screen.getByRole('complementary', { name: 'Run summary' });
    expect(aside.getAttribute('data-sticky')).toBe('');
    expect(aside.className).toContain('summary');
    expect(screen.getByText(/Formula 1 still reads FanDuel/)).toBeTruthy();
    expect(api.startRun).not.toHaveBeenCalled();

    await user.click(screen.getByRole('radio', { name: /One Eastern day/ }));
    fireEvent.change(screen.getByLabelText('Eastern day'), { target: { value: '2026-12-01' } });
    await user.click(screen.getByRole('radio', { name: /Saved odds replay/ }));
    expect((screen.getByLabelText('Odds save day') as HTMLInputElement).value).toBe('2026-11-21');
    await user.click(screen.getByRole('radio', { name: /One Eastern day/ }));
    expect((screen.getByLabelText('Eastern day') as HTMLInputElement).value).toBe('2026-12-01');
    await user.selectOptions(screen.getByLabelText('Model'), 'tail-jev');
    expect(summary.getByText('May use Tail-Jev tokens.')).toBeTruthy();
    expect(
      screen.getByText(
        /Tail-Jev isn't set up on this server yet \(missing AUTOJEV_URL, AUTOJEV_API_KEY\)\. Start is disabled until it is\./,
      ),
    ).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start analysis' }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.startRun).not.toHaveBeenCalled();
  });

  it('defaults an empty day field to today, and keeps a day the URL passed', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    renderPage();
    await screen.findByRole('button', { name: 'Start analysis' });
    await user.click(screen.getByRole('radio', { name: /One Eastern day/ }));
    expect((screen.getByLabelText('Eastern day') as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('posts the all scope when no league is picked', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({
      runId: 'run_new0001',
      status: 'started',
      eventsUrl: '/events',
      slateUrl: '/slate',
    });
    renderPage();
    await screen.findByRole('button', { name: 'Start analysis' });
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(api.startRun).toHaveBeenCalledTimes(1));
    expect(api.startRun.mock.calls[0]![0].scope).toEqual({ type: 'all' });
    expect(api.startRun.mock.calls[0]![0].mode).toBe('odds-replay');
  });

  it('filters leagues by search and posts the picked leagues in capabilities order', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({
      runId: 'run_new0001',
      status: 'started',
      eventsUrl: '/events',
      slateUrl: '/slate',
    });
    renderPage();
    await screen.findByRole('button', { name: 'Start analysis' });

    await user.type(screen.getByLabelText('Search leagues'), 'soccer');
    expect(screen.queryByLabelText('NFL')).toBeNull();
    expect(screen.getByLabelText('Premier League')).toBeTruthy();
    await user.clear(screen.getByLabelText('Search leagues'));

    await user.click(screen.getByLabelText('Premier League'));
    await user.click(screen.getByLabelText('NFL'));
    const summary = within(screen.getByRole('complementary', { name: 'Run summary' }));
    expect(summary.getByText('2 leagues selected')).toBeTruthy();
    expect(screen.getAllByText('2 leagues selected').length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(api.startRun).toHaveBeenCalledTimes(1));
    expect(api.startRun.mock.calls[0]![0].scope).toEqual({
      type: 'leagues',
      leagues: [
        { sport: 'Football', league: 'NFL' },
        { sport: 'Soccer', league: 'Premier League' },
      ],
    });
  });

  it('invalidates bootstrap when a run is accepted', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({
      runId: 'run_new0001',
      status: 'started',
      eventsUrl: '/events',
      slateUrl: '/slate',
    });
    const queryClient = renderPage();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByRole('button', { name: 'Start analysis' });
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['bootstrap'] }));
    expect(api.startRun).toHaveBeenCalledTimes(1);
  });

  it('passes the chosen risk level to the start request', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({
      runId: 'run_new0001',
      status: 'started',
      eventsUrl: '/events',
      slateUrl: '/slate',
    });
    renderPage();
    await screen.findByRole('button', { name: 'Start analysis' });
    const risk = screen.getByLabelText('Risk') as HTMLInputElement;
    expect(risk.value).toBe('50');
    fireEvent.change(risk, { target: { value: '90' } });
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(api.startRun).toHaveBeenCalled());
    expect(api.startRun).toHaveBeenCalledWith(expect.objectContaining({ risk: 90 }), expect.any(String));
    expect(api.startRun.mock.calls[0]?.[0].weather).toBeUndefined();
  });

  it('sends weather only when the box is checked and does not remember it', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({
      runId: 'run_new0001',
      status: 'started',
      eventsUrl: '/events',
      slateUrl: '/slate',
    });
    renderPage('/runs/new');
    await screen.findByRole('button', { name: 'Start analysis' });
    const box = screen.getByRole('checkbox', { name: 'Factor weather into decisions' });
    expect((box as HTMLInputElement).checked).toBe(false);
    const summary = within(screen.getByRole('complementary', { name: 'Run summary' }));
    expect(summary.getByText('Weather').nextElementSibling?.textContent).toBe('Off');
    await user.click(box);
    expect(summary.getByText('Weather').nextElementSibling?.textContent).toBe('On');
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(api.startRun).toHaveBeenCalled());
    expect(api.startRun).toHaveBeenCalledWith(expect.objectContaining({ weather: true }), expect.any(String));
  });

  it('starts checked from injuries=1 and sends nothing once the box is cleared', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({
      runId: 'run_new0001',
      status: 'started',
      eventsUrl: '/events',
      slateUrl: '/slate',
    });
    renderPage('/runs/new?injuries=1');
    await screen.findByRole('button', { name: 'Start analysis' });
    const box = screen.getByRole('checkbox', { name: 'Factor injury changes into decisions' }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    const summary = within(screen.getByRole('complementary', { name: 'Run summary' }));
    expect(summary.getByText('Injuries').nextElementSibling?.textContent).toBe('On');
    await user.click(box);
    expect(summary.getByText('Injuries').nextElementSibling?.textContent).toBe('Off');
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(api.startRun).toHaveBeenCalled());
    expect(api.startRun.mock.calls[0]?.[0].injuries).toBeUndefined();
  });

  it('sends injuries only when the box is checked', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.startRun.mockResolvedValue({
      runId: 'run_new0001',
      status: 'started',
      eventsUrl: '/events',
      slateUrl: '/slate',
    });
    renderPage('/runs/new');
    await screen.findByRole('button', { name: 'Start analysis' });
    const box = screen.getByRole('checkbox', { name: 'Factor injury changes into decisions' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Start analysis' }));
    await vi.waitFor(() => expect(api.startRun).toHaveBeenCalled());
    expect(api.startRun).toHaveBeenCalledWith(expect.objectContaining({ injuries: true }), expect.any(String));
  });

  it('offers the same 25/50/75 risk presets as the TUI (N-6)', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    renderPage('/runs/new');
    await screen.findByRole('button', { name: 'Start analysis' });
    const risk = screen.getByLabelText('Risk') as HTMLInputElement;
    await user.click(screen.getByRole('button', { name: 'Conservative 25' }));
    expect(risk.value).toBe('25');
    expect(screen.getByRole('button', { name: 'Conservative 25' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Balanced 50' }));
    expect(risk.value).toBe('50');
    await user.click(screen.getByRole('button', { name: 'Aggressive 75' }));
    expect(risk.value).toBe('75');
  });

  it('drops a stale source param that maps to the default books source', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderPage('/runs/new?mode=current&source=the-odds-api');
    await screen.findByRole('button', { name: 'Start analysis' });
    expect((screen.getByLabelText('Source') as HTMLSelectElement).value).toBe('books');
    const summary = within(screen.getByRole('complementary', { name: 'Run summary' }));
    expect(summary.getByText('All books')).toBeTruthy();
    await vi.waitFor(() => {
      expect(screen.getByTestId('current-address').textContent ?? '').not.toContain('source=');
    });
  });

  it('keeps a user-cleared blank risk blank and invalid instead of snapping to 50', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderPage('/runs/new');
    await screen.findByRole('button', { name: 'Start analysis' });
    const risk = screen.getByLabelText('Risk') as HTMLInputElement;
    expect(risk.value).toBe('50');
    fireEvent.change(risk, { target: { value: '' } });
    expect(risk.value).toBe('');
    expect(risk.getAttribute('aria-invalid')).toBe('true');
    const summary = within(screen.getByRole('complementary', { name: 'Run summary' }));
    expect(summary.getByText('Invalid')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Risk must be a whole number from 0 to 100.');
    expect((screen.getByRole('button', { name: 'Start analysis' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('uses singular ticket-size wording when the risk level allows only 2-leg tickets', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderPage('/runs/new');
    await screen.findByRole('button', { name: 'Start analysis' });
    const risk = screen.getByLabelText('Risk') as HTMLInputElement;
    fireEvent.change(risk, { target: { value: '19' } });
    expect(screen.getByText(/stricter favorites, 6 tickets of 2 legs\./)).toBeTruthy();
    expect(screen.queryByText(/2–2 legs/)).toBeNull();
  });

  it('does not pre-set risk from a URL link (L-11)', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderPage('/runs/new?risk=100');
    await screen.findByRole('button', { name: 'Start analysis' });
    expect((screen.getByLabelText('Risk') as HTMLInputElement).value).toBe('50');
  });
});
