import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsPage } from './AnalyticsPage';
import { SportAnalyticsPage } from './SportAnalyticsPage';

const analyticsOverview = vi.hoisted(() => vi.fn());
const analyticsGate = vi.hoisted(() => vi.fn());
const analyticsSport = vi.hoisted(() => vi.fn());
const analyticsTrend = vi.hoisted(() => vi.fn());
const analyticsCalibration = vi.hoisted(() => vi.fn());

vi.mock('../../app/api', () => ({
  analyticsOverview,
  analyticsGate,
  analyticsSport,
  analyticsTrend,
  analyticsCalibration,
  ApiError: class ApiError extends Error {
    status = 0;
  },
}));

type Slice = {
  key: string;
  label: string;
  w: number;
  l: number;
  p: number;
  v: number;
  pending: number;
  hit: number | null;
  ci: [number, number] | null;
  expected: number | null;
  expectedKind: 'fair' | 'vig-included' | null;
  delta: number | null;
  verdict: 'beating' | 'trailing' | 'noise' | 'none';
  netUnits: number;
  roi: number | null;
  avgAmerican: number | null;
  brierModel: number | null;
  brierMarket: number | null;
  bss: number | null;
  lowSample: boolean;
  n: number;
};

function slice(over: Partial<Slice> & Pick<Slice, 'key' | 'label'>): Slice {
  return {
    w: 0,
    l: 0,
    p: 0,
    v: 0,
    pending: 0,
    hit: null,
    ci: null,
    expected: null,
    expectedKind: null,
    delta: null,
    verdict: 'none',
    netUnits: 0,
    roi: null,
    avgAmerican: null,
    brierModel: null,
    brierMarket: null,
    bss: null,
    lowSample: false,
    n: 0,
    ...over,
  };
}

function renderAt(path: string, page: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/analytics" element={children} />
          <Route path="/analytics/:sportId" element={children} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(page, { wrapper });
}

afterEach(() => {
  cleanup();
  analyticsOverview.mockReset();
  analyticsGate.mockReset();
  analyticsSport.mockReset();
  analyticsTrend.mockReset();
  analyticsCalibration.mockReset();
});

