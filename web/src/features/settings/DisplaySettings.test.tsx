import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapabilitiesDto } from '../../../../shared/contracts.js';
import { MotionProvider } from '../../motion/preferences';
import { savedClock } from '../format';
import { SettingsPage } from './DisplaySettings';
import { DisplayPrefsProvider, useDisplayPrefs } from './display-prefs';

const api = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  rememberSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('../../app/api', () => api);
vi.mock('../../app/RailWidget', () => ({ RailWidget: () => null }));
vi.mock('../runs/use-run-events', () => ({
  useRunEvents: () => ({
    progress: { message: '', stage: '', sport: null, league: null, completed: 0, total: 0 },
    disconnected: false,
    leagues: new Map(),
  }),
}));

const caps: CapabilitiesDto = {
  schemaVersion: 1,
  serverTime: '2026-12-02T00:00:00Z',
  models: [
    { id: 'jev', label: 'Jev', configured: true, missing: [] },
    {
      id: 'tail-jev',
      label: 'Tail-Jev',
      configured: false,
      missing: ['AUTOJEV_URL', 'AUTOJEV_API_KEY'],
    },
  ],
  sources: [],
  sports: [],
  actions: ['review', 'analytics'],
  activeRunId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  latestRunId: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  csrfToken: 'csrf-token-value-ok',
  accountEmail: null,
  authRequired: false,
  user: null,
  submissionTtlMs: 1000,
  clockSkewMs: 0,
  curl: 'present',
  playwright: 'missing',
  storage: 'ready',
  riskDefault: 50,
  riskMax: 100,
};

const capsWithDiagnostics = {
  ...caps,
  diagnostics: {
    dataRootName: 'parlay-slate-ui-upgrade',
    oddsCacheNewestAt: '2026-11-22T18:00:00Z',
    espnCacheNewestAt: '2026-11-22T18:30:00Z',
  },
} as unknown as CapabilitiesDto;

type MediaState = { matches: boolean; listeners: Set<() => void> };

function installMatchMedia(transparencyReduced = false) {
  const states = new Map<string, MediaState>();
  const ensure = (query: string): MediaState => {
    let state = states.get(query);
    if (!state) {
      state = {
        matches: query === '(prefers-reduced-transparency: reduce)' ? transparencyReduced : false,
        listeners: new Set(),
      };
      states.set(query, state);
    }
    return state;
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      const state = ensure(query);
      return {
        get matches() {
          return state.matches;
        },
        media: query,
        addEventListener(_type: string, listener: () => void) {
          state.listeners.add(listener);
        },
        removeEventListener(_type: string, listener: () => void) {
          state.listeners.delete(listener);
        },
      };
    },
  });
  return {
    setTransparencyReduced(next: boolean) {
      const state = ensure('(prefers-reduced-transparency: reduce)');
      state.matches = next;
      for (const listener of [...state.listeners]) listener();
    },
  };
}

function clearDatasets() {
  delete document.documentElement.dataset.transparency;
  delete document.documentElement.dataset.density;
  delete document.documentElement.dataset.motion;
  delete document.documentElement.dataset.paused;
  document.documentElement.style.scrollBehavior = '';
}

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MotionProvider>
        <DisplayPrefsProvider>{children}</DisplayPrefsProvider>
      </MotionProvider>
    </QueryClientProvider>
  );
  return render(<SettingsPage />, { wrapper });
}

function valueFor(label: string) {
  return screen.getByText(label).nextElementSibling?.textContent;
}

beforeEach(() => {
  localStorage.clear();
  installMatchMedia(false);
  clearDatasets();
  api.bootstrap.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  Reflect.deleteProperty(window, 'matchMedia');
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  clearDatasets();
  api.bootstrap.mockReset();
});

