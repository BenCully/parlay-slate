import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../app/api';
import { MotionProvider } from '../../motion/preferences';
import { RunReviewPage } from './RunReviewPage';

const reviewRun = vi.hoisted(() => vi.fn());
const saveRunNotes = vi.hoisted(() => vi.fn(async () => ({ notes: '', updatedAt: '2026-12-13T00:00:00Z' })));
const generateCritique = vi.hoisted(() => vi.fn());
const patchPostmortem = vi.hoisted(() => vi.fn());
const matchCandidates = vi.hoisted(() => vi.fn());
const matchLeg = vi.hoisted(() => vi.fn());
const saveLegOutcome = vi.hoisted(() => vi.fn());
const resetLegOutcome = vi.hoisted(() => vi.fn());
const fetchReviewOutcomes = vi.hoisted(() => vi.fn());

vi.mock('../../app/api', async () => {
  const actual = await vi.importActual<typeof import('../../app/api')>('../../app/api');
  return {
    ...actual,
    reviewRun,
    saveRunNotes,
    generateCritique,
    patchPostmortem,
    matchCandidates,
    matchLeg,
    saveLegOutcome,
    resetLegOutcome,
    fetchReviewOutcomes,
  };
});

function run(id: string, notes: string) {
  return {
    run: {
      runId: id,
      savedAt: '2026-12-01T00:00:00Z',
      slateDay: '2026-12-01',
      oddsDay: null,
      model: 'jev',
      oddsSource: 'books',
      gradeState: 'graded',
      promptVersions: null,
      wins: 0,
      losses: 5,
      pushes: 0,
      voids: 0,
      pending: 0,
      shadowWins: 0,
      shadowLosses: 1,
      netUnits: -5,
      parlayWins: 0,
      parlayLosses: 0,
      gates: { favoriteMin: 0.6, rerankMin: 0.6, topK: 8, verifyMin: 0.8 },
    },
    legs: [],
    parlays: [],
    layerA: null,
    critiques: [],
    notes,
    notesUpdatedAt: null,
  };
}

function leg(overrides: Record<string, unknown> = {}) {
  return {
    legId: 'leg_aaaaaaaaaaaaaaaaaaaaaaaa',
    decisionId: 'd1',
    sport: 'Football',
    league: 'NFL',
    market: 'moneyline',
    marketKey: null,
    selection: 'Coastal Ravens',
    team: 'Coastal Ravens',
    opponent: 'Harbor Kings',
    player: null,
    line: null,
    book: 'FanDuel',
    americanPrice: -150,
    impliedProb: 0.52,
    fairProb: 0.54,
    verdict: 'supported',
    confidence: 0.9,
    action: 'take',
    slip: 'Take Coastal Ravens',
    comment: '',
    eligibility: '',
    warning: null,
    relevance: 0.9,
    kickoff: '2026-12-01T18:00:00Z',
    gradeable: true,
    result: 'loss',
    actualValue: 12,
    actualText: null,
    source: 'auto_api',
    autoResult: 'loss',
    overrideNote: null,
    tags: ['high_vig_market'],
    espnEventId: '401000001',
    ...overrides,
  };
}

function richRun(id: string, notes: string) {
  const base = run(id, notes);
  return {
    ...base,
    run: {
      ...base.run,
      wins: 1,
      losses: 1,
      pending: 1,
      gates: { favoriteMin: 0.65, rerankMin: 0.65, topK: 6, verifyMin: 0.85 },
    },
    legs: [
      leg({
        player: 'Jayden Star',
        line: 10.5,
        result: 'win',
        tags: ['high_vig_market', 'stale_price'],
      }),
      leg({
        legId: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
        team: 'Harbor Kings',
        selection: 'Harbor Kings',
        market: 'spread',
        americanPrice: 110,
        line: null,
        fairProb: null,
        impliedProb: 0.61,
        tags: [],
        result: 'pending',
        actualValue: null,
        actualText: 'Final score 12-3',
        espnEventId: null,
      }),
    ],
    parlays: [
      {
        parlayId: 'par_aaaaaaaaaaaaaaaaaaaaaaaa',
        sport: 'Football',
        league: 'NFL',
        legCount: 2,
        result: 'loss',
        legsWon: 1,
        legsLost: 1,
        legsPushed: 0,
        legsVoid: 0,
        legsPending: 0,
        effectiveLegCount: 2,
        netUnits: -1,
        nearMiss: true,
        settledAmerican: null,
        combinedAmerican: 250,
        settledDecimal: null,
        bustingLegId: 'leg_aaaaaaaaaaaaaaaaaaaaaaaa',
        comment: '',
        legs: [
          {
            legId: 'leg_aaaaaaaaaaaaaaaaaaaaaaaa',
            team: 'Coastal Ravens',
            americanPrice: -150,
            result: 'win',
          },
          {
            legId: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
            team: 'Harbor Kings',
            americanPrice: 110,
            result: 'loss',
          },
        ],
      },
    ],
    critiques: [
      {
        postmortemId: 'pm_aaaaaaaaaaaaaaaa',
        runId: id,
        version: 1,
        provider: 'template',
        promptVersion: '1',
        invalid: false,
        humanNotes: null,
        humanRating: null,
        inputTokens: null,
        outputTokens: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        critique: null,
      },
    ],
  };
}

