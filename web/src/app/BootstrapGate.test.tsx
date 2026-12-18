import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilitiesDto } from '../../../shared/contracts.js';
import { App } from './App';

const api = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  rememberSession: vi.fn(),
}));

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return { ...actual, bootstrap: api.bootstrap, rememberSession: api.rememberSession };
});
vi.mock('../features/runs/use-run-events', () => ({
  useRunEvents: () => ({
    progress: { message: '', stage: '', sport: null, league: null, completed: 0, total: 0 },
    disconnected: false,
    leagues: new Map(),
  }),
}));
vi.mock('./RailWidget', () => ({ RailWidget: () => null }));

const caps: CapabilitiesDto = {
  schemaVersion: 1,
  serverTime: '2026-12-02T00:00:00Z',
  models: [],
  sources: [],
  sports: [],
  actions: [],
  activeRunId: null,
  latestRunId: null,
  csrfToken: 'csrf-token-value-ok',
  accountEmail: null,
  authRequired: false,
  user: null,
  submissionTtlMs: 1000,
  clockSkewMs: 0,
  curl: 'present',
  playwright: 'present',
  storage: 'ready',
  riskDefault: 50,
  riskMax: 100,
};

function renderApp(path = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(<App />, { wrapper });
}

afterEach(() => {
  cleanup();
  api.bootstrap.mockReset();
});

describe('Bootstrap gate on Home', () => {
  it('shows the disconnected StateView instead of the banner, and Try again recovers', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockRejectedValueOnce(new Error('down'));
    api.bootstrap.mockResolvedValue(caps);
    renderApp('/');

    expect(await screen.findByRole('heading', { level: 2, name: 'The API is disconnected.' })).toBeTruthy();
    expect(screen.getByText('Start it with npm run dev:web or npm run web.')).toBeTruthy();
    expect(screen.getAllByText('The API is disconnected.')).toHaveLength(1);
    expect(screen.queryByText('The API is disconnected. Start it with npm run dev:web or npm run web.')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'No slate saved yet' })).toBeTruthy();
  });
});