describe('DisplaySettings diagnostics', () => {
  it('renders the definition rows from bootstrap diagnostics', async () => {
    api.bootstrap.mockResolvedValue(capsWithDiagnostics);
    renderSettings();

    expect(await screen.findByText('Odds cache newest')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Diagnostics' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Setup' })).toBeNull();
    expect(screen.getByText(/^Checked /)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
    expect(valueFor('Storage')).toBe('Ready · parlay-slate-ui-upgrade');
    expect(valueFor('Odds cache newest')).toBe(savedClock('2026-11-22T18:00:00Z', 'America/New_York'));
    expect(valueFor('ESPN cache newest')).toBe(savedClock('2026-11-22T18:30:00Z', 'America/New_York'));
    expect(valueFor('Review database')).toBe('Ready');
    expect(valueFor('Active run')).toBe(caps.activeRunId);
    expect(valueFor('Latest run')).toBe(caps.latestRunId);
    expect(screen.getByRole('link', { name: caps.activeRunId ?? '' }).getAttribute('href')).toBe(
      `/runs/${caps.activeRunId}`,
    );
    expect(screen.getByRole('link', { name: caps.latestRunId ?? '' }).getAttribute('href')).toBe(
      `/runs/${caps.latestRunId}`,
    );
    expect(valueFor('Curl for BetMGM')).toBe('Found');
    expect(valueFor('Playwright')).toBe('Not found');
    expect(screen.getByText('Jev — configured.')).toBeTruthy();
    expect(
      screen.getByText(
        'Tail-Jev — not configured. Missing AUTOJEV_URL, AUTOJEV_API_KEY in .env; restart the server after editing.',
      ),
    ).toBeTruthy();
  });

  it('omits the cache rows when diagnostics are absent and says review is off without the action', async () => {
    api.bootstrap.mockResolvedValue({ ...caps, actions: [] });
    renderSettings();

    expect(await screen.findByText('Storage')).toBeTruthy();
    expect(valueFor('Storage')).toBe('Ready');
    expect(screen.queryByText('Odds cache newest')).toBeNull();
    expect(screen.queryByText('ESPN cache newest')).toBeNull();
    expect(valueFor('Review database')).toBe('Not found');
  });

  it('says no cache yet when diagnostics carry no newest times', async () => {
    api.bootstrap.mockResolvedValue({
      ...caps,
      diagnostics: { dataRootName: null, oddsCacheNewestAt: null, espnCacheNewestAt: null },
    } as unknown as CapabilitiesDto);
    renderSettings();

    expect(await screen.findByText('Odds cache newest')).toBeTruthy();
    expect(valueFor('Storage')).toBe('Ready');
    expect(valueFor('Odds cache newest')).toBe('No cached prices yet');
    expect(valueFor('ESPN cache newest')).toBe('No cached data yet');
  });
});

describe('DisplaySettings bootstrap error', () => {
  it('renders preferences unconditionally and shows the disconnected StateView only in Diagnostics', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockRejectedValueOnce(new Error('down'));
    api.bootstrap.mockResolvedValue(caps);
    renderSettings();

    // Preferences are browser-only: they render before (and without) bootstrap.
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByLabelText('Display times')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Transparency' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Motion' })).toBeTruthy();

    expect(await screen.findByRole('heading', { name: 'The API is disconnected.' })).toBeTruthy();
    expect(screen.getByText('Start it with npm run dev:web or npm run web.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Diagnostics' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Storage')).toBeTruthy();
    expect(valueFor('Storage')).toBe('Ready');
  });

  it('renders preferences while bootstrap is still pending', () => {
    api.bootstrap.mockReturnValue(new Promise(() => {}));
    renderSettings();

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByLabelText('Display times')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Transparency' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Diagnostics' })).toBeTruthy();
    expect(screen.getByText('Loading diagnostics.')).toBeTruthy();
  });
});

