import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilitiesDto, ParlayAnalysisDto, ParlaySlipDto } from '../../../../shared/contracts.js';
import styles from './intelligence.module.css';
import { editDrafts, pasteDrafts } from './leg-model';
import { ParlayIntelligencePage } from './ParlayIntelligenceView';

const api = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  rememberSession: vi.fn(),
  resolveParlayLink: vi.fn(),
  analyzeParlaySlip: vi.fn(),
  listParlaySlips: vi.fn(),
  getParlaySlip: vi.fn(),
  deleteParlaySlip: vi.fn(),
}));

vi.mock('../../app/api', () => ({
  ...api,
  ApiError: class ApiError extends Error {
    status = 0;
    code = '';
    runId: string | null = null;
  },
}));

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
    grade: index === 0 ? ('take' as const) : ('fade' as const),
    gradeLabel: index === 0 ? 'Good pick' : 'Fade',
    headline:
      index === 0
        ? 'Good pick — Kansas City is 9-2 with a +8.4 recent margin.'
        : 'Risky leg — Milwaukee recent form cuts against Chicago.',
    bullets: [
      {
        tone: index === 0 ? ('positive' as const) : ('negative' as const),
        label: 'Recent form',
        text: index === 0 ? '9-2, +8.4 margin.' : '1-4 in the last 5.',
      },
    ],
    verdict: index === 0 ? ('supported' as const) : ('contradicted' as const),
    confidence: index === 0 ? 0.91 : 0.86,
    probabilities: {
      supported: index === 0 ? 0.91 : 0.07,
      contradicted: index === 0 ? 0.04 : 0.86,
      unsupported: 0.05,
    },
    evidenceStrength: 'strong' as const,
    rawEvidenceBrief: 'Stored brief.',
  })),
} as ParlayAnalysisDto;

function renderPage(initial = '/parlay-intelligence') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path="/parlay-intelligence" element={children} />
          <Route path="/parlay-intelligence/:slipId" element={children} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  render(<ParlayIntelligencePage />, { wrapper });
  return queryClient;
}

afterEach(() => {
  cleanup();
  editDrafts.clear();
  pasteDrafts.clear();
  api.bootstrap.mockReset();
  api.resolveParlayLink.mockReset();
  api.analyzeParlaySlip.mockReset();
  api.getParlaySlip.mockReset();
  api.listParlaySlips.mockReset();
  api.deleteParlaySlip.mockReset();
});

