import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilitiesDto, ParlayAnalysisDto, ParlaySlipDto } from '../../../../shared/contracts.js';
import { ParlayIntelligencePage } from './ParlayIntelligenceView';

const api = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  rememberSession: vi.fn(),
  resolveParlayLink: vi.fn(),
  analyzeParlaySlip: vi.fn(),
  listParlaySlips: vi.fn(),
  getParlaySlip: vi.fn(),
}));

vi.mock('../../app/api', () => api);

const caps = {
  schemaVersion: 1,
  serverTime: '2026-12-01T00:00:00Z',
  models: [
    { id: 'jev', label: 'Jev', configured: true, missing: [] },
    { id: 'tail-jev', label: 'Tail-Jev', configured: false, missing: ['AUTOJEV_URL'] },
  ],
  sources: [],
  sports: [],
  actions: [],
  activeRunId: null,
  latestRunId: null,
  csrfToken: 'csrf-token-value-ok',
  submissionTtlMs: 1000,
  clockSkewMs: 0,
  curl: 'present',
  playwright: 'missing',
  storage: 'ready',
} as CapabilitiesDto;

const summary = {
  legCount: 2,
  activeLegCount: 2,
  sharedParlayAmerican: null,
  calculatedAmerican: 180,
  calculatedDecimal: 2.8,
  rawCombinedImpliedProb: 0.36,
  fairCombinedWinProb: 0.125,
  oneInN: 8,
  estimatedHoldPct: 0.01,
  tenPayout: 28,
  hundredPayout: 280,
  sameGameGroups: [],
  overallRating: 'mixed' as const,
  overallHeadline: 'Slip loaded. Fair chance is ready.',
  weakestLegId: 'leg_bbbbbbbb',
  dropWeakestPreview: null,
};

const slip: ParlaySlipDto = {
  slipId: 'slip_0123456789abcdef',
  book: 'hardrock',
  bookLabel: 'Hard Rock Bet',
  sourceUrl: 'https://share.hardrock.bet/Pt0T/bet',
  createdAt: '2026-12-01T23:00:00.000Z',
  updatedAt: '2026-12-01T23:00:00.000Z',
  sharedParlayAmerican: null,
  notice: null,
  summary,
  legs: [
    {
      legId: 'leg_aaaaaaaa',
      selectionRef: '891421064219984292',
      sport: 'Football',
      league: 'NFL',
      oddsKey: 'americanfootball_nfl',
      eventId: '1',
      matchup: 'Las Vegas Raiders @ Kansas City Chiefs',
      homeTeam: 'Kansas City Chiefs',
      awayTeam: 'Las Vegas Raiders',
      kickoff: '2026-12-07T21:25:00.000Z',
      kickoffLabel: 'Sun Dec 7, 4:25 PM',
      market: 'spread',
      statKey: null,
      selectionLabel: 'Kansas City Chiefs -3.5',
      team: 'Kansas City Chiefs',
      player: null,
      side: 'Kansas City Chiefs',
      point: -3.5,
      sharedAmericanPrice: -110,
      liveAmericanPrice: -110,
      effectiveAmericanPrice: -110,
      effectiveBook: 'Hard Rock Bet',
      bestPrice: null,
      rawImpliedProb: 0.524,
      fairWinProb: 0.5,
      probMethod: 'devig-2way',
      status: 'resolved',
      note: null,
    },
    {
      legId: 'leg_bbbbbbbb',
      selectionRef: '8524803380690944416',
      sport: 'Basketball',
      league: 'NBA',
      oddsKey: 'basketball_nba',
      eventId: '2',
      matchup: 'Chicago Bulls @ Milwaukee Bucks',
      homeTeam: 'Milwaukee Bucks',
      awayTeam: 'Chicago Bulls',
      kickoff: '2026-12-09T00:30:00.000Z',
      kickoffLabel: 'Mon Dec 8, 7:30 PM',
      market: 'moneyline',
      statKey: null,
      selectionLabel: 'Chicago Bulls ML',
      team: 'Chicago Bulls',
      player: null,
      side: 'Chicago Bulls',
      point: null,
      sharedAmericanPrice: 195,
      liveAmericanPrice: 195,
      effectiveAmericanPrice: 195,
      effectiveBook: 'Hard Rock Bet',
      bestPrice: null,
      rawImpliedProb: 0.339,
      fairWinProb: 0.25,
      probMethod: 'raw-onesided',
      status: 'resolved',
      note: 'One-sided market (includes book hold).',
    },
  ],
};