function Jump({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(to)}>
      Open next run
    </button>
  );
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MotionProvider>
        <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
      </MotionProvider>
    </QueryClientProvider>
  );
  return render(
    <Routes>
      <Route
        path="/review/runs/:runId"
        element={
          <>
            <RunReviewPage />
            <Jump to="/review/runs/run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" />
          </>
        }
      />
    </Routes>,
    { wrapper },
  );
}

afterEach(() => {
  cleanup();
  reviewRun.mockReset();
  saveRunNotes.mockClear();
  generateCritique.mockReset();
  patchPostmortem.mockReset();
  matchCandidates.mockReset();
  matchLeg.mockReset();
  saveLegOutcome.mockReset();
  resetLegOutcome.mockReset();
  fetchReviewOutcomes.mockReset();
});

function mockDialog() {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
}

describe('Run notes', () => {
  it('clears a note, reports Saved, and does not keep it on the next run', async () => {
    const user = userEvent.setup();
    reviewRun.mockImplementation(async (id: string) => run(id, id.endsWith('a') ? 'Keep this' : 'Second note'));
    const first = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    renderAt(`/review/runs/${first}`);
    const box = await screen.findByDisplayValue('Keep this');
    await user.clear(box);
    expect((box as HTMLTextAreaElement).value).toBe('');
    await user.tab();
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(saveRunNotes).toHaveBeenCalledWith(first, '');
    await user.click(screen.getByRole('button', { name: 'Open next run' }));
    expect(await screen.findByDisplayValue('Second note')).toBeTruthy();
    expect(screen.queryByDisplayValue('Keep this')).toBeNull();
  });

  it('shows Not saved when the note write fails', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(run(id, 'Keep this'));
    saveRunNotes.mockRejectedValueOnce(new Error('nope'));
    renderAt(`/review/runs/${id}`);
    const box = await screen.findByDisplayValue('Keep this');
    await user.clear(box);
    box.blur();
    expect(await screen.findByText('Not saved')).toBeTruthy();
  });

  it('shows the not-recorded risk line for a slate with no risk block and Risk for a numbered run', async () => {
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(run(id, ''));
    renderAt(`/review/runs/${id}`);
    expect(await screen.findByText(/Risk level not recorded/)).toBeTruthy();
    reviewRun.mockResolvedValue({
      ...run(id, ''),
      run: {
        ...run(id, '').run,
        gates: {
          risk: 25,
          policyVersion: '1',
          favoriteMin: 0.65,
          rerankMin: 0.65,
          topK: 7,
          verifyMin: 0.85,
        },
      },
    });
    cleanup();
    renderAt(`/review/runs/${id}`);
    expect(await screen.findByText(/Risk 25/)).toBeTruthy();
  });

  it('saves from the Save note button once, and blur after save does not save again', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(run(id, 'Keep this'));
    renderAt(`/review/runs/${id}`);
    const box = await screen.findByDisplayValue('Keep this');
    const saveButton = screen.getByRole('button', { name: 'Save note' });
    expect((saveButton as HTMLButtonElement).disabled).toBe(true);
    await user.clear(box);
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);
    await user.click(saveButton);
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(saveRunNotes).toHaveBeenCalledTimes(1);
    expect(saveRunNotes).toHaveBeenCalledWith(id, '');
    box.focus();
    box.blur();
    expect(saveRunNotes).toHaveBeenCalledTimes(1);
  });
});

