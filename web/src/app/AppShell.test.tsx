import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilitiesDto } from '../../../shared/contracts.js';
import { setDeveloperMode } from '../features/settings/developer-mode';
import { MotionProvider } from '../motion/preferences';
import { AppShell, isBootGated, pageTitle } from './AppShell';

const api = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  rememberSession: vi.fn(),
}));

const runEvents = vi.hoisted(() => ({
  useRunEvents: vi.fn(() => ({
    progress: { message: '', stage: '', sport: 'Football', league: 'NFL', completed: 0, total: 1 },
    disconnected: false,
  })),
}));

vi.mock('./api', () => api);
vi.mock('../features/runs/use-run-events', () => runEvents);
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
  riskDefault: 50,
  riskMax: 100,
  curl: 'present',
  playwright: 'present',
  storage: 'ready',
};

function renderShell(path = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <MotionProvider>{children}</MotionProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(
    <AppShell>
      <p>Home</p>
    </AppShell>,
    { wrapper },
  );
}

afterEach(() => {
  cleanup();
  api.bootstrap.mockReset();
  setDeveloperMode(false);
});

describe('Page title', () => {
  it('names each screen and shortens the run id', () => {
    expect(pageTitle('/')).toBe('Slate');
    expect(pageTitle('/parlay-intelligence')).toBe('Parlay intelligence');
    expect(pageTitle('/parlay-intelligence/slip_0123456789abcdef')).toBe('Parlay intelligence');
    expect(pageTitle('/runs')).toBe('Runs');
    expect(pageTitle('/runs/new')).toBe('New run');
    expect(pageTitle('/runs/run_abcdef0123456789abcdef0123456789')).toBe('Run 456789');
    expect(pageTitle('/compare')).toBe('Compare');
    expect(pageTitle('/saved-odds')).toBe('Saved odds');
    expect(pageTitle('/settings')).toBe('Settings');
    expect(pageTitle('/settings/ui-lab')).toBe('UI lab');
    expect(pageTitle('/analytics')).toBe('Analytics');
    expect(pageTitle('/user-analytics')).toBe('User analytics');
    expect(pageTitle('/analytics/hockey')).toBe('Analytics · Hockey');
    expect(pageTitle('/review')).toBe('Review');
    expect(pageTitle('/review/runs/run_abcdef0123456789abcdef0123456789')).toBe('Review · run 456789');
    expect(pageTitle('/does-not-exist')).toBe('Page not found');
    expect(pageTitle('/runs/a/b')).toBe('Page not found');
    expect(pageTitle('/parlay-intelligence/a/b')).toBe('Page not found');
  });

  it('writes the title into the document', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderShell('/saved-odds');
    await screen.findByRole('link', { name: 'Saved odds' });
    expect(document.title).toBe('Saved odds · Parlay Slate');
  });
});