describe('Analytics pages', () => {
  it('shows the Wilson interval, the gate banner, and the kept small-sample note', async () => {
    analyticsOverview.mockResolvedValue({
      totals: slice({ key: 'all', label: 'All sports', w: 7, l: 3, hit: 0.7, n: 10, verdict: 'noise' }),
      sports: [
        slice({
          key: 'football',
          label: 'Football',
          w: 7,
          l: 3,
          p: 1,
          hit: 0.7,
          ci: [0.62, 0.78],
          n: 8,
          lowSample: true,
          avgAmerican: -135,
          brierModel: 0.18,
          brierMarket: 0.22,
          delta: 0.04,
          verdict: 'noise',
          netUnits: 1.5,
          roi: 0.15,
        }),
      ],
      leagues: [],
      parlays: [],
      cross: {
        scope: 'cross', sportId: null, label: 'Cross-sport', w: 0, l: 0, pv: 0, pending: 0,
        legsWon: 0, legsTotal: 0, nearMisses: 0, netUnits: 0, hit: null, ci: null, roi: null,
        lowSample: true, n: 0, empty: true,
      },
      sparklines: [{
        sportId: 'football',
        points: [
          { week: '2026-01', units: 1, cumulative: 1 },
          { week: '2026-02', units: 0.5, cumulative: 1.5 },
        ],
        summary: 'Units trend: up 1.5 over 2 weeks',
      }],
      riskTiers: [
        slice({ key: 'pre-risk', label: 'pre-risk', w: 1, l: 1, n: 2 }),
        slice({ key: 'balanced', label: 'balanced', w: 7, l: 3, n: 10 }),
      ],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 1, l: 0, n: 1, netUnits: 0.5 }),
      graded: 10,
    });
    analyticsGate.mockResolvedValue({
      banner: 'Simulation only. Verify gates 0.80, 0.85 across these runs; cutoffs follow each run\'s own gate.',
      actions: [
        slice({ key: 'take', label: 'take', w: 7, l: 3, p: 1, n: 10, netUnits: 1.2 }),
        slice({ key: 'lean', label: 'lean', w: 1, l: 1, n: 2, netUnits: -0.4 }),
        slice({ key: 'pass', label: 'pass', w: 0, l: 2, n: 2, netUnits: 0 }),
        slice({ key: 'dropped', label: 'dropped', w: 1, l: 0, n: 1, netUnits: 0.5 }),
      ],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 1, l: 0, n: 1, netUnits: 0.5 }),
      cutoffs: [0.75, 0.8, 0.85, 0.9].map((cutoff) => ({
        ...slice({ key: String(cutoff), label: String(cutoff), w: 3, l: 1, hit: 0.75, n: 4, netUnits: 0.8 }),
        cutoff,
      })),
    });
    renderAt('/analytics', <AnalyticsPage />);
    expect(await screen.findByText('62\u201378%')).toBeTruthy();
    expect(await screen.findByText('Simulation only. Verify gates 0.80, 0.85 across these runs; cutoffs follow each run\'s own gate.')).toBeTruthy();
    expect(screen.getByText('verify confidence is not a win probability')).toBeTruthy();
    expect(screen.getByText('Average price -135')).toBeTruthy();
    expect(screen.getByText('Units trend: up 1.5 over 2 weeks')).toBeTruthy();
    expect(screen.getByText('Small sample (n = 8)')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Take' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '0.80' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Pre-risk (no risk block)' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Flip (derived)' })).toBeTruthy();
    expect(document.querySelector('svg[width="60"]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders a tier cell, the league breakdown, and calibration', async () => {
    analyticsSport.mockResolvedValue({
      sportId: 'football',
      label: 'Football',
      summary: slice({ key: 'football', label: 'Football', w: 5, l: 2, hit: 0.7, n: 7, brierModel: 0.2, brierMarket: 0.21 }),
      leagues: [
        slice({ key: 'nfl', label: 'NFL', w: 3, l: 1, hit: 0.75, n: 4 }),
        slice({ key: 'ncaa', label: 'NCAA', w: 2, l: 1, hit: 0.66, n: 3 }),
      ],
      markets: [slice({ key: 'moneyline', label: 'Moneyline', w: 5, l: 2, hit: 0.7, n: 7 })],
      marketKeys: [],
      confidenceTiers: [],
      oddsBuckets: [],
      tierBucketGrid: [
        { ...slice({ key: 'ge90:heavy_fav', label: 'ge90 heavy_fav', w: 12, l: 6, hit: 0.7, n: 18, delta: 0.021, lowSample: false }), tier: 'ge90', bucket: 'heavy_fav' },
        { ...slice({ key: 'ge90:dog', label: 'ge90 dog', w: 1, l: 1, hit: 0.5, n: 2, delta: -0.1, lowSample: true }), tier: 'ge90', bucket: 'dog' },
      ],
      models: [],
      promptVersions: [],
      modelPromptGrid: [
        slice({ key: 'jev', label: 'jev · v1', w: 4, l: 2, hit: 0.66, ci: [0.4, 0.7], n: 6, netUnits: 1.1 }),
        slice({ key: 'tail', label: 'tail-jev · v1', w: 3, l: 2, hit: 0.6, ci: [0.55, 0.8], n: 5, netUnits: -0.2 }),
      ],
      parlays: [],
      medianAmerican: null,
      topTags: [],
      riskTiers: [
        slice({ key: 'conservative', label: 'conservative', w: 2, l: 1, n: 3 }),
      ],
    });
    analyticsTrend.mockResolvedValue({ points: [], downsampled: false });
    analyticsCalibration.mockResolvedValue({
      sportId: 'football',
      model: { buckets: [{ key: '0.80-0.90', n: 20, meanP: 0.85, hitRate: 0.6, gap: -0.25, lowSample: false }], ece: 0.25, mce: 0.25 },
      market: { buckets: [{ key: '0.80-0.90', n: 20, meanP: 0.84, hitRate: 0.8, gap: -0.04, lowSample: false }], ece: 0.04, mce: 0.04 },
    });
    renderAt('/analytics/football?league=NFL&sport=hockey', <SportAnalyticsPage />);
    expect(await screen.findByRole('cell', { name: '70.0% (18) +2.1' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'few' })).toBeTruthy();
    expect(screen.getByText('No clear difference')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'NFL' })).toBeTruthy();
    expect(screen.getByText('Biggest gap: model 0.80-0.90, -25.0 pts.')).toBeTruthy();
    expect(analyticsSport).toHaveBeenCalledWith('football', '');
    expect(analyticsCalibration).toHaveBeenCalledWith('sportId=football');
    expect(screen.getByText('Conservative (0\u201334)')).toBeTruthy();
  });

  it('offers the risk tier filter and leaves merge-into-Balanced off by default', async () => {
    const user = userEvent.setup();
    analyticsOverview.mockResolvedValue({
      totals: slice({ key: 'all', label: 'All sports', w: 1, l: 1, hit: 0.5, n: 2 }),
      sports: [],
      leagues: [],
      parlays: [],
      cross: {
        scope: 'cross', sportId: null, label: 'Cross-sport', w: 0, l: 0, pv: 0, pending: 0,
        legsWon: 0, legsTotal: 0, nearMisses: 0, netUnits: 0, hit: null, ci: null, roi: null,
        lowSample: true, n: 0, empty: true,
      },
      sparklines: [],
      riskTiers: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      graded: 2,
    });
    analyticsGate.mockResolvedValue({
      banner: 'Simulation only. Verify gate 0.80 across these runs.',
      actions: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      cutoffs: [],
    });
    renderAt('/analytics?risk=balanced', <AnalyticsPage />);
    await screen.findByText('No risk tiers in this range.');
    expect((screen.getByLabelText('Risk tier') as HTMLSelectElement).value).toBe('balanced');
    const merge = screen.getByLabelText('Merge pre-risk into Balanced') as HTMLInputElement;
    expect(merge.checked).toBe(false);
    await user.click(merge);
    await vi.waitFor(() => expect(analyticsOverview.mock.calls.some((call) => String(call[0]).includes('mergePreRisk=1'))).toBe(true));
    await vi.waitFor(() => {
      const updated = screen.queryByLabelText('Merge pre-risk into Balanced') as HTMLInputElement | null;
      expect(updated?.checked).toBe(true);
    });
  });
});
