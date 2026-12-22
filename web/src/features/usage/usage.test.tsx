import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UserUsageAccountDto, UserUsageDto } from '../../../../shared/user-usage.js';
import { UsagePage } from './UsagePage';

const userUsage = vi.hoisted(() => vi.fn());
const ApiError = vi.hoisted(
  () =>
    class ApiError extends Error {
      status = 0;
      code = 'INTERNAL';
      constructor(status: number, code: string, message: string) {
        super(message);
        this.status = status;
        this.code = code;
      }
    },
);

vi.mock('../../app/api', () => ({
  userUsage,
  ApiError,
}));

function account(over: Partial<UserUsageAccountDto> = {}): UserUsageAccountDto {
  return {
    userId: 'user-ada',
    displayName: 'Ada',
    email: 'ada@example.com',
    accountStatus: 'active',
    hasAvatar: true,
    avatarRevision: 'rev-ada',
    memberSince: '2026-12-01T00:00:00.000Z',
    lastLoginAt: '2026-12-20T12:00:00.000Z',
    signIns: 4,
    runs: 2,
    succeeded: 1,
    partial: 1,
    failed: 0,
    other: 0,
    inputTokens: 1200,
    outputTokens: 80,
    firstRunAt: '2026-12-10T00:00:00.000Z',
    lastRunAt: '2026-12-20T18:00:00.000Z',
    models: [{ label: 'Jev', runs: 2 }],
    sports: [{ label: 'Football', runs: 2 }],
    days: [{ day: '2026-12-20', runs: 1, inputTokens: 1000 }],
    recent: [
      {
        id: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        at: '2026-12-20T18:00:00.000Z',
        status: 'succeeded',
        modelLabel: 'Jev',
        sourceLabel: 'All books',
        scopeLabel: 'Football',
        inputTokens: 1000,
        outputTokens: 40,
      },
    ],
    ...over,
  };
}

function report(over: Partial<UserUsageDto> = {}): UserUsageDto {
  return {
    generatedAt: '2026-12-20T18:00:00.000Z',
    range: 'all',
    accountsConfigured: true,
    omittedAccounts: 0,
    failedSignIns: 0,
    totals: {
      accounts: 1,
      activeAccounts: 1,
      runs: 3,
      attributedRuns: 2,
      unattributedRuns: 1,
      inputTokens: 1300,
      outputTokens: 90,
      runsWithUsage: 2,
      signIns: 4,
    },
    users: [account()],
    unattributed: account({
      userId: null,
      displayName: null,
      email: null,
      accountStatus: 'unrecorded',
      hasAvatar: false,
      avatarRevision: null,
      memberSince: null,
      lastLoginAt: null,
      signIns: 0,
      runs: 1,
      succeeded: 0,
      partial: 0,
      failed: 1,
      inputTokens: 100,
      outputTokens: 10,
      recent: [],
      models: [],
      sports: [],
      days: [],
    }),
    ...over,
  };
}

function renderPage(path = '/user-analytics') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/user-analytics" element={children} />
          <Route path="/runs/:runId" element={<p>Run page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<UsagePage />, { wrapper });
}

afterEach(() => {
  cleanup();
  userUsage.mockReset();
});

describe('User analytics', () => {
  it('shows each account, the unsigned runs, and the selected run', async () => {
    userUsage.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('combobox', { name: 'Range' })).toBeTruthy();
    // The header and Range filter stay mounted while the report swaps in, so
    // wait on the report itself before reading the rows.
    expect(await screen.findByRole('button', { name: /Ada/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Not recorded/ })).toBeTruthy();
    expect(screen.getByText('1,200 in · 80 out')).toBeTruthy();
    expect(screen.getByText(/saved before an account was recorded/)).toBeTruthy();
    const photo = document.querySelector('img');
    expect(photo?.getAttribute('src')).toBe('/api/v1/actors/user-ada/avatar?v=rev-ada');
    const open = document.querySelector('a[href="/runs/run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]');
    if (!open) throw new Error('missing run link');
    await user.click(open);
    expect(await screen.findByText('Run page')).toBeTruthy();
  });

  it('asks for the selected range', async () => {
    userUsage.mockImplementation(async (range: string) => report({ range: range as UserUsageDto['range'] }));
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('combobox', { name: 'Range' })).toBeTruthy();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Range' }), '30');
    expect(userUsage).toHaveBeenLastCalledWith('30', 'America/New_York');
  });

  it('explains an empty record', async () => {
    userUsage.mockResolvedValue(
      report({
        totals: {
          accounts: 0,
          activeAccounts: 0,
          runs: 0,
          attributedRuns: 0,
          unattributedRuns: 0,
          inputTokens: 0,
          outputTokens: 0,
          runsWithUsage: 0,
          signIns: 0,
        },
        users: [],
        unattributed: null,
      }),
    );
    renderPage();
    expect(await screen.findByRole('combobox', { name: 'Range' })).toBeTruthy();
    expect(await screen.findByText('No usage recorded yet.')).toBeTruthy();
  });

  it('shows the request error', async () => {
    userUsage.mockRejectedValue(new ApiError(503, 'UNAVAILABLE', 'Usage is offline.'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Usage is offline.')).toBeTruthy();
  });
});