describe('Leg and parlay detail', () => {
  it('renders leg columns, gates from the run, the shadow gloss, busting highlight, and the parlay story', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, 'Keep this'));
    renderAt(`/review/runs/${id}`);
    expect(
      await screen.findByText(
        'Recorded gates: Favorite ≥ 65% · Rerank ≥ 65% (top 6) · Verify ≥ 85% · Risk level not recorded — older run, old defaults apply',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Shadow: leans, passes and dropped legs, graded as if bet — kept separate from taken bets.'),
    ).toBeTruthy();
    expect(screen.getByText('Grade state')).toBeTruthy();
    expect(screen.getByText('Graded')).toBeTruthy();
    expect(screen.getByText('Taken')).toBeTruthy();
    expect(screen.getByText('1W–1L')).toBeTruthy();
    expect(screen.getByText('1 need a match')).toBeTruthy();
    expect(screen.getByText('Jayden Star')).toBeTruthy();
    expect(screen.getByText('Coastal Ravens')).toBeTruthy();
    expect(screen.getByText('10.5')).toBeTruthy();
    expect(screen.getByText('Fair 54% · Implied 52%')).toBeTruthy();
    expect(screen.getByText('Implied 61%')).toBeTruthy();
    expect(screen.getByText('Actual 12 vs 10.5')).toBeTruthy();
    expect(screen.getByText('Final score 12-3')).toBeTruthy();
    expect(screen.getByText('High vig')).toBeTruthy();
    expect(screen.getByText('Stale price')).toBeTruthy();
    expect(screen.getByText('Busting leg')).toBeTruthy();
    const row = screen.getByText('Jayden Star').closest('tr');
    expect(row?.className).toContain('busting');
    expect(row?.textContent).toContain('Take');
    expect(screen.getAllByRole('button', { name: 'Match to ESPN event' })).toHaveLength(1);
    await user.click(screen.getByRole('tab', { name: 'Parlays' }));
    expect(screen.getByText('2-leg parlay · Football · NFL')).toBeTruthy();
    expect(screen.getByText(/\+250/)).toBeTruthy();
    expect(screen.getByText(/Near miss/)).toBeTruthy();
    expect(screen.getByText('Legs: 1 won · 1 lost · 0 pushed · 0 void')).toBeTruthy();
    expect(screen.getByText('Busting leg: Coastal Ravens')).toBeTruthy();
  });
});

describe('Derived spread flips', () => {
  it('shows derived flips separately from taken bets and marks the leg', async () => {
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const base = richRun(id, '');
    const data = {
      ...base,
      run: {
        ...base.run,
        wins: 0,
        losses: 0,
        netUnits: 0,
        flipWins: 1,
        flipLosses: 0,
        flipPending: 0,
        flipNetUnits: 0.909,
      },
      legs: [
        leg({
          legId: 'leg_dddddddddddddddddddddddddd',
          team: 'FlipAway',
          selection: 'FlipAway +6.5',
          market: 'spread',
          line: 6.5,
          result: 'win',
          autoResult: 'win',
          derivedFrom: 'spread-flip',
          espnEventId: '401000009',
        }),
      ],
      parlays: [],
    };
    reviewRun.mockResolvedValue(data);
    renderAt(`/review/runs/${id}`);
    expect(await screen.findByText('Flip (derived)')).toBeTruthy();
    expect(screen.getByText('1W–0L')).toBeTruthy();
    expect(screen.getByText(/\+0\.9 units/)).toBeTruthy();
    expect(screen.getByText('Derived flip')).toBeTruthy();
  });
});

