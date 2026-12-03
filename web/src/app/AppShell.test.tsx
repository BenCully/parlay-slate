import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilitiesDto } from '../../../shared/contracts.js';
import { MotionProvider } from '../motion/preferences';
import { AppShell } from './AppShell';

const api = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  rememberSession: vi.fn(),
}));

vi.mock('./api', () => api);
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
  submissionTtlMs: 1000,
  clockSkewMs: 0,
  curl: 'present',
  playwright: 'present',
  storage: 'ready',
};

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <MotionProvider>{children}</MotionProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<AppShell><p>Home</p></AppShell>, { wrapper });
}

afterEach(() => {
  cleanup();
  api.bootstrap.mockReset();
});

describe('Sign out', () => {
  it('stays off the menu when the server has no account', async () => {
    api.bootstrap.mockResolvedValue(caps);
    renderShell();
    expect(await screen.findByRole('link', { name: 'Slate' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Sign out' })).toBeNull();
  });

  it('posts sign-out from the account control', async () => {
    api.bootstrap.mockResolvedValue({ ...caps, accountEmail: 'ben@example.com' });
    renderShell();
    expect(await screen.findByText('ben@example.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Sign out' })).toBeNull();
  });
});
