import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../app/api';
import { AnalyticsPage } from './AnalyticsPage';
import { lowSampleText, record, tierCell } from './analytics-format';
import { SportAnalyticsPage } from './SportAnalyticsPage';

const analyticsOverview = vi.hoisted(() => vi.fn());
const analyticsGate = vi.hoisted(() => vi.fn());
const analyticsSport = vi.hoisted(() => vi.fn());
const analyticsTrend = vi.hoisted(() => vi.fn());
const analyticsCalibration = vi.hoisted(() => vi.fn());
const analyticsFilters = vi.hoisted(() => vi.fn());
const analyticsBreakdowns = vi.hoisted(() => vi.fn());
const importReview = vi.hoisted(() => vi.fn());

vi.mock('../../app/api', () => ({
  analyticsOverview,
  analyticsGate,
  analyticsSport,
  analyticsTrend,
  analyticsCalibration,
  analyticsFilters,
  analyticsBreakdowns,
  importReview,
  analyticsExportUrl: (search = '') => `/api/v1/analytics/export.csv${search ? `?${search}` : ''}`,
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

function emptyOverview() {
  return {
    totals: slice({ key: 'all', label: 'All sports', n: 0 }),
    sports: [],
    leagues: [],
    parlays: [],
    cross: {
      scope: 'cross',
      sportId: null,
      label: 'Cross-sport',
      w: 0,
      l: 0,
      pv: 0,
      pending: 0,
      legsWon: 0,
      legsTotal: 0,
      nearMisses: 0,
      netUnits: 0,
      hit: null,
      ci: null,
      roi: null,
      lowSample: true,
      n: 0,
      empty: true,
    },
    sparklines: [],
    riskTiers: [],
    flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
    graded: 0,
  };
}

const filtersFixture = {
  models: ['jev', 'tail-jev'],
  promptVersions: ['v1', 'v2'],
  minDay: '2026-01-01',
  maxDay: '2026-12-31',
  leagues: [],
  graded: 42,
  pending: 3,
};

beforeEach(() => {
  analyticsFilters.mockResolvedValue(filtersFixture);
  analyticsBreakdowns.mockResolvedValue({ dimension: 'league', rows: [] });
});

afterEach(() => {
  cleanup();
  analyticsOverview.mockReset();
  analyticsGate.mockReset();
  analyticsSport.mockReset();
  analyticsTrend.mockReset();
  analyticsCalibration.mockReset();
  analyticsFilters.mockReset();
  analyticsBreakdowns.mockReset();
  importReview.mockReset();
});

describe('Analytics pages', () => {
  it('shows average CLV when closes exist and does not invent one when they do not', async () => {
    analyticsGate.mockResolvedValue({
      banner: '',
      recordedGates: [],
      actions: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      cutoffs: [],
    });
    analyticsOverview.mockResolvedValue({
      ...emptyOverview(),
      clv: { avgPct: 3.2, beatRate: 0.5, n: 2 },
    });
    renderAt('/analytics', <AnalyticsPage />);
    expect(await screen.findByRole('heading', { name: 'Closing line value' })).toBeTruthy();
    expect(screen.getByText('Average CLV +3.2%')).toBeTruthy();
    expect(screen.getByText('Beat the close 50.0% \u00b7 n = 2')).toBeTruthy();
    cleanup();
    analyticsOverview.mockResolvedValue({
      ...emptyOverview(),
      clv: { avgPct: null, beatRate: null, n: 0 },
    });
    renderAt('/analytics', <AnalyticsPage />);
    expect(await screen.findByText('CLV not available')).toBeTruthy();
    expect(screen.queryByText(/Average CLV/)).toBeNull();
  });

  it('keeps the title and filters while the overview is loading', () => {
    analyticsOverview.mockReturnValue(new Promise(() => {}));
    analyticsFilters.mockReturnValue(new Promise(() => {}));
    renderAt('/analytics', <AnalyticsPage />);
    expect(screen.getByRole('heading', { name: 'Analytics' })).toBeTruthy();
    expect(screen.getByLabelText('From')).toBeTruthy();
    expect(screen.getByText('Loading analytics.')).toBeTruthy();
  });

  it('shows the Wilson interval, the gate banner, and the kept small-sample note', async () => {
    analyticsOverview.mockResolvedValue({
      totals: slice({
        key: 'all',
        label: 'All sports',
        w: 7,
        l: 3,
        hit: 0.7,
        n: 10,
        verdict: 'noise',
      }),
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
      leagues: [
        {
          ...slice({ key: 'nfl', label: 'NFL', w: 4, l: 2, p: 1, hit: 0.66, n: 7, lowSample: true, netUnits: 1.1 }),
          sportId: 'football',
        },
      ],
      parlays: [],
      cross: {
        scope: 'cross',
        sportId: null,
        label: 'Cross-sport',
        w: 0,
        l: 0,
        pv: 0,
        pending: 0,
        legsWon: 0,
        legsTotal: 0,
        nearMisses: 0,
        netUnits: 0,
        hit: null,
        ci: null,
        roi: null,
        lowSample: true,
        n: 0,
        empty: true,
      },
      sparklines: [
        {
          sportId: 'football',
          points: [
            { week: '2026-01', units: 1, cumulative: 1 },
            { week: '2026-02', units: 0.5, cumulative: 1.5 },
          ],
          summary: 'Units trend: up 1.5 over 2 weeks',
        },
      ],
      riskTiers: [
        slice({ key: 'pre-risk', label: 'pre-risk', w: 1, l: 1, n: 2 }),
        slice({ key: 'balanced', label: 'balanced', w: 7, l: 3, n: 10 }),
      ],
      flipTakes: slice({
        key: 'spread-flip',
        label: 'Spread flip',
        w: 1,
        l: 0,
        n: 1,
        netUnits: 0.5,
      }),
      graded: 10,
    });
    analyticsGate.mockResolvedValue({
      banner:
        "Simulation only. These runs recorded verify gates of 0.80, 0.85. Each cutoff below re-scores the same picks against that run's own recorded gate \u2014 no gate is changed.",
      recordedGates: [0.8, 0.85],
      actions: [
        slice({ key: 'take', label: 'take', w: 7, l: 3, p: 1, n: 10, netUnits: 1.2 }),
        slice({ key: 'lean', label: 'lean', w: 1, l: 1, n: 2, netUnits: -0.4 }),
        slice({ key: 'pass', label: 'pass', w: 0, l: 2, n: 2, netUnits: 0 }),
        slice({ key: 'dropped', label: 'dropped', w: 1, l: 0, n: 1, netUnits: 0.5 }),
      ],
      flipTakes: slice({
        key: 'spread-flip',
        label: 'Spread flip',
        w: 1,
        l: 0,
        n: 1,
        netUnits: 0.5,
      }),
      cutoffs: [0.75, 0.8, 0.85, 0.9].map((cutoff) => ({
        ...slice({
          key: String(cutoff),
          label: String(cutoff),
          w: 3,
          l: 1,
          hit: 0.75,
          n: 4,
          lowSample: true,
          netUnits: 0.8,
        }),
        cutoff,
      })),
    });
    analyticsBreakdowns.mockResolvedValue({
      dimension: 'league',
      rows: [slice({ key: 'nfl', label: 'NFL', w: 4, l: 2, p: 1, hit: 0.66, n: 7, lowSample: true, netUnits: 1.1 })],
    });
    const view = renderAt('/analytics', <AnalyticsPage />);
    expect(await screen.findByText('95% Wilson CI 62\u201378%')).toBeTruthy();
    expect(
      screen.getByText(
        'All sports: record 7W\u20133L\u20130P \u00b7 hit ratio 70.0% \u00b7 no clear edge yet \u00b7 0.0 units',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Football analytics \u2014 hit 70.0%, record 7-3-1' })).toBeTruthy();
    expect(screen.getByText(/How graded picks did, by sport\./)).toBeTruthy();
    expect(
      await screen.findByText(
        "Simulation only. These runs recorded verify gates of 0.80, 0.85. Each cutoff below re-scores the same picks against that run's own recorded gate \u2014 no gate is changed.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole('cell', { name: '0.180 / 0.220' })).toBeTruthy();
    expect(
      screen.getByText(
        'Brier score is model versus market. Lower is better. The model half uses verify confidence as a probability proxy; it is not a calibrated win probability.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Spread flips' })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Avg price' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '-135' })).toBeTruthy();
    expect(screen.getByText('Units trend: up 1.5 over 2 weeks')).toBeTruthy();
    expect(
      screen.getByText(
        'Low sample \u2014 n = 8 decided picks (under 15). Treat the hit ratio as a first data point, not a rate.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Take' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '0.80 (recorded gate)' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '0.85 (recorded gate)' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '0.75' })).toBeTruthy();
    expect(
      screen.getByText(
        'Cutoffs re-score the same graded picks at different verify bars. Rows are not independent samples.',
      ),
    ).toBeTruthy();
    expect(
      screen.getAllByText(
        'Low sample \u2014 n = 4 decided picks (under 15). Treat the hit ratio as a first data point, not a rate.',
      ).length,
    ).toBe(4);
    expect(screen.getByRole('cell', { name: 'Pre-risk (no risk block)' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Flip (derived)' })).toBeTruthy();
    expect(document.querySelector('svg[width="60"]')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('heading', { name: 'What if the verify bar were different?' })).toBeTruthy();
    expect(document.querySelector('tr[aria-label="unchanged gate"]')).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'ROI' }).getAttribute('title')).toBe('Net units per decided pick');
    expect(screen.getByRole('cell', { name: '15.0%' })).toBeTruthy();
    expect(screen.getByText('Catalog totals (all actions, all time): Graded 42 · Pending 3')).toBeTruthy();
    expect(screen.getByLabelText('From').getAttribute('min')).toBe('2026-01-01');
    expect(screen.getByLabelText('To').getAttribute('max')).toBe('2026-12-31');
    expect(screen.getByRole('option', { name: 'Tail-Jev' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'All actions, including passes' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Export graded picks (CSV)' }).getAttribute('href')).toBe(
      '/api/v1/analytics/export.csv?groupBy=league',
    );
    const whisker = view.container.querySelector('[data-testid="whisker-bar"]');
    expect(whisker).toBeTruthy();
    expect(whisker?.getAttribute('aria-hidden')).toBe('true');
    // League table (groupBy=league) and the breakdowns explorer both render.
    const leagueRegion = screen.getByRole('region', { name: 'Leagues' });
    expect(within(leagueRegion).getByRole('cell', { name: 'NFL' })).toBeTruthy();
    expect(within(leagueRegion).getByRole('cell', { name: 'Football' })).toBeTruthy();
    expect(within(leagueRegion).getByRole('columnheader', { name: 'Record (W\u2013L\u2013P)' })).toBeTruthy();
    expect(within(leagueRegion).getByRole('columnheader', { name: 'n' })).toBeTruthy();
    expect(
      within(leagueRegion).getAllByText(
        'Low sample \u2014 n = 7 decided picks (under 15). Treat the hit ratio as a first data point, not a rate.',
      ).length,
    ).toBeGreaterThanOrEqual(1);
    const breakdownRegion = screen.getByRole('region', { name: 'Breakdowns' });
    expect(await within(breakdownRegion).findByRole('cell', { name: 'NFL' })).toBeTruthy();
    expect(within(breakdownRegion).getByRole('columnheader', { name: 'Record (W\u2013L\u2013P)' })).toBeTruthy();
    expect(within(breakdownRegion).getByRole('columnheader', { name: 'n' })).toBeTruthy();
    expect(analyticsOverview).toHaveBeenCalledWith('groupBy=league');
    expect(analyticsBreakdowns).toHaveBeenCalledWith('groupBy=league', 'market');
  });

  it('renders a tier cell, the league breakdown, and calibration', async () => {
    analyticsSport.mockResolvedValue({
      sportId: 'football',
      label: 'Football',
      summary: slice({
        key: 'football',
        label: 'Football',
        w: 5,
        l: 2,
        hit: 0.7,
        n: 7,
        lowSample: true,
        brierModel: 0.2,
        brierMarket: 0.21,
      }),
      leagues: [
        slice({ key: 'nfl', label: 'NFL', w: 3, l: 1, hit: 0.75, n: 4 }),
        slice({ key: 'ncaa', label: 'NCAA', w: 2, l: 1, hit: 0.66, n: 3 }),
      ],
      markets: [slice({ key: 'moneyline', label: 'Moneyline', w: 5, l: 2, hit: 0.7, n: 7 })],
      marketKeys: [],
      confidenceTiers: [],
      oddsBuckets: [],
      tierBucketGrid: [
        {
          ...slice({
            key: 'ge90:heavy_fav',
            label: 'ge90 heavy_fav',
            w: 12,
            l: 6,
            hit: 0.7,
            n: 18,
            delta: 0.021,
            lowSample: false,
          }),
          tier: 'ge90',
          bucket: 'heavy_fav',
        },
        {
          ...slice({
            key: 'ge90:dog',
            label: 'ge90 dog',
            w: 1,
            l: 1,
            hit: 0.5,
            n: 2,
            delta: -0.1,
            lowSample: true,
          }),
          tier: 'ge90',
          bucket: 'dog',
        },
      ],
      models: [],
      promptVersions: [],
      modelPromptGrid: [
        slice({
          key: 'jev',
          label: 'jev · v1',
          w: 4,
          l: 2,
          hit: 0.66,
          ci: [0.4, 0.7],
          n: 6,
          netUnits: 1.1,
        }),
        slice({
          key: 'tail',
          label: 'tail-jev · v1',
          w: 3,
          l: 2,
          hit: 0.6,
          ci: [0.55, 0.8],
          n: 5,
          netUnits: -0.2,
        }),
      ],
      parlays: [],
      medianAmerican: null,
      topTags: [],
      riskTiers: [slice({ key: 'conservative', label: 'conservative', w: 2, l: 1, n: 3 })],
    });
    analyticsTrend.mockResolvedValue({
      points: [
        {
          idx: 1,
          day: '2026-01-01',
          rollingHit: 0.5,
          windowN: 5,
          cumUnits: 0.5,
          warming: true,
          ci: [0.3, 0.7],
        },
        {
          idx: 2,
          day: '2026-01-08',
          rollingHit: 0.7,
          windowN: 20,
          cumUnits: 1.5,
          warming: false,
          ci: [0.55, 0.85],
        },
      ],
      downsampled: false,
    });
    analyticsCalibration.mockResolvedValue({
      sportId: 'football',
      model: {
        buckets: [
          { key: '0.80-0.90', n: 20, meanP: 0.85, hitRate: 0.6, gap: -0.25, lowSample: false },
          { key: '0.00-0.10', n: 0, meanP: 0.05, hitRate: null, gap: null, lowSample: true },
        ],
        ece: 0.25,
        mce: 0.25,
      },
      market: {
        buckets: [{ key: '0.80-0.90', n: 20, meanP: 0.84, hitRate: 0.8, gap: -0.04, lowSample: false }],
        ece: 0.04,
        mce: 0.04,
      },
    });
    const view = renderAt('/analytics/football?league=NFL&sport=hockey', <SportAnalyticsPage />);
    expect(await screen.findByRole('cell', { name: '70.0% (18) +2.1' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Low n (2 picks)' })).toBeTruthy();
    expect(screen.getByText('No clear difference')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'NFL' })).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Leagues' })).getByRole('columnheader', { name: 'n' }),
    ).toBeTruthy();
    expect(screen.getByText('Biggest gap: model 0.80-0.90, -25.0 pts (based on n = 20 picks).')).toBeTruthy();
    expect(analyticsSport).toHaveBeenCalledWith('football', '');
    expect(analyticsCalibration).toHaveBeenCalledWith('sportId=football');
    expect(screen.getByRole('cell', { name: 'Conservative (0\u201334)' })).toBeTruthy();
    expect(
      screen.getByText(
        'Low sample \u2014 n = 7 decided picks (under 15). Treat the hit ratio as a first data point, not a rate.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('0.200 vs market 0.210 \u2014 lower is better.')).toBeTruthy();
    expect(screen.getByText('Vs the market')).toBeTruthy();
    expect(screen.getByText('Brier score')).toBeTruthy();
    expect(
      screen.getByText(
        /Cell = hit ratio \(picks\) \u00b7 points vs market\. \u201cLow n\u201d = fewer than 15 picks\./,
      ),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'By verify confidence' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Heavy favorite' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Dog (underdog)' })).toBeTruthy();
    expect(screen.getAllByRole('columnheader', { name: 'Record (W\u2013L\u2013P)' }).length).toBeGreaterThanOrEqual(2);
    const exportLink = screen.getByRole('link', { name: 'Export graded picks (CSV)' });
    expect(exportLink.getAttribute('href')).toBe('/api/v1/analytics/export.csv?sportId=football');
    expect(exportLink.getAttribute('download')).toBe('analytics-football.csv');
    expect((screen.getByLabelText('Risk tier') as HTMLSelectElement).value).toBe('');
    expect(screen.getByLabelText('From').getAttribute('min')).toBe('2026-01-01');
    // LineChart smoke: focusable summary, CI band, point titles, axis labels.
    const lineChart = view.container.querySelector('[data-testid="line-chart"]');
    expect(lineChart?.getAttribute('aria-label')).toContain(
      'Rolling 20-pick hit ratio. 2 graded picks. Last window 70.0% on 2026-01-08.',
    );
    expect(lineChart?.getAttribute('tabindex')).toBe('0');
    expect(lineChart?.querySelector('polygon')).toBeTruthy();
    expect(lineChart?.textContent).toContain('100%');
    expect(lineChart?.querySelector('title')?.textContent).toContain('2026-01-01: 50.0% rolling hit (5 picks)');
    // CalibrationPlot smoke: focusable points, spelled tables, zero rows hidden.
    expect(view.container.querySelector('[aria-label^="Model bucket 0.80-0.90"]')).toBeTruthy();
    expect(view.container.querySelector('[aria-label^="Model bucket 0.80-0.90"]')?.getAttribute('tabindex')).toBe('0');
    expect(view.container.querySelector('[aria-label^="Market bucket 0.80-0.90"]')).toBeTruthy();
    expect(screen.getAllByRole('columnheader', { name: 'Mean predicted probability' }).length).toBe(2);
    expect(screen.getAllByRole('columnheader', { name: 'Picks (n)' }).length).toBe(2);
    expect(screen.queryByText('0.00-0.10')).toBeNull();
    // Sport switcher is a TabBar that navigates by sport id.
    expect(screen.getByRole('tablist', { name: 'Sports' })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: /Soccer/ }));
    await vi.waitFor(() => expect(analyticsSport).toHaveBeenCalledWith('soccer', ''));
  });

  it('reloads the breakdown explorer when the dimension changes', async () => {
    analyticsOverview.mockResolvedValue({
      totals: slice({
        key: 'all',
        label: 'All sports',
        w: 7,
        l: 3,
        hit: 0.7,
        n: 10,
        verdict: 'noise',
      }),
      sports: [
        slice({
          key: 'football',
          label: 'Football',
          w: 7,
          l: 3,
          hit: 0.7,
          ci: [0.62, 0.78],
          n: 10,
        }),
      ],
      leagues: [],
      parlays: [],
      cross: {
        scope: 'cross',
        sportId: null,
        label: 'Cross-sport',
        w: 0,
        l: 0,
        pv: 0,
        pending: 0,
        legsWon: 0,
        legsTotal: 0,
        nearMisses: 0,
        netUnits: 0,
        hit: null,
        ci: null,
        roi: null,
        lowSample: true,
        n: 0,
        empty: true,
      },
      sparklines: [],
      riskTiers: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      graded: 10,
    });
    analyticsGate.mockResolvedValue({
      banner:
        "Simulation only. These runs recorded a verify gate of 0.80. Each cutoff below re-scores the same picks against that run's own recorded gate \u2014 no gate is changed.",
      recordedGates: [0.8],
      actions: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      cutoffs: [],
    });
    analyticsBreakdowns.mockImplementation(async (_search: string, dimension: string) => ({
      dimension,
      rows:
        dimension === 'market'
          ? [
              slice({
                key: 'moneyline',
                label: 'Moneyline',
                w: 6,
                l: 2,
                hit: 0.75,
                n: 8,
                netUnits: 2,
              }),
            ]
          : [slice({ key: 'nfl', label: 'NFL', w: 4, l: 2, hit: 0.66, n: 6, netUnits: 1 })],
    }));
    renderAt('/analytics', <AnalyticsPage />);
    const region = await screen.findByRole('region', { name: 'Breakdowns' });
    // Breakdowns default to the market dimension (ANLY-12), not league.
    const dimension = screen.getByLabelText('Dimension');
    expect(within(dimension).getByRole('option', { name: 'Book' })).toBeTruthy();
    expect(within(dimension).getByRole('option', { name: 'CLV sign' })).toBeTruthy();
    expect(within(dimension).getByRole('option', { name: 'Weather' })).toBeTruthy();
    expect(within(dimension).getByRole('option', { name: 'Context' })).toBeTruthy();
    expect(within(dimension).getByRole('option', { name: 'Back-to-back' })).toBeTruthy();
    expect(await within(region).findByRole('cell', { name: 'Moneyline' })).toBeTruthy();
    expect(within(region).getByRole('cell', { name: '6-2-0' })).toBeTruthy();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Dimension'), 'league');
    expect(await within(region).findByRole('cell', { name: 'NFL' })).toBeTruthy();
    expect(analyticsBreakdowns).toHaveBeenCalledWith('groupBy=league', 'league');
  });

  it('offers the risk tier filter and leaves merge-into-Balanced off by default', async () => {
    const user = userEvent.setup();
    analyticsOverview.mockResolvedValue({
      totals: slice({ key: 'all', label: 'All sports', w: 1, l: 1, hit: 0.5, n: 2 }),
      sports: [],
      leagues: [],
      parlays: [],
      cross: {
        scope: 'cross',
        sportId: null,
        label: 'Cross-sport',
        w: 0,
        l: 0,
        pv: 0,
        pending: 0,
        legsWon: 0,
        legsTotal: 0,
        nearMisses: 0,
        netUnits: 0,
        hit: null,
        ci: null,
        roi: null,
        lowSample: true,
        n: 0,
        empty: true,
      },
      sparklines: [],
      riskTiers: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      graded: 2,
    });
    analyticsGate.mockResolvedValue({
      banner:
        "Simulation only. These runs recorded a verify gate of 0.80. Each cutoff below re-scores the same picks against that run's own recorded gate \u2014 no gate is changed.",
      recordedGates: [0.8],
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
    await vi.waitFor(() =>
      expect(analyticsOverview.mock.calls.some((call) => String(call[0]).includes('mergePreRisk=1'))).toBe(true),
    );
    await vi.waitFor(() => {
      const updated = screen.queryByLabelText('Merge pre-risk into Balanced') as HTMLInputElement | null;
      expect(updated?.checked).toBe(true);
    });
  });

  it('appends pending and void counts to records and dashes empty tier cells', () => {
    expect(record({ w: 1, l: 1, p: 0 })).toBe('1-1-0');
    expect(record({ w: 1, l: 1, p: 0, pending: 2, v: 1 })).toBe('1-1-0 (+2 pending) (+1 void)');
    expect(record({ w: 0, l: 0, p: 0, v: 3 })).toBe('0-0-0 (+3 voids)');
    expect(tierCell(undefined)).toBe('\u2014');
    expect(tierCell({ hit: null, n: 0, delta: null, lowSample: true })).toBe('\u2014');
  });

  it('renders zero-sample hit cells as an em dash, not a literal escape string', async () => {
    analyticsOverview.mockResolvedValue({
      totals: slice({ key: 'all', label: 'All sports', w: 1, l: 0, hit: 1, n: 1 }),
      sports: [slice({ key: 'football', label: 'Football', n: 0, pending: 1 })],
      leagues: [{ ...slice({ key: 'ncaa', label: 'NCAA', n: 0 }), sportId: 'football' }],
      parlays: [],
      cross: {
        scope: 'cross',
        sportId: null,
        label: 'Cross-sport',
        w: 0,
        l: 0,
        pv: 0,
        pending: 0,
        legsWon: 0,
        legsTotal: 0,
        nearMisses: 0,
        netUnits: 0,
        hit: null,
        ci: null,
        roi: null,
        lowSample: true,
        n: 0,
        empty: true,
      },
      sparklines: [],
      riskTiers: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      graded: 1,
    });
    analyticsGate.mockResolvedValue({
      banner: '',
      recordedGates: [],
      actions: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      cutoffs: [],
    });
    renderAt('/analytics?mode=table', <AnalyticsPage />);
    await screen.findByText('All sports in this range');
    const cells = screen.getAllByRole('cell');
    expect(cells.some((cell) => cell.textContent?.includes('\\u2014'))).toBe(false);
    expect(cells.some((cell) => cell.textContent === '—')).toBe(true);
  });

  it('shows a field-specific error with filters intact for an inverted date range', async () => {
    const MockApiError = ApiError as unknown as new (message: string) => ApiError;
    const error = new MockApiError('from must be on or before to.');
    error.status = 400;
    analyticsOverview.mockRejectedValue(error);
    renderAt('/analytics?from=2026-11-23&to=2026-11-22', <AnalyticsPage />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/from must be on or before to\./)).toBeTruthy();
    expect(screen.getByLabelText('From')).toBeTruthy();
    expect(screen.getByLabelText('To')).toBeTruthy();
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-11-23');
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe('2026-11-22');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('does not overlap a single-point end label with the 0% tick and separates figcaption sentences', async () => {
    analyticsSport.mockResolvedValue({
      sportId: 'football',
      label: 'Football',
      summary: slice({ key: 'football', label: 'Football', w: 1, l: 0, hit: 1, n: 1 }),
      leagues: [],
      markets: [slice({ key: 'moneyline', label: 'moneyline', n: 0 })],
      marketKeys: [],
      confidenceTiers: [],
      oddsBuckets: [],
      tierBucketGrid: [],
      models: [],
      promptVersions: [],
      modelPromptGrid: [],
      parlays: [],
      medianAmerican: null,
      topTags: [
        {
          tag: 'overconfident_favorite',
          label: 'Overconfident favorites',
          runs: 1,
          legs: 1,
          severity: 'info',
          lastSeen: null,
          category: 'calibration',
          openLessons: 0,
        },
      ],
      riskTiers: [],
    });
    analyticsTrend.mockResolvedValue({
      points: [{ idx: 1, day: '2026-01-01', rollingHit: 0, windowN: 1, cumUnits: 0, warming: true }],
      downsampled: false,
    });
    analyticsCalibration.mockResolvedValue({
      sportId: 'football',
      model: { buckets: [], ece: null, mce: null },
      market: { buckets: [], ece: null, mce: null },
    });
    const view = renderAt('/analytics/football', <SportAnalyticsPage />);
    const figcaption = await screen.findByText(/Last window 0\.0%\. Each point is/);
    expect(figcaption.textContent).toContain('Last window 0.0%. Each point is the hit ratio');
    expect(screen.getByText(/Overconfident favorites · info · 1 leg/)).toBeTruthy();
    expect(screen.queryByText(/1 legs/)).toBeNull();
    const sportCells = screen.getAllByRole('cell');
    expect(sportCells.some((cell) => cell.textContent?.includes('\\u2014'))).toBe(false);
    expect(sportCells.some((cell) => cell.textContent === '—')).toBe(true);
    const chart = view.container.querySelector('[data-testid="line-chart"]');
    expect(chart).toBeTruthy();
    const endLabel = Array.from(chart!.querySelectorAll('text')).find((node) => node.textContent === '0.0%');
    const tick = Array.from(chart!.querySelectorAll('text')).find((node) => node.textContent === '0%');
    expect(endLabel && tick).toBeTruthy();
    expect(Math.abs(Number(endLabel!.getAttribute('y')) - Number(tick!.getAttribute('y')))).toBeGreaterThanOrEqual(10);
  });

  it('shows a sport empty state with Export still in the bar', async () => {
    analyticsSport.mockResolvedValue({
      sportId: 'hockey',
      label: 'Hockey',
      summary: slice({ key: 'hockey', label: 'Hockey', n: 0 }),
      leagues: [],
      markets: [],
      marketKeys: [],
      confidenceTiers: [],
      oddsBuckets: [],
      tierBucketGrid: [],
      models: [],
      promptVersions: [],
      modelPromptGrid: [],
      parlays: [],
      medianAmerican: null,
      topTags: [],
      riskTiers: [],
    });
    analyticsTrend.mockResolvedValue({ points: [], downsampled: false });
    analyticsCalibration.mockResolvedValue({
      sportId: 'hockey',
      model: { buckets: [], ece: null, mce: null },
      market: { buckets: [], ece: null, mce: null },
    });
    renderAt('/analytics/hockey', <SportAnalyticsPage />);
    expect(await screen.findByText('No graded Hockey picks in this range.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See all sports' }).getAttribute('href')).toContain('/analytics');
    expect(screen.getByRole('link', { name: 'Export graded picks (CSV)' })).toBeTruthy();
    expect(screen.queryByText('Vs the market')).toBeNull();
    expect(screen.getByLabelText('Risk tier')).toBeTruthy();
  });

  it('uses singular wording for a one-pick sample', () => {
    expect(lowSampleText(1)).toBe(
      'Low sample \u2014 n = 1 decided pick (under 15). Treat the hit ratio as a first data point, not a rate.',
    );
    expect(lowSampleText(2)).toBe(
      'Low sample \u2014 n = 2 decided picks (under 15). Treat the hit ratio as a first data point, not a rate.',
    );
  });

  it('keeps the filter bar and totals when filters match nothing', async () => {
    const user = userEvent.setup();
    analyticsOverview.mockResolvedValue(emptyOverview());
    analyticsGate.mockResolvedValue({
      banner: '',
      recordedGates: [],
      actions: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      cutoffs: [],
    });
    renderAt('/analytics?risk=balanced&from=2099-01-01', <AnalyticsPage />);
    expect(await screen.findByText('No graded picks match these filters.')).toBeTruthy();
    expect(screen.getByText('Try a wider date range or clear a filter.')).toBeTruthy();
    expect(screen.getByLabelText('From')).toBeTruthy();
    expect((screen.getByLabelText('Risk tier') as HTMLSelectElement).value).toBe('balanced');
    // Active-filter chips (incl. inherited Risk) + Clear all stay visible (ANLY-07).
    // The chips' names are their visible text plus the sr span's meaning, not
    // an aria-label override (WCAG 2.5.3).
    expect(screen.getByRole('button', { name: 'Risk: Balanced (35–64) ×— Clear Risk filter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'From: 2099-01-01 ×— Clear From filter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Merge pre-risk runs' }));
    await vi.waitFor(() =>
      expect(analyticsOverview.mock.calls.some((call) => String(call[0]).includes('mergePreRisk=1'))).toBe(true),
    );
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await vi.waitFor(() =>
      expect(analyticsOverview.mock.calls.some((call) => String(call[0]) === 'groupBy=league')).toBe(true),
    );
  });

  it('shows the import empty state only when nothing is imported, and surfaces rescan errors', async () => {
    const user = userEvent.setup();
    analyticsFilters.mockResolvedValue({ ...filtersFixture, graded: 0, pending: 0 });
    analyticsOverview.mockResolvedValue(emptyOverview());
    analyticsGate.mockResolvedValue({
      banner: '',
      recordedGates: [],
      actions: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 0, l: 0, n: 0 }),
      cutoffs: [],
    });
    importReview.mockRejectedValue(new Error('Import failed loudly'));
    renderAt('/analytics?risk=balanced', <AnalyticsPage />);
    expect(await screen.findByText('No runs have been imported for analysis yet.')).toBeTruthy();
    expect(
      screen.getByText(
        'Import saved runs in Review, then return here. Rescan re-imports saved slates from disk; it does not grade games.',
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText('From')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Rescan' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Import failed loudly');
  });

  it('chips the totals and flips hit ratios, shades nothing without recorded gates, and skips n = 0 chips', async () => {
    const overview = emptyOverview();
    overview.graded = 3;
    overview.totals = slice({ key: 'all', label: 'All sports', w: 2, l: 1, hit: 0.66, n: 3, lowSample: true });
    overview.flipTakes = slice({
      key: 'spread-flip',
      label: 'Spread flip',
      w: 1,
      l: 1,
      hit: 0.5,
      n: 2,
      lowSample: true,
    });
    analyticsOverview.mockResolvedValue(overview);
    analyticsGate.mockResolvedValue({
      banner: 'Simulation only. No verify gates were recorded in these runs, so cutoffs below are illustrative only.',
      recordedGates: [],
      actions: [],
      flipTakes: slice({ key: 'spread-flip', label: 'Spread flip', w: 1, l: 1, hit: 0.5, n: 2, lowSample: true }),
      cutoffs: [{ ...slice({ key: '0.8', label: '0.8', n: 0, lowSample: true }), cutoff: 0.8 }],
    });
    renderAt('/analytics', <AnalyticsPage />);
    expect(await screen.findByRole('cell', { name: '0.80' })).toBeTruthy();
    expect(screen.queryByText('0.80 (recorded gate)')).toBeNull();
    expect(screen.getByText(lowSampleText(3))).toBeTruthy();
    expect(screen.getByText(lowSampleText(2))).toBeTruthy();
    expect(screen.queryByText(/n = 0 decided/)).toBeNull();
  });

  it('declines to name a calibration gap from low-sample buckets', async () => {
    analyticsSport.mockResolvedValue({
      sportId: 'football',
      label: 'Football',
      summary: slice({ key: 'football', label: 'Football', w: 2, l: 1, hit: 0.66, n: 3, lowSample: true }),
      leagues: [],
      markets: [],
      marketKeys: [],
      confidenceTiers: [],
      oddsBuckets: [],
      tierBucketGrid: [],
      models: [],
      promptVersions: [],
      modelPromptGrid: [],
      parlays: [],
      medianAmerican: null,
      topTags: [],
      riskTiers: [],
    });
    analyticsTrend.mockResolvedValue({ points: [], downsampled: false });
    analyticsCalibration.mockResolvedValue({
      sportId: 'football',
      // n = 20 with the server low-sample flag set: the refusal follows the
      // flag, not a hardcoded 15 threshold in the page.
      model: {
        buckets: [{ key: '0.00-0.10', n: 20, meanP: 0.05, hitRate: 0, gap: -0.05, lowSample: true }],
        ece: null,
        mce: null,
      },
      market: {
        buckets: [{ key: '0.00-0.10', n: 2, meanP: 0.05, hitRate: 0, gap: -0.05, lowSample: true }],
        ece: null,
        mce: null,
      },
    });
    renderAt('/analytics/football', <SportAnalyticsPage />);
    expect(await screen.findByText('Not enough picks to call a calibration gap yet.')).toBeTruthy();
    expect(screen.queryByText(/Biggest gap/)).toBeNull();
  });
});