describe('Pending and outcome fetching', () => {
  it('counts only taken pending legs as needing a match, not shadow pending', async () => {
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const data = richRun(id, '');
    data.legs.push(
      leg({
        legId: 'leg_cccccccccccccccccccccccc',
        team: 'Shadow FC',
        selection: 'Shadow FC',
        action: 'lean',
        result: 'pending',
        autoResult: null,
        actualValue: null,
        espnEventId: null,
        tags: [],
      }),
    );
    reviewRun.mockResolvedValue(data);
    renderAt(`/review/runs/${id}`);
    expect(await screen.findByText('1 need a match')).toBeTruthy();
    expect(screen.queryByText('2 need a match')).toBeNull();
    const pendingLabel = screen.getByText('Pending', { selector: '[class*="kpiLabel"]' });
    expect(pendingLabel.nextElementSibling?.textContent).toBe('1');
  });

  it('surfaces a 429 fetch error in an alert and clears the stale success status', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, ''));
    fetchReviewOutcomes.mockResolvedValueOnce({
      checked: 2,
      settled: 1,
      stillPending: 1,
      unmatched: 0,
      errors: [],
    });
    renderAt(`/review/runs/${id}`);
    const fetchButton = await screen.findByRole('button', { name: 'Fetch outcomes' });
    await user.click(fetchButton);
    expect(await screen.findByText(/Settled 1 legs/)).toBeTruthy();
    fetchReviewOutcomes.mockRejectedValueOnce(
      new ApiError(429, 'RATE_LIMITED', 'Wait a minute before fetching this run again.', null),
    );
    await waitFor(() => expect((fetchButton as HTMLButtonElement).disabled).toBe(false));
    await user.click(fetchButton);
    expect((await screen.findByRole('alert')).textContent).toBe('Wait a minute before fetching this run again.');
    expect(screen.queryByText(/Settled 1 legs/)).toBeNull();
  });
});