describe('DisplaySettings motion preview', () => {
  it('shows the preview sample and replays the rise', async () => {
    const animate = vi.fn(() => ({ cancel: () => {} }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    api.bootstrap.mockResolvedValue(caps);
    const user = userEvent.setup();
    renderSettings();

    const sample = await screen.findByText('Sample highlight');
    expect(sample.closest('[data-glass]')).toBeTruthy();
    expect(sample.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(screen.getByText('Previewing: Full motion (System resolves to Full on this device).')).toBeTruthy();
    const callsOnMount = animate.mock.calls.length;
    expect(callsOnMount).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Replay motion preview' }));
    expect(animate.mock.calls.length).toBeGreaterThan(callsOnMount);
  });

  it('names reduced motion in the preview caption when resolved is reduced', async () => {
    localStorage.setItem('parlay-motion', 'reduced');
    api.bootstrap.mockResolvedValue(caps);
    renderSettings();

    expect(await screen.findByText('Previewing: Reduced motion — highlights do not move.')).toBeTruthy();
    expect(screen.getByText('Sample highlight')).toBeTruthy();
  });
});

describe('DisplaySettings time preview', () => {
  it('ticks every second in the selected zone', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T14:05:03.200Z'));
    api.bootstrap.mockResolvedValue(caps);
    renderSettings();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    const clock = document.querySelector('time');
    expect(clock?.textContent).toBe('09:05:03 EST');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(document.querySelector('time')?.textContent).toBe('09:05:04 EST');
  });
});

describe('DisplaySettings display preferences', () => {
  it('writes transparency and density to storage and the root datasets', async () => {
    api.bootstrap.mockResolvedValue(caps);
    const user = userEvent.setup();
    renderSettings();

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(document.documentElement.dataset.transparency).toBe('full');
    expect(document.documentElement.dataset.density).toBe('comfortable');
    expect(
      screen.getByText(
        'Display and motion preferences for this browser only. They apply immediately, are saved in this browser, and do not change the server, a run, or the terminal settings file.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Eastern Time (slate day)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Local time (this device)' })).toBeTruthy();
    expect(
      screen.getByText(
        'System follows your operating system. On this device it currently resolves to Full transparency.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Compact tightens spacing. Controls stay at least 44px tall.')).toBeTruthy();
    expect(
      screen.getByText('Reduced turns off animation. System currently resolves to Full motion on this device.'),
    ).toBeTruthy();

    const transparency = within(screen.getByRole('radiogroup', { name: 'Transparency' }));
    await user.click(transparency.getByRole('radio', { name: 'Reduced' }));
    expect(localStorage.getItem('parlay-transparency')).toBe('reduced');
    expect(document.documentElement.dataset.transparency).toBe('reduced');

    const density = within(screen.getByRole('radiogroup', { name: 'Density' }));
    await user.click(density.getByRole('radio', { name: 'Compact' }));
    expect(localStorage.getItem('parlay-density')).toBe('compact');
    expect(document.documentElement.dataset.density).toBe('compact');
  });

  it('resets motion, transparency, density, and display times to defaults', async () => {
    localStorage.setItem('parlay-time', 'local');
    localStorage.setItem('parlay-transparency', 'reduced');
    localStorage.setItem('parlay-density', 'compact');
    localStorage.setItem('parlay-motion', 'full');
    api.bootstrap.mockResolvedValue(caps);
    const user = userEvent.setup();
    renderSettings();

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect((screen.getByLabelText('Display times') as HTMLSelectElement).value).toBe('local');
    expect(document.documentElement.dataset.transparency).toBe('reduced');
    expect(document.documentElement.dataset.density).toBe('compact');

    await user.click(screen.getByRole('button', { name: 'Pause motion highlights' }));
    expect(document.documentElement.dataset.paused).toBe('on');
    expect(screen.getByRole('button', { name: 'Resume motion highlights' }).getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Reset display, motion, and time preferences' }));

    expect(localStorage.getItem('parlay-time')).toBeNull();
    expect(localStorage.getItem('parlay-transparency')).toBe('system');
    expect(localStorage.getItem('parlay-density')).toBe('comfortable');
    expect(localStorage.getItem('parlay-motion')).toBe('system');
    expect(document.documentElement.dataset.transparency).toBe('full');
    expect(document.documentElement.dataset.density).toBe('comfortable');
    expect(document.documentElement.dataset.motion).toBe('full');
    expect(document.documentElement.dataset.paused).toBe('off');
    expect((screen.getByLabelText('Display times') as HTMLSelectElement).value).toBe('et');
    expect(screen.getByRole('button', { name: 'Pause motion highlights' }).getAttribute('aria-pressed')).toBe('false');
    expect(
      screen.getByText(
        'Preferences reset: Eastern time, System transparency, Comfortable density, System motion, motion on.',
      ),
    ).toBeTruthy();
  });
});

describe('suggested stake settings', () => {
  it('persists the bankroll and the toggle across a remount', async () => {
    api.bootstrap.mockResolvedValue(caps);
    const user = userEvent.setup();
    const first = renderSettings();

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
    const stake = screen.getByRole('switch', { name: 'Suggested stake' });
    expect((stake as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('Bankroll') as HTMLInputElement).value).toBe('100');
    expect(
      screen.getByText(
        'Quarter-Kelly using the model check as if it were the true chance. Off unless you turn it on. It is not saved with a run.',
      ),
    ).toBeTruthy();

    await user.click(stake);
    const bankroll = screen.getByLabelText('Bankroll');
    await user.clear(bankroll);
    await user.type(bankroll, '250');
    expect(localStorage.getItem('parlay-kelly')).toBe('on');
    expect(localStorage.getItem('parlay-bankroll')).toBe('250');

    first.unmount();
    renderSettings();
    expect(((await screen.findByRole('switch', { name: 'Suggested stake' })) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Bankroll') as HTMLInputElement).value).toBe('250');
  });

  it('falls back to $100 and off for stored values that are not usable', () => {
    api.bootstrap.mockResolvedValue(caps);
    for (const stored of ['0', '-20', 'Infinity', 'nope', '']) {
      localStorage.setItem('parlay-bankroll', stored);
      localStorage.setItem('parlay-kelly', 'maybe');
      const view = renderSettings();
      expect((screen.getByLabelText('Bankroll') as HTMLInputElement).value).toBe('100');
      expect((screen.getByRole('switch', { name: 'Suggested stake' }) as HTMLInputElement).checked).toBe(false);
      view.unmount();
    }
  });
});

describe('display prefs provider', () => {
  it('falls back to system and comfortable for unknown stored values', () => {
    localStorage.setItem('parlay-transparency', 'sometimes');
    localStorage.setItem('parlay-density', 'roomy');
    const { result } = renderHook(() => useDisplayPrefs(), { wrapper: DisplayPrefsProvider });
    expect(result.current.transparencySetting).toBe('system');
    expect(result.current.resolvedTransparency).toBe('full');
    expect(result.current.density).toBe('comfortable');
    expect(document.documentElement.dataset.transparency).toBe('full');
    expect(document.documentElement.dataset.density).toBe('comfortable');
  });

  it('follows the reduced-transparency media query under system until an explicit choice', () => {
    const media = installMatchMedia(true);
    const { result } = renderHook(() => useDisplayPrefs(), { wrapper: DisplayPrefsProvider });
    expect(result.current.transparencySetting).toBe('system');
    expect(result.current.resolvedTransparency).toBe('reduced');
    expect(document.documentElement.dataset.transparency).toBe('reduced');

    act(() => result.current.setTransparency('full'));
    expect(localStorage.getItem('parlay-transparency')).toBe('full');
    expect(result.current.resolvedTransparency).toBe('full');
    expect(document.documentElement.dataset.transparency).toBe('full');

    act(() => result.current.setTransparency('system'));
    expect(document.documentElement.dataset.transparency).toBe('reduced');

    act(() => media.setTransparencyReduced(false));
    expect(document.documentElement.dataset.transparency).toBe('full');
  });
});