const analysis = {
  slipId: slip.slipId,
  model: 'jev',
  modelLabel: 'Jev',
  analyzedAt: '2026-12-01T23:05:00.000Z',
  inputTokens: 20,
  outputTokens: 8,
  notice: null,
  summary: { ...summary, overallHeadline: 'Mixed bag — one leg is weak.' },
  legs: slip.legs.map((leg, index) => ({
    ...leg,
    grade: index === 0 ? 'take' as const : 'fade' as const,
    gradeLabel: index === 0 ? 'Good pick' : 'Fade',
    headline: index === 0 ? 'Good pick — Kansas City is 9-2 with a +8.4 recent margin.' : 'Risky leg — Milwaukee recent form cuts against Chicago.',
    bullets: [{ tone: index === 0 ? 'positive' as const : 'negative' as const, label: 'Recent form', text: index === 0 ? '9-2, +8.4 margin.' : '1-4 in the last 5.' }],
    verdict: index === 0 ? 'supported' as const : 'contradicted' as const,
    confidence: index === 0 ? 0.91 : 0.86,
    probabilities: { supported: index === 0 ? 0.91 : 0.07, contradicted: index === 0 ? 0.04 : 0.86, unsupported: 0.05 },
    evidenceStrength: 'strong' as const,
    rawEvidenceBrief: 'Stored brief.',
  })),
} as ParlayAnalysisDto;

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/parlay-intelligence']}>
        <Routes>
          <Route path="/parlay-intelligence" element={children} />
          <Route path="/parlay-intelligence/:slipId" element={children} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<ParlayIntelligencePage />, { wrapper });
}

afterEach(() => {
  cleanup();
  api.bootstrap.mockReset();
  api.resolveParlayLink.mockReset();
  api.analyzeParlaySlip.mockReset();
  api.getParlaySlip.mockReset();
  api.listParlaySlips.mockReset();
});

describe('Parlay intelligence', () => {
  it('shows the extracted lines before analysis and recomputes when a leg is unchecked', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.resolveParlayLink.mockResolvedValue(slip);
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    api.analyzeParlaySlip.mockResolvedValue(analysis);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Parlay intelligence' })).toBeTruthy();
    await user.type(screen.getByLabelText('Share link'), 'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/1');
    expect(screen.getByText(/Detected Hard Rock Bet/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Load slip' }));
    expect(await screen.findByText(/Kansas City Chiefs -3.5/)).toBeTruthy();
    expect(screen.getAllByText(/Chicago Bulls ML/).length).toBeGreaterThan(0);
    expect(api.analyzeParlaySlip).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Extracted slip').textContent).toMatch(/12\.5%/);
    await user.click(screen.getByRole('checkbox', { name: /Leg 2/ }));
    expect(screen.getByLabelText('Extracted slip').textContent).toMatch(/50\.0%/);
    await user.click(screen.getByRole('button', { name: 'Analyze parlay' }));
    expect(await screen.findByText(/Good pick —/)).toBeTruthy();
    expect(screen.getByText(/Risky leg —/)).toBeTruthy();
    expect(screen.getByText(/\+ Recent form/)).toBeTruthy();
    await user.click(screen.getAllByText('Show model details')[0]!);
    expect(screen.getAllByText(/Stored brief/).length).toBeGreaterThan(0);
  });
});