describe('Parlay intelligence', () => {
  it('pastes the clipboard into the share link field', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    const readText = vi.fn().mockResolvedValue(' https://sportsbook.fanduel.com/addToBetslip?marketId=1 ');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Parlay intelligence' })).toBeTruthy();
    expect(
      screen.getByText(
        'Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel. Previewing the slip is free. Analyzing uses the model you pick below and may use its tokens.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Tip: you can paste a book link anywhere on this page — it will fill this box and open it.'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Search slips')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Paste' }));
    expect(readText).toHaveBeenCalled();
    expect((screen.getByLabelText('Share link') as HTMLTextAreaElement).value).toBe(
      'https://sportsbook.fanduel.com/addToBetslip?marketId=1',
    );
  });

  it('shows the extracted lines before analysis and recomputes when a leg is unchecked', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.resolveParlayLink.mockResolvedValue(slip);
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    // The fake server answer: only the legs the request marked included are analyzed.
    api.analyzeParlaySlip.mockImplementation(async (body: { legs: { legId: string; included?: boolean }[] }) => ({
      ...analysis,
      legs: analysis.legs.filter((leg) => body.legs.find((edit) => edit.legId === leg.legId)?.included !== false),
    }));
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Parlay intelligence' })).toBeTruthy();
    await user.type(
      screen.getByLabelText('Share link'),
      'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/1',
    );
    expect(screen.getByText('Hard Rock Bet', { selector: 'span' }).getAttribute('data-detected')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Load slip' }));
    expect((await screen.findAllByText(/Kansas City Chiefs/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/spread -3\.5/)).toBeTruthy();
    expect(screen.getAllByText(/Chicago Bulls/).length).toBeGreaterThan(0);
    expect(api.analyzeParlaySlip).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Extracted slip').textContent).toMatch(/12\.5%/);
    await user.click(screen.getByRole('checkbox', { name: /leg 2/i }));
    expect(screen.getByLabelText('Extracted slip').textContent).toMatch(/50\.0%/);
    await user.click(screen.getByRole('button', { name: 'Analyze parlay' }));
    expect(await screen.findByText(/Good pick —/)).toBeTruthy();
    expect(screen.queryByText(/Risky leg —/)).toBeNull();
    // The excluded leg stays on the slip, still unchecked.
    expect(screen.getAllByText(/Chicago Bulls/).length).toBeGreaterThan(0);
    expect(screen.getByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: /leg 2/i }) as HTMLInputElement).checked).toBe(false);
    expect(api.analyzeParlaySlip).toHaveBeenCalledTimes(1);
    const posted = api.analyzeParlaySlip.mock.calls[0]?.[0] as {
      slipId: string;
      legs: { legId: string; included: boolean }[];
    };
    expect(posted.slipId).toBe(slip.slipId);
    expect(posted.legs.find((edit) => edit.legId === 'leg_aaaaaaaa')?.included).toBe(true);
    expect(posted.legs.find((edit) => edit.legId === 'leg_bbbbbbbb')?.included).toBe(false);
    await user.click(screen.getAllByText('Show model details')[0]!);
    expect(screen.getAllByText(/Stored brief/).length).toBeGreaterThan(0);
  });

  it('recomputes the headline and drops stale analysis after an edit or check change', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 1/i })).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /leg 1/i }));
    const slipBox = screen.getByLabelText('Extracted slip');
    expect(slipBox.textContent).not.toMatch(/Mixed bag — one leg is weak/);
    expect(slipBox.textContent).toMatch(/25\.0% fair chance/);
    expect(screen.queryByText(/Good pick —/)).toBeNull();
    expect(screen.queryByText(/Risky leg —/)).toBeNull();
  });

  it('recomputes the same-game note from the current included legs', async () => {
    const user = userEvent.setup();
    const sameSlip: ParlaySlipDto = {
      ...slip,
      legs: slip.legs.map((leg) => ({ ...leg, eventId: 'same-event', matchup: 'Same Game' })),
    };
    const sameAnalysis = {
      ...analysis,
      legs: analysis.legs.map((leg) => ({ ...leg, eventId: 'same-event', matchup: 'Same Game' })),
      summary: {
        ...analysis.summary,
        sameGameGroups: [
          {
            matchup: 'Same Game',
            legIds: [sameSlip.legs[0]!.legId, sameSlip.legs[1]!.legId],
            relation: 'conflicting_legs' as const,
            note: 'Stale conflict note.',
          },
        ],
      },
    } as ParlayAnalysisDto;
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip: sameSlip, analysis: sameAnalysis });
    renderPage(`/parlay-intelligence/${sameSlip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 1/i })).toBeTruthy();
    expect(screen.getByText(/Stale conflict note/)).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /leg 1/i }));
    expect(screen.queryByText(/Stale conflict note/)).toBeNull();
    expect(screen.queryByText(/Same Game: /)).toBeNull();
  });

  it('keeps an unchecked leg when the saved slip query refetches', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    const queryClient = renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /leg 2/i }));
    expect((screen.getByRole('checkbox', { name: /leg 2/i }) as HTMLInputElement).checked).toBe(false);
    await queryClient.refetchQueries({ queryKey: ['parlay-slip', slip.slipId] });
    expect((screen.getByRole('checkbox', { name: /leg 2/i }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
  });

  it('follows a Side edit onto the other club in the posted leg', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    api.analyzeParlaySlip.mockResolvedValue(analysis);
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    await user.click(screen.getAllByText('Edit leg')[1]!);
    const side = screen.getByLabelText('Leg 2 side') as HTMLInputElement;
    expect(side.value).toBe('Chicago Bulls');
    await user.clear(side);
    await user.type(side, 'Milwaukee Bucks');
    await user.click(screen.getByRole('button', { name: 'Analyze parlay' }));
    expect(await screen.findByText(/Good pick —/)).toBeTruthy();
    const posted = api.analyzeParlaySlip.mock.calls[0]?.[0] as {
      legs: { legId: string; team: string | null; side: string | null }[];
    };
    const second = posted.legs.find((edit) => edit.legId === 'leg_bbbbbbbb');
    expect(second?.side).toBe('Milwaukee Bucks');
    expect(second?.team).toBe('Milwaukee Bucks');
  });

  it('keeps a minus while a line is typed in the leg editor', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 1/i })).toBeTruthy();
    const edit = screen.getAllByRole('button', { name: 'Edit leg' })[0]!;
    expect(edit.getAttribute('aria-expanded')).toBe('false');
    expect(edit.hasAttribute('aria-controls')).toBe(false);
    await user.click(edit);
    expect(edit.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(edit.getAttribute('aria-controls') ?? '')).toBeTruthy();
    expect(
      screen.getAllByText(
        'Required fields are marked *. Changes update the payout preview immediately and are kept on this device until you analyze, delete, or load the slip again.',
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('Away team').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Home team').length).toBeGreaterThan(0);
    expect(screen.getAllByText('American price (e.g. -150 or +130) *').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Line (spread/total points, blank for moneyline)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Kickoff (Eastern)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Shown as (selection text) *').length).toBeGreaterThan(0);
    const line = screen.getByLabelText('Leg 1 line') as HTMLInputElement;
    expect(line.value).toBe('-3.5');
    await user.clear(line);
    expect(line.value).toBe('');
    await user.type(line, '-3.5');
    expect(line.value).toBe('-3.5');
    expect(screen.getAllByText(/spread -3\.5/).length).toBeGreaterThan(0);
  });

  it('counts priced legs separately from checked flags when a price is invalid', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 1/i })).toBeTruthy();
    await user.click(screen.getAllByText('Edit leg')[0]!);
    const price = screen.getByLabelText('Leg 1 price') as HTMLInputElement;
    fireEvent.change(price, { target: { value: 'abc' } });
    expect(screen.getByRole('heading', { name: '1 priced leg · 2 checked' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '2 checked legs' })).toBeNull();
    expect((screen.getByRole('button', { name: /complete each checked leg/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('rejects invalid line text and keeps a moneyline line blank and disabled', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 1/i })).toBeTruthy();
    await user.click(screen.getAllByText('Edit leg')[0]!);
    const spreadLine = screen.getByLabelText('Leg 1 line') as HTMLInputElement;
    expect(spreadLine.value).toBe('-3.5');
    fireEvent.change(spreadLine, { target: { value: 'abc' } });
    expect(spreadLine.value).toBe('-3.5');
    expect(screen.getAllByText(/spread -3\.5/).length).toBeGreaterThan(0);
    await user.click(screen.getAllByText('Edit leg')[1]!);
    const moneylineLine = screen.getByLabelText('Leg 2 line') as HTMLInputElement;
    expect(moneylineLine.disabled).toBe(true);
    expect(moneylineLine.value).toBe('');
    expect(screen.getAllByText(/moneyline/).some((node) => node.textContent?.includes('moneyline -3.5'))).toBe(false);
  });

  it('clears the editor when another slip id is opened before that slip loads', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValueOnce({ slip, analysis: null });
    api.getParlaySlip.mockRejectedValueOnce(new Error('That slip is not saved on this machine.'));
    const first = renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    first.unmount();
    cleanup();
    renderPage('/parlay-intelligence/slip_ffff000011112222');
    await screen.findByRole('heading', { name: 'Parlay intelligence' });
    expect(screen.queryByRole('checkbox', { name: /leg 1/i })).toBeNull();
    // No slip is loaded, so Analyze is not offered and the previous slip is never posted.
    expect(screen.queryByRole('button', { name: /Analyze parlay/ })).toBeNull();
    expect(api.analyzeParlaySlip).not.toHaveBeenCalled();
  });

  it('an unread Hard Rock slip stays closed and offers the editor', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.resolveParlayLink.mockResolvedValue({
      ...slip,
      legs: [],
      notice: '0 of 4 selections came back from Hard Rock Bet.',
      summary: {
        ...summary,
        legCount: 0,
        activeLegCount: 0,
        fairCombinedWinProb: null,
        overallHeadline: 'The link did not include a readable line.',
      },
    });
    api.getParlaySlip.mockResolvedValue({
      slip: {
        ...slip,
        legs: [],
        notice: '0 of 4 selections came back from Hard Rock Bet.',
        summary: {
          ...summary,
          legCount: 0,
          activeLegCount: 0,
          fairCombinedWinProb: null,
          overallHeadline: 'The link did not include a readable line.',
        },
      },
      analysis: null,
    });
    const user = userEvent.setup();
    renderPage();
    await user.type(
      screen.getByLabelText('Share link'),
      'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/1',
    );
    await user.click(screen.getByRole('button', { name: 'Load slip' }));
    expect(await screen.findByText('0 of 4 selections came back from Hard Rock Bet.')).toBeTruthy();
    expect(screen.queryByText(/4-leg parlay/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'No priced legs yet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /complete each checked leg/ }).hasAttribute('disabled')).toBe(true);
    expect(
      screen.getByRole('button', { name: /complete each checked leg/ }).getAttribute('aria-describedby'),
    ).toContain('intel-ready-note');
    expect(
      screen.getByText('Complete each checked leg first: selection, market, league, and American price.'),
    ).toBeTruthy();
    const sourceLink = screen.getByRole('link', { name: 'https://share.hardrock.bet/Pt0T/bet' });
    expect(sourceLink.getAttribute('href')).toBe('https://share.hardrock.bet/Pt0T/bet');
    expect(sourceLink.getAttribute('title')).toBe('https://share.hardrock.bet/Pt0T/bet');
    expect(screen.queryByText('Leg 1')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add leg' }));
    expect(screen.getByText('Needs edit: price, market, league')).toBeTruthy();
    expect(screen.getByLabelText('Leg 1 away')).toBeTruthy();
    expect(screen.getByLabelText('Leg 1 home')).toBeTruthy();
    expect(screen.getByLabelText('Leg 1 player')).toBeTruthy();
    expect(screen.getByLabelText('Leg 1 price')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText('0 of 4 selections came back from Hard Rock Bet.')).toBeNull();
    expect(screen.getByLabelText('Share link')).toBeTruthy();
  });

  it('an unread DraftKings post does not use the post id as the pick', async () => {
    const postId = '6f63ed06-4ea0-440c-a1d2-6f6c7115cef7';
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.resolveParlayLink.mockResolvedValue({
      ...slip,
      book: 'draftkings',
      bookLabel: 'DraftKings',
      legs: [],
      notice: 'The DraftKings link was seen and the slip was not read.',
    });
    api.getParlaySlip.mockResolvedValue({
      slip: {
        ...slip,
        book: 'draftkings',
        bookLabel: 'DraftKings',
        legs: [],
        notice: 'The DraftKings link was seen and the slip was not read.',
      },
      analysis: null,
    });
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText('Share link'), `https://sportsbook.draftkings.com/social/post/${postId}`);
    await user.click(screen.getByRole('button', { name: 'Load slip' }));
    expect(await screen.findByText('The DraftKings link was seen and the slip was not read.')).toBeTruthy();
    expect(screen.queryByText(postId)).toBeNull();
    expect(screen.queryByText('Leg 1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add leg' })).toBeTruthy();
  });

  it('history names the open slip and a rejected host leaves it mounted', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({
      slips: [
        {
          slipId: slip.slipId,
          book: 'hardrock',
          bookLabel: 'Hard Rock Bet',
          legCount: 1,
          pricedCount: 1,
          createdAt: slip.createdAt,
          updatedAt: slip.updatedAt,
          analyzed: false,
          headline: 'One priced leg.',
        },
        {
          slipId: 'slip_fedcba9876543210',
          book: 'draftkings',
          bookLabel: 'DraftKings',
          legCount: 4,
          pricedCount: 4,
          createdAt: '2026-12-01T22:00:00.000Z',
          updatedAt: '2026-12-01T22:00:00.000Z',
          analyzed: true,
          headline: 'Four legs analyzed.',
        },
        {
          slipId: 'slip_0011223344556677',
          book: 'fanduel',
          bookLabel: 'FanDuel',
          legCount: 0,
          pricedCount: 0,
          createdAt: '2026-12-01T22:05:00.000Z',
          updatedAt: '2026-12-01T22:05:00.000Z',
          analyzed: false,
          headline: '0 of 2 selections came back from FanDuel.',
        },
      ],
    });
    api.resolveParlayLink.mockResolvedValueOnce(slip);
    api.resolveParlayLink.mockRejectedValueOnce(
      new Error('Paste a DraftKings, Hard Rock Bet, BetMGM, or FanDuel link.'),
    );
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    const user = userEvent.setup();
    renderPage();
    await user.type(
      screen.getByLabelText('Share link'),
      'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/1',
    );
    await user.click(screen.getByRole('button', { name: 'Load slip' }));
    expect(await screen.findByText(/spread -3\.5/)).toBeTruthy();
    expect(screen.getByText(/1 leg/)).toBeTruthy();
    expect(screen.getByText(/4 legs/)).toBeTruthy();
    expect(screen.getByText('2 selections', { selector: 'span' })).toBeTruthy();
    expect(screen.getByText('Unpriced', { selector: 'span' })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Filter slips'), 'Analyzed');
    expect(screen.queryByText('1 leg')).toBeNull();
    expect(screen.getByText('4 legs')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Filter slips'), 'all');
    await user.type(screen.getByLabelText('Search slips'), 'zzzz');
    expect(screen.getByText('No slips match.')).toBeTruthy();
    await user.clear(screen.getByLabelText('Search slips'));
    await user.click(screen.getByRole('button', { name: 'Delete FanDuel 2 selections' }));
    expect(screen.getByText('Delete this slip for good?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Delete this slip for good?')).toBeNull();
    expect(screen.getByRole('link', { current: 'page' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Paste another link' }));
    await user.clear(screen.getByLabelText('Share link'));
    await user.type(screen.getByLabelText('Share link'), 'https://example.com/not-a-book');
    await user.click(screen.getByRole('button', { name: 'Load slip' }));
    expect((await screen.findByRole('alert')).textContent ?? '').toMatch(/FanDuel link/);
    expect(screen.getAllByText(/Kansas City Chiefs/).length).toBeGreaterThan(0);
  });

  it('leaves the deleted slip and does not request it again', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({
      slips: [
        {
          slipId: slip.slipId,
          book: 'hardrock',
          bookLabel: 'Hard Rock Bet',
          legCount: 1,
          pricedCount: 1,
          createdAt: slip.createdAt,
          updatedAt: slip.updatedAt,
          analyzed: false,
          headline: 'One priced leg.',
        },
      ],
    });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    api.deleteParlaySlip.mockResolvedValue(undefined);
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect((await screen.findAllByText(/Kansas City Chiefs/)).length).toBeGreaterThan(0);
    expect(api.getParlaySlip).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Delete Hard Rock Bet 1 leg' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByLabelText('Share link')).toBeTruthy();
    expect(api.getParlaySlip).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('That saved slip could not be opened.')).toBeNull();
  });

  it('says a missing slip was not found', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockRejectedValue(Object.assign(new Error('missing'), { code: 'SLIP_NOT_FOUND', status: 404 }));
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByText(/That slip was not found/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Parlay intelligence' }).getAttribute('href')).toBe(
      '/parlay-intelligence',
    );
    expect(screen.queryByText('That saved slip could not be opened.')).toBeNull();
  });

  it('groups dead reads under one collapsed summary and leads with readable slips', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({
      slips: [
        {
          slipId: slip.slipId,
          book: 'hardrock',
          bookLabel: 'Hard Rock Bet',
          legCount: 1,
          pricedCount: 1,
          createdAt: slip.createdAt,
          updatedAt: slip.updatedAt,
          analyzed: false,
          headline: 'One priced leg.',
        },
        {
          slipId: 'slip_1111111111111111',
          book: 'draftkings',
          bookLabel: 'DraftKings',
          legCount: 0,
          pricedCount: 0,
          createdAt: '2026-12-01T22:00:00.000Z',
          updatedAt: '2026-12-01T22:00:00.000Z',
          analyzed: false,
          headline: 'The DraftKings link was seen and the slip was not read.',
        },
        {
          slipId: 'slip_2222222222222222',
          book: 'fanduel',
          bookLabel: 'FanDuel',
          legCount: 0,
          pricedCount: 0,
          createdAt: '2026-12-01T21:00:00.000Z',
          updatedAt: '2026-12-01T21:00:00.000Z',
          analyzed: false,
          headline: 'The FanDuel link was seen and the slip was not read.',
        },
      ],
    });
    renderPage();
    const summary = await screen.findByText('Not read (2) · Share link unread');
    const details = summary.closest('details') as HTMLDetailsElement;
    expect(details.hasAttribute('open')).toBe(false);
    expect(within(details).getAllByText(/was seen and the slip was not read/).length).toBe(2);
    const readable = screen.getByText('One priced leg.');
    expect(readable.closest('details')).toBeNull();
    expect(screen.getByText('Read', { selector: 'span' })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Filter slips'), 'Not read');
    expect(screen.queryByText(/Not read \(2\)/)).toBeNull();
    const flat = screen.getAllByText(/was seen and the slip was not read/);
    expect(flat.length).toBe(2);
    expect(flat[0]!.closest('details')).toBeNull();
  });

  it('opens the dead-read group when the open slip is a dead read', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({
      slips: [
        {
          slipId: slip.slipId,
          book: 'hardrock',
          bookLabel: 'Hard Rock Bet',
          legCount: 1,
          pricedCount: 1,
          createdAt: slip.createdAt,
          updatedAt: slip.updatedAt,
          analyzed: false,
          headline: 'One priced leg.',
        },
        {
          slipId: 'slip_3333333333333333',
          book: 'draftkings',
          bookLabel: 'DraftKings',
          legCount: 0,
          pricedCount: 0,
          createdAt: '2026-12-01T22:00:00.000Z',
          updatedAt: '2026-12-01T22:00:00.000Z',
          analyzed: false,
          headline: 'The DraftKings link was seen and the slip was not read.',
        },
      ],
    });
    api.getParlaySlip.mockResolvedValue({
      slip: {
        ...slip,
        slipId: 'slip_3333333333333333',
        book: 'draftkings',
        bookLabel: 'DraftKings',
        legs: [],
        notice: 'The DraftKings link was seen and the slip was not read.',
      },
      analysis: null,
    });
    renderPage('/parlay-intelligence/slip_3333333333333333');
    const summary = await screen.findByText('Not read (1) · Share link unread');
    expect(summary.closest('details')?.hasAttribute('open')).toBe(true);
  });

  it('marks the weakest leg, meters fair chance, and shows hold on the summary', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    expect(screen.getAllByText('Weakest leg').length).toBe(1);
    expect(screen.getByText('Weakest leg').closest('article')?.className ?? '').toContain(styles.legWeakest);
    expect(screen.getByRole('meter', { name: 'Fair win chance 50%' }).getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByRole('meter', { name: 'Fair win chance 25%' }).getAttribute('aria-valuenow')).toBe('25');
    const summaryText = screen.getByLabelText('Extracted slip').textContent ?? '';
    expect(summaryText).toMatch(/Break-even chance \(incl\. vig\)/);
    expect(summaryText).toMatch(/Book edge \(hold\)/);
    expect(summaryText).toMatch(/5\.3%/);
    expect(
      screen
        .getByText(/Book edge \(hold\)/)
        .closest('span')
        ?.getAttribute('title'),
    ).toBe('What the book keeps on average, before your picks are graded');
    expect(screen.getByRole('heading', { name: '2 priced legs' })).toBeTruthy();
    expect(summaryText).toMatch(/saved from Hard Rock Bet/);
    expect(summaryText).toMatch(/\(~1 in 8 to hit\)/);
    expect(summaryText).not.toMatch(/Vig break-even/);
    expect(screen.getByRole('checkbox', { name: 'Include leg 2: Chicago Bulls ML' })).toBeTruthy();
  });

  it('badges the evidence strength on analyzed legs', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    expect(screen.getAllByText('Evidence: strong').length).toBe(2);
  });

  it('shows an analyze failure in the loaded state, outside the paste form', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    api.analyzeParlaySlip.mockRejectedValue(new Error('boom'));
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Analyze parlay' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The parlay was not analyzed.');
    expect(screen.queryByLabelText('Share link')).toBeNull();
  });

  it('disables Analyze when the selected model is not configured', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Model'), 'tail-jev');
    const analyze = screen.getByRole('button', {
      name: 'Analyze parlay, Tail-Jev is not configured',
    }) as HTMLButtonElement;
    expect(analyze.disabled).toBe(true);
    expect(analyze.getAttribute('aria-describedby')).toContain('intel-model-note');
    expect(screen.getByText(/Set AUTOJEV_URL in \.env before Tail-Jev can analyze\./)).toBeTruthy();
  });

  it('fills and opens the share field on a window paste of a book link', async () => {
    const link = 'https://sportsbook.fanduel.com/addToBetslip?marketId=1';
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByText(/Loaded from Hard Rock Bet/)).toBeTruthy();
    fireEvent.paste(window, { clipboardData: { getData: () => link } });
    const area = (await screen.findByLabelText('Share link')) as HTMLTextAreaElement;
    expect(area.value).toBe(link);
  });

  it('ignores a window paste that is not a book link', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Parlay intelligence' })).toBeTruthy();
    fireEvent.paste(window, { clipboardData: { getData: () => 'just some text' } });
    expect((screen.getByLabelText('Share link') as HTMLTextAreaElement).value).toBe('');
  });

  it('ignores a paste while the share field has focus', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Parlay intelligence' })).toBeTruthy();
    const area = screen.getByLabelText('Share link') as HTMLTextAreaElement;
    area.focus();
    fireEvent.paste(area, {
      clipboardData: { getData: () => 'https://sportsbook.fanduel.com/addToBetslip?marketId=1' },
    });
    expect(area.value).toBe('');
  });

  it('keeps the trigger Delete quiet and fills only the confirm Delete in Recent slips', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({
      slips: [
        {
          slipId: slip.slipId,
          book: 'hardrock',
          bookLabel: 'Hard Rock Bet',
          legCount: 1,
          pricedCount: 1,
          createdAt: slip.createdAt,
          updatedAt: slip.updatedAt,
          analyzed: false,
          headline: 'One priced leg.',
        },
      ],
    });
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Delete Hard Rock Bet 1 leg' });
    expect(trigger.className).toContain(styles.deleteBtn);
    await user.click(trigger);
    expect(screen.getByText('Delete this slip for good?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' }).className).not.toContain(styles.deleteBtn);
    expect(screen.getByRole('button', { name: 'Cancel' }).className).toContain(styles.deleteBtn);
  });

  it('restores unchecked legs after leaving and returning to the slip', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    api.getParlaySlip.mockResolvedValue({ slip, analysis: null });
    api.analyzeParlaySlip.mockResolvedValue(analysis);
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /leg 2/i }));
    expect((screen.getByRole('checkbox', { name: /leg 2/i }) as HTMLInputElement).checked).toBe(false);
    cleanup();
    renderPage(`/parlay-intelligence/${slip.slipId}`);
    expect(await screen.findByRole('checkbox', { name: /leg 2/i })).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: /leg 2/i }) as HTMLInputElement).checked).toBe(false);
    // Analyzing saves the edits and clears the draft, so this file stays clean.
    const again = userEvent.setup();
    await again.click(screen.getByRole('button', { name: 'Analyze parlay' }));
    expect(await screen.findByText(/Good pick —/)).toBeTruthy();
  });

  it('shows an explicit not-found error for a bad slip id', async () => {
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    renderPage('/parlay-intelligence/nonexistent-slip-id');
    expect(await screen.findByText(/That slip was not found/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Parlay intelligence' }).getAttribute('href')).toBe(
      '/parlay-intelligence',
    );
    expect(api.getParlaySlip).not.toHaveBeenCalled();
  });

  it('keeps a typed paste draft across leaving and returning', async () => {
    const user = userEvent.setup();
    api.bootstrap.mockResolvedValue(caps);
    api.listParlaySlips.mockResolvedValue({ slips: [] });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Parlay intelligence' })).toBeTruthy();
    await user.type(screen.getByLabelText('Share link'), 'https://share.hardrock.bet/Pt0T/bet');
    cleanup();
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Parlay intelligence' })).toBeTruthy();
    expect((screen.getByLabelText('Share link') as HTMLTextAreaElement).value).toBe(
      'https://share.hardrock.bet/Pt0T/bet',
    );
  });
});