describe('Busy banner', () => {
  it('names the sport the worker is on while the run page is elsewhere', async () => {
    api.bootstrap.mockResolvedValue({
      ...caps,
      activeRunId: 'run_abcdef0123456789abcdef0123456789',
    });
    renderShell('/compare');
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByText('Football · NFL')).toBeTruthy();
    expect(runEvents.useRunEvents).toHaveBeenLastCalledWith('run_abcdef0123456789abcdef0123456789', true);
  });

  it('stays off the run page so the page keeps its own event stream', async () => {
    api.bootstrap.mockResolvedValue({
      ...caps,
      activeRunId: 'run_abcdef0123456789abcdef0123456789',
    });
    renderShell('/runs/run_abcdef0123456789abcdef0123456789');
    await waitFor(() =>
      expect(runEvents.useRunEvents).toHaveBeenLastCalledWith('run_abcdef0123456789abcdef0123456789', false),
    );
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('Disconnected banner suppression', () => {
  it('classifies only the boot-gated routes', () => {
    expect(isBootGated('/')).toBe(true);
    expect(isBootGated('/settings')).toBe(true);
    expect(isBootGated('/runs/new')).toBe(true);
    expect(isBootGated('/runs/run_abcdef0123456789abcdef0123456789')).toBe(true);
    expect(isBootGated('/runs')).toBe(false);
    expect(isBootGated('/compare')).toBe(false);
    expect(isBootGated('/analytics')).toBe(false);
  });

  it('keeps the banner on a non-gated route when bootstrap fails', async () => {
    api.bootstrap.mockRejectedValue(new Error('down'));
    renderShell('/compare');
    expect(
      await screen.findByText('The API is disconnected. Start it with npm run dev:web or npm run web.'),
    ).toBeTruthy();
  });

  it('suppresses the banner on a boot-gated route when bootstrap fails', async () => {
    api.bootstrap.mockRejectedValue(new Error('down'));
    renderShell('/');
    await act(async () => undefined);
    await waitFor(() => expect(api.bootstrap).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByText('The API is disconnected. Start it with npm run dev:web or npm run web.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Navigation groups', () => {
  it('keeps Slate, Results, and Utilities in visual order', async () => {
    api.bootstrap.mockResolvedValue({ ...caps, actions: ['review', 'analytics'] });
    renderShell();
    expect(await screen.findByText('Hit ratio by sport')).toBeTruthy();
    expect(screen.getByText('Slate', { selector: 'p' })).toBeTruthy();
    expect(screen.getByText('Results')).toBeTruthy();
    expect(screen.getByText('Utilities')).toBeTruthy();
    expect(screen.getByText('Grade runs & lessons')).toBeTruthy();
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual([
      '#content',
      '/',
      '/parlay-intelligence',
      '/runs',
      '/compare',
      '/saved-odds',
      '/analytics',
      '/user-analytics',
      '/review',
      '/settings',
    ]);
  });

  it('shows UI lab only while developer mode is on', async () => {
    api.bootstrap.mockResolvedValue(caps);
    setDeveloperMode(false);
    const view = renderShell();
    await screen.findByRole('link', { name: 'Settings' });
    expect(screen.queryByRole('link', { name: 'UI lab' })).toBeNull();
    setDeveloperMode(true);
    expect(await screen.findByRole('link', { name: 'UI lab' })).toBeTruthy();
    setDeveloperMode(false);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'UI lab' })).toBeNull());
    view.unmount();
  });

  it('says the review database is off when those actions are missing', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderShell();
    expect(await screen.findByText('Review database is off')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Analytics\./ })).toBeNull();
    expect(screen.getByRole('link', { name: /User analytics/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Review/ })).toBeNull();
  });

  it('hides User analytics from a member-role account', async () => {
    api.bootstrap.mockResolvedValue({
      ...caps,
      actions: ['review', 'analytics'],
      user: {
        userId: 'user-1',
        email: 'ada@example.com',
        displayName: 'Ada',
        role: 'user',
        status: 'active',
        mfaEnabled: false,
        avatarRevision: null,
      },
    });
    renderShell();
    expect(await screen.findByRole('link', { name: /^Analytics\./ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /User analytics/ })).toBeNull();
  });

  it('keeps User analytics for an admin account', async () => {
    api.bootstrap.mockResolvedValue({
      ...caps,
      actions: ['review', 'analytics'],
      user: {
        userId: 'user-1',
        email: 'ben@example.com',
        displayName: 'Ben',
        role: 'admin',
        status: 'active',
        mfaEnabled: false,
        avatarRevision: null,
      },
    });
    renderShell();
    expect(await screen.findByRole('link', { name: /User analytics/ })).toBeTruthy();
  });
});

describe('Sign out', () => {
  it('stays off the menu when the server has no account', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderShell();
    expect(await screen.findByRole('link', { name: 'Slate' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Sign out' })).toBeNull();
  });

  it('shows a profile picture beside the account name', async () => {
    api.bootstrap.mockResolvedValue({
      ...caps,
      user: {
        userId: 'user-1',
        email: 'ben@example.com',
        displayName: 'Ben',
        role: 'user',
        status: 'active',
        mfaEnabled: false,
        avatarRevision: '2026-12-20T00:00:00.000Z',
      },
    });
    const view = renderShell();
    expect(await screen.findByText('Ben')).toBeTruthy();
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe(
      '/auth/api/me/avatar?v=2026-12-20T00%3A00%3A00.000Z',
    );
  });

  it('posts sign-out from the account control', async () => {
    api.bootstrap.mockResolvedValue({ ...caps, accountEmail: 'ben@example.com' });
    renderShell();
    expect(await screen.findByText('ben@example.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Sign out' })).toBeNull();
  });
});