describe('Match to ESPN event and outcome dialog', () => {
  it('shows an inline no-candidates message and does not open the result dialog', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, ''));
    matchCandidates.mockResolvedValue({ events: [] });
    renderAt(`/review/runs/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Match to ESPN event' }));
    expect(
      await screen.findByText(
        'No cached ESPN event matches this leg yet — fetch outcomes first, or set the result manually.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Set result for/)).toBeNull();
  });

  it('anchors the ESPN picker to the leg row and saves the match without opening the dialog', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, ''));
    matchCandidates.mockResolvedValue({
      events: [{ espnEventId: '401000002', label: 'Harbor Kings at Coastal Ravens' }],
    });
    matchLeg.mockResolvedValue({});
    renderAt(`/review/runs/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Match to ESPN event' }));
    const select = await screen.findByLabelText('ESPN event');
    expect(screen.queryByRole('dialog')).toBeNull();
    // Anchored under the Harbor Kings leg row itself, not just anywhere the
    // event label (which also says Harbor Kings) happens to render.
    const pickerRow = select.closest('tr');
    expect(pickerRow?.previousElementSibling?.textContent).toContain('Harbor Kings');
    expect(pickerRow?.previousElementSibling?.textContent).not.toContain('Jayden Star');
    await user.selectOptions(select, '401000002');
    await user.click(screen.getByRole('button', { name: 'Save match' }));
    expect(await screen.findByText('Matched to the ESPN event.')).toBeTruthy();
    expect(matchLeg).toHaveBeenCalledWith('leg_bbbbbbbbbbbbbbbbbbbbbbbb', '401000002');
  });

  it('shows the action badge in the pick cell, including passes and dropped legs when shown', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const data = richRun(id, '');
    data.legs = data.legs.map((item, index) => ({ ...item, action: index === 0 ? 'lean' : 'dropped' }));
    reviewRun.mockResolvedValue(data);
    renderAt(`/review/runs/${id}`);
    const row = (await screen.findByText('Jayden Star')).closest('tr');
    expect(row?.textContent).toContain('Lean');
    expect(screen.queryByText('Dropped')).toBeNull();
    await user.click(screen.getByRole('checkbox'));
    expect(await screen.findByText('Dropped')).toBeTruthy();
  });

  it('ignores a slower earlier match request so candidates cannot cross legs', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const data = {
      ...richRun(id, ''),
      parlays: [],
      legs: [
        leg({
          legId: 'leg_aaaaaaaaaaaaaaaaaaaaaaaa',
          player: 'Alpha Star',
          team: 'Alpha FC',
          opponent: 'Beta FC',
          result: 'pending',
          autoResult: null,
          actualValue: null,
          espnEventId: null,
        }),
        leg({
          legId: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
          player: 'Beta Star',
          team: 'Beta FC',
          opponent: 'Alpha FC',
          result: 'pending',
          autoResult: null,
          actualValue: null,
          espnEventId: null,
        }),
      ],
    };
    reviewRun.mockResolvedValue(data);
    type Candidates = { events: { espnEventId: string; label: string }[] };
    let resolveAlpha: (value: Candidates) => void = () => undefined;
    let resolveBeta: (value: Candidates) => void = () => undefined;
    matchCandidates.mockImplementation(
      (legId: string) =>
        new Promise<Candidates>((resolve) => {
          if (legId === 'leg_aaaaaaaaaaaaaaaaaaaaaaaa') resolveAlpha = resolve;
          else resolveBeta = resolve;
        }),
    );
    matchLeg.mockResolvedValue({});
    renderAt(`/review/runs/${id}`);
    const buttons = await screen.findAllByRole('button', { name: 'Match to ESPN event' });
    await user.click(buttons[0]!);
    await user.click(buttons[1]!);
    resolveBeta({ events: [{ espnEventId: 'ev-beta', label: 'Beta Event' }] });
    const select = await screen.findByLabelText('ESPN event');
    expect(select.textContent).toContain('Beta Event');
    // Alpha's slower response lands last and must be ignored, not shown under Beta.
    resolveAlpha({ events: [{ espnEventId: 'ev-alpha', label: 'Alpha Event' }] });
    await waitFor(() => expect(select.textContent).toContain('Beta Event'));
    expect(screen.queryByText(/Alpha Event/)).toBeNull();
    await user.selectOptions(select, 'ev-beta');
    await user.click(screen.getByRole('button', { name: 'Save match' }));
    expect(await screen.findByText('Matched to the ESPN event.')).toBeTruthy();
    expect(matchLeg).toHaveBeenCalledWith('leg_bbbbbbbbbbbbbbbbbbbbbbbb', 'ev-beta');
  });

  it('prints legacy and no-call action words as badges', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const data = richRun(id, '');
    data.legs = data.legs.map((item, index) => ({ ...item, action: index === 0 ? 'Ready' : 'no-call' }));
    reviewRun.mockResolvedValue(data);
    renderAt(`/review/runs/${id}`);
    // Legacy actions sit behind the shadow toggle until it is opened.
    await user.click(await screen.findByRole('checkbox'));
    const row = (await screen.findByText('Jayden Star')).closest('tr');
    expect(row?.textContent).toContain('Take');
    expect(await screen.findByText('No call')).toBeTruthy();
  });

  it('names the leg in the dialog, preselects nothing for a pending leg, and closes on a successful save', async () => {
    const user = userEvent.setup();
    mockDialog();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const data = {
      ...richRun(id, ''),
      parlays: [],
      legs: [
        leg({
          legId: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
          player: 'Jayden Star',
          line: 10.5,
          market: 'prop',
          team: 'Coastal Ravens',
          opponent: 'Harbor Kings',
          americanPrice: -115,
          action: 'lean',
          result: 'pending',
          autoResult: null,
          espnEventId: null,
        }),
      ],
    };
    reviewRun.mockResolvedValue(data);
    saveLegOutcome.mockResolvedValue({});
    renderAt(`/review/runs/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Set result' }));
    expect(await screen.findByText('Jayden Star — 10.5 · prop · Coastal Ravens vs Harbor Kings · -115')).toBeTruthy();
    expect(screen.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    expect((screen.getByRole('button', { name: 'Save result' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Reset to automatic' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Win' }));
    await user.type(screen.getByLabelText(/Note, required/), 'Checked the score.');
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saveLegOutcome).toHaveBeenCalledWith('leg_bbbbbbbbbbbbbbbbbbbbbbbb', {
      result: 'win',
      note: 'Checked the score.',
    });
  });

  it('keeps the dialog open with an alert and a page status when the save fails', async () => {
    const user = userEvent.setup();
    mockDialog();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, ''));
    saveLegOutcome.mockRejectedValue(new ApiError(500, 'BOOM', 'Boom.', null));
    renderAt(`/review/runs/${id}`);
    const setResultButtons = await screen.findAllByRole('button', { name: 'Set result' });
    await user.click(setResultButtons[0]!);
    await user.type(await screen.findByLabelText(/Note, required/), 'Checked the score.');
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Result not saved — Boom. Try again.');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Result not saved.')).toBeTruthy();
  });

  it('clears the match picker when a result is saved for the leg', async () => {
    const user = userEvent.setup();
    mockDialog();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const data = {
      ...richRun(id, ''),
      parlays: [],
      legs: [
        leg({
          legId: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
          player: 'Jayden Star',
          team: 'Coastal Ravens',
          opponent: 'Harbor Kings',
          result: 'pending',
          autoResult: null,
          actualValue: null,
          espnEventId: null,
        }),
      ],
    };
    reviewRun.mockResolvedValue(data);
    matchCandidates.mockResolvedValue({ events: [] });
    saveLegOutcome.mockResolvedValue({});
    renderAt(`/review/runs/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Match to ESPN event' }));
    expect(await screen.findByText(/No cached ESPN event matches this leg yet/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Set result' }));
    await user.click(screen.getByRole('radio', { name: 'Win' }));
    await user.type(screen.getByLabelText(/Note, required/), 'Checked the score.');
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/No cached ESPN event matches this leg yet/)).toBeNull();
  });

  it('keeps the dialog open with an alert when resetting to automatic fails', async () => {
    const user = userEvent.setup();
    mockDialog();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const data = {
      ...richRun(id, ''),
      parlays: [],
      legs: [leg({ legId: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb', result: 'loss', autoResult: 'loss' })],
    };
    reviewRun.mockResolvedValue(data);
    resetLegOutcome.mockRejectedValue(new ApiError(500, 'BOOM', 'Reset boom.', null));
    renderAt(`/review/runs/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Set result' }));
    await user.click(await screen.findByRole('button', { name: 'Reset to automatic' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Automatic result not restored — Reset boom. Try again.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('Closing line value', () => {
  it('prints a beat, a miss, and a missing close', async () => {
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue({
      ...richRun(id, ''),
      parlays: [],
      legs: [
        leg({ clvPct: 3.2, beatClose: true, team: 'Beat FC', selection: 'Beat FC' }),
        leg({
          legId: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
          clvPct: -1.1,
          beatClose: false,
          team: 'Miss FC',
          selection: 'Miss FC',
          espnEventId: '401000002',
        }),
        leg({
          legId: 'leg_cccccccccccccccccccccccc',
          clvPct: null,
          beatClose: null,
          team: 'Open FC',
          selection: 'Open FC',
          espnEventId: '401000003',
        }),
      ],
    });
    renderAt(`/review/runs/${id}`);
    expect(await screen.findByText('CLV +3.2% (beat the close)')).toBeTruthy();
    expect(screen.getByText('CLV \u22121.1%')).toBeTruthy();
    expect(screen.getByText('CLV not available')).toBeTruthy();
  });
});

describe('Postmortem actions', () => {
  it('shows Jev and Tail-Jev as not configured and never calls them', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, ''));
    renderAt(`/review/runs/${id}`);
    const jev = await screen.findByRole('button', { name: 'Jev · Not configured' });
    const tail = screen.getByRole('button', { name: 'Tail-Jev · Not configured' });
    expect((jev as HTMLButtonElement).disabled).toBe(true);
    expect((tail as HTMLButtonElement).disabled).toBe(true);
    await user.click(jev);
    await user.click(tail);
    expect(generateCritique).not.toHaveBeenCalled();
  });

  it('reports the template critique inside the panel', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, ''));
    generateCritique.mockResolvedValue({});
    renderAt(`/review/runs/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Generate critique' }));
    expect(await screen.findByText('Template critique is ready.')).toBeTruthy();
    expect(generateCritique).toHaveBeenCalledWith(id, 'template');
  });

  it('patches the postmortem rating and notes', async () => {
    const user = userEvent.setup();
    const id = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    reviewRun.mockResolvedValue(richRun(id, ''));
    patchPostmortem.mockResolvedValue({});
    renderAt(`/review/runs/${id}`);
    await user.selectOptions(await screen.findByLabelText('Rating'), '4');
    await user.type(screen.getByLabelText('Review notes'), 'Checked the numbers.');
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Review saved.')).toBeTruthy();
    expect(patchPostmortem).toHaveBeenCalledWith('pm_aaaaaaaaaaaaaaaa', {
      humanNotes: 'Checked the numbers.',
      humanRating: 4,
    });
  });
});
