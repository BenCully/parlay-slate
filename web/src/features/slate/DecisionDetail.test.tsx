import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LegacyRowDto, RowDto, TicketDto } from '../../../../shared/contracts.js';
import { MotionProvider } from '../../motion/preferences';
import { displayTimeZone, savedClock } from '../format';
import { DecisionDetail, DecisionHeadMeta } from './DecisionDetail';
import styles from './slate.module.css';
import { TicketPanel } from './TicketPanel';

type StructuredFixture = Extract<RowDto, { legacy: false }>;

const EVIDENCE_HASH = 'abcdef0123456789abcdef0123456789';

function structured(over: Partial<StructuredFixture> = {}): StructuredFixture {
  return {
    legacy: false as const,
    id: 'r1',
    eventId: 'e1',
    market: 'moneyline' as const,
    matchup: 'Arsenal @ Chelsea',
    team: 'Arsenal',
    opponent: 'Chelsea',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-01T17:30:00Z',
    kickoffLabel: 'Mon Dec 1, 12:30 PM ET',
    book: 'FanDuel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'take' as const,
    actionLabel: 'Ready 0.91',
    slip: 'Take Arsenal -150',
    comment: 'Sound at the price.',
    relevance: 0.72,
    verdict: 'supported' as const,
    confidence: 0.91,
    confidenceMeaning: 'verification-confidence' as const,
    eligibility: 'Verify supports the win at 0.91, which clears 0.80.',
    evidenceHash: EVIDENCE_HASH,
    warning: null,
    gates: { favoriteMin: 0.6, rerankMin: 0.6, topK: 8, verifyMin: 0.8 },
    probabilities: { supported: 0.72, contradicted: 0.18, unsupported: 0.1 },
    chosenProbability: 0.91,
    provider: 'typesafe',
    providerModel: 'jev-x',
    promptVersion: 'v3',
    evidenceObservedAt: '2026-12-01T16:00:00Z',
    evidenceCutoff: '2026-12-01T16:30:00Z',
    quoteAt: '2026-12-01T16:45:00Z',
    quoteState: 'cached' as const,
    quotedAlternatives: [
      {
        market: 'moneyline' as const,
        side: 'Arsenal',
        book: 'BetMGM',
        americanPrice: -160,
        point: null,
      },
      {
        market: 'moneyline' as const,
        side: 'Arsenal',
        book: 'FanDuel',
        americanPrice: -150,
        point: null,
      },
      {
        market: 'moneyline' as const,
        side: 'Arsenal',
        book: 'DraftKings',
        americanPrice: 120,
        point: null,
      },
    ],
    ...over,
  };
}

function withProviderConfidence(row: StructuredFixture, value: number | null): StructuredFixture {
  return { ...row, providerConfidence: value } as StructuredFixture;
}

function renderStructured(row: StructuredFixture) {
  return render(
    <MotionProvider>
      <DecisionHeadMeta row={row} />
      <DecisionDetail row={row} league="Premier League" sport="Soccer" />
    </MotionProvider>,
  );
}

afterEach(() => cleanup());

describe('DecisionDetail weather', () => {
  it('says weather was off, unavailable, or indoor, and shows the forecast tiles', () => {
    const row = structured();
    const { rerender } = render(
      <MotionProvider>
        <DecisionDetail row={row} league="NFL" sport="Football" />
      </MotionProvider>,
    );
    expect(screen.getByText('Weather off')).toBeTruthy();
    rerender(
      <MotionProvider>
        <DecisionDetail row={row} league="NFL" sport="Football" weatherOff={false} />
      </MotionProvider>,
    );
    expect(screen.getByText('Weather unavailable')).toBeTruthy();
    rerender(
      <MotionProvider>
        <DecisionDetail
          row={row}
          league="NFL"
          sport="Football"
          weatherOff={false}
          weatherGame={{
            eventId: 'e1',
            league: 'NFL',
            venueId: '3812',
            venueName: 'Lucas Oil Stadium',
            coordsSource: 'table',
            status: 'not-applicable',
            reason: 'indoor',
            sentence: null,
          }}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('Indoor')).toBeTruthy();
    rerender(
      <MotionProvider>
        <DecisionDetail
          row={row}
          league="NFL"
          sport="Football"
          weatherOff={false}
          weatherGame={{
            eventId: 'e1',
            league: 'NFL',
            venueId: '3933',
            venueName: 'Soldier Field',
            coordsSource: 'table',
            status: 'used',
            kind: 'forecast',
            provider: 'open-meteo',
            sentence: 'Weather forecast for kickoff at Soldier Field: 31°F.',
            values: {
              tempF: 31,
              tempFMin: 31,
              tempFMax: 31,
              windMphMax: 18,
              gustMphMax: 29,
              windDirDeg: 225,
              precipInTotal: 0,
              precipProbMax: 10,
              snowInTotal: 0,
              humidityPct: 60,
              feelsLikeFMin: 22,
              feelsLikeFMax: 22,
              cloudCoverPct: 80,
              conditions: 'Cloudy',
              sunset: '4:23 PM',
              sunsetDuringGame: true,
            },
          }}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('31°F')).toBeTruthy();
    expect(screen.getByText('18 mph SW')).toBeTruthy();
    expect(screen.getByText('10%')).toBeTruthy();
    expect(screen.getByText('4:23 PM · during the game')).toBeTruthy();
    expect(screen.getByText('Cloudy')).toBeTruthy();
    const credit = screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' });
    expect(credit.getAttribute('href')).toBe('https://open-meteo.com/');
    expect(screen.getByRole('link', { name: 'CC BY 4.0' }).getAttribute('href')).toBe(
      'https://creativecommons.org/licenses/by/4.0/',
    );
  });
});

describe('DecisionDetail head and facts', () => {
  it('shows the badge and the copy action once, in the head, and keeps the slip as plain body text', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const row = structured();
    const view = renderStructured(row);

    expect(screen.getAllByText('Take')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Copy slip' })).toHaveLength(1);
    expect(screen.getByText('Take Arsenal -150')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy slip' }));
    expect(writeText).toHaveBeenCalledWith('Take Arsenal -150');

    const text = view.container.textContent ?? '';
    expect(text).toContain(
      `check score ${row.chosenProbability?.toFixed(2)} of ${row.gates?.verifyMin.toFixed(2)} needed`,
    );
    expect(text).toContain("This scores the model's verdict, not the chance of winning.");
    expect(text).toContain('Verify supports the win at 0.91, which clears 0.80.');
    expect(text).toContain("from the posted price, including the book's margin.");
    expect(screen.queryByText('Fair chance')).toBeNull();
    expect(text).not.toContain('no-vig');
    expect(text).not.toContain('gate uses the posted price');
    expect(text).not.toContain('Rerank relevance');
    expect(Array.from(view.container.querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual([
      'Slip',
      'Comment',
      'Why',
      "Model's check",
      'Check score',
      'Price chance',
      'Opponent',
      'Kickoff',
      'Market',
    ]);
  });

  it('reads the gate bars from the row gates, moneyline favorite tick included', () => {
    renderStructured(structured());
    const gates = screen.getByRole('region', { name: 'Gates' });
    expect(within(gates).getByText('Price chance')).toBeTruthy();
    expect(within(gates).getByText('Rank score')).toBeTruthy();
    expect(within(gates).getByText('Check')).toBeTruthy();
    expect(gates.textContent).toContain('60% bar 60%');
    expect(gates.textContent).toContain('0.72 bar 0.60');
    expect(gates.textContent).toContain('0.91 bar 0.80');
    expect(within(gates).queryByText('Fair chance')).toBeNull();
  });

  it('shows no-vig fair chance and hold when both sides were priced, and nothing on an older save', () => {
    const view = renderStructured(
      structured({
        fairProb: 0.572,
        holdPct: 0.043,
        fairMethod: 'devig-2way',
        chosenProbability: 0.82,
      }),
    );
    expect(view.container.textContent).not.toContain('vs fair');
    const fact = screen.getByText(/\(no-vig\)/);
    expect(fact.textContent).toBe('57.2% (no-vig), book hold 4.3%.');
    const gates = screen.getByRole('region', { name: 'Gates' });
    const fairMeter = within(gates).getByText('Fair chance').parentElement;
    const factPercent = fact.textContent?.match(/[\d.]+%/)?.[0];
    const meterPercent = fairMeter?.textContent?.match(/[\d.]+%/)?.[0];
    expect(factPercent).toBe('57.2%');
    expect(meterPercent).toBe(factPercent);
    expect(gates.textContent).not.toContain('57.2% bar');
    cleanup();
    renderStructured(structured({ fairProb: null, holdPct: null, fairMethod: 'raw-onesided' }));
    expect(screen.getByText('Fair chance unavailable.')).toBeTruthy();
    expect(screen.queryByText(/book hold/)).toBeNull();
    expect(screen.queryByText(/Model check vs fair/)).toBeNull();
  });

  it('keeps the dropped and at-cap suffixes from the row drop reason', () => {
    renderStructured(structured({ dropReason: 'gate' }));
    expect(screen.getByRole('region', { name: 'Gates' }).textContent).toContain('0.72 bar 0.60 dropped');
    cleanup();
    renderStructured(structured({ dropReason: 'cap' }));
    expect(screen.getByRole('region', { name: 'Gates' }).textContent).toContain('0.72 bar 0.60 at cap');
  });

  it('gives a spread row no favorite tick', () => {
    renderStructured(structured({ market: 'spread' as const, side: 'favorite', point: -3.5, implied: 0.66 }));
    const gates = screen.getByRole('region', { name: 'Gates' });
    expect(gates.textContent).toContain('66%');
    expect(gates.textContent).not.toContain('bar 60%');
  });

  it('omits the relevance bar when relevance is null and drops gate text when gates are missing', () => {
    renderStructured(
      structured({
        market: 'prop' as const,
        player: 'Saka',
        side: 'Over',
        point: 1.5,
        relevance: null,
        gates: undefined,
        probabilities: undefined,
      }),
    );
    const gates = screen.getByRole('region', { name: 'Gates' });
    expect(within(gates).queryByText('Rank score')).toBeNull();
    expect(gates.textContent).not.toContain('/');
    expect(gates.textContent).toContain('60%');
    expect(gates.textContent).toContain('0.91');
  });
});

describe('DecisionDetail provenance', () => {
  it('shows the probability labels, provider line, evidence lines, quote, and hash copy', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const row = withProviderConfidence(structured(), 0.66);
    const view = renderStructured(row);
    const zone = displayTimeZone();

    expect(screen.getByText('Supported 72%')).toBeTruthy();
    expect(screen.getByText('Contradicted 18%')).toBeTruthy();
    expect(screen.getByText('Unsupported 10%')).toBeTruthy();
    expect(view.container.textContent).toContain('Provider typesafe · jev-x · v3');
    expect(screen.getByText('Provider confidence 0.66 — not the verify gate')).toBeTruthy();
    expect(view.container.textContent).toContain(`Brief as of ${savedClock(row.evidenceObservedAt!, zone)}`);
    expect(view.container.textContent).toContain(`Evidence cutoff ${savedClock(row.evidenceCutoff!, zone)}`);
    expect(view.container.textContent).toContain(`Quote cached · ${savedClock(row.quoteAt!, zone)}`);
    expect(screen.getByText('Technical details')).toBeTruthy();
    expect(screen.getByText(EVIDENCE_HASH.slice(0, 12))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy evidence hash' }));
    expect(writeText).toHaveBeenCalledWith(EVIDENCE_HASH);
  });

  it('omits the provider confidence line when the save has no providerConfidence', () => {
    renderStructured(structured());
    expect(screen.queryByText(/Provider confidence/)).toBeNull();
  });

  it('highlights the best quoted alternative per side in DTO order', () => {
    renderStructured(
      structured({
        quotedAlternatives: [
          {
            market: 'moneyline' as const,
            side: 'Arsenal',
            book: 'BetMGM',
            americanPrice: -160,
            point: null,
          },
          {
            market: 'moneyline' as const,
            side: 'Arsenal',
            book: 'FanDuel',
            americanPrice: -150,
            point: null,
          },
          {
            market: 'moneyline' as const,
            side: 'Arsenal',
            book: 'DraftKings',
            americanPrice: 120,
            point: null,
          },
          {
            market: 'moneyline' as const,
            side: 'Chelsea',
            book: 'BetMGM',
            americanPrice: 130,
            point: null,
          },
          {
            market: 'moneyline' as const,
            side: 'Chelsea',
            book: 'Caesars',
            americanPrice: 140,
            point: null,
          },
        ],
      }),
    );
    const table = screen.getByRole('table');
    expect(within(table).getByText('Other books quoting this pick')).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Side' })).toBeTruthy();
    const rows = within(table).getAllByRole('row');
    // Header plus five alternatives, in the order the save recorded them.
    expect(rows).toHaveLength(6);
    expect(rows[1]!.textContent).toContain('BetMGM');
    expect(rows[2]!.textContent).toContain('FanDuel');
    expect(rows[3]!.textContent).toContain('DraftKings');
    expect(within(rows[3]!).getByText('best')).toBeTruthy();
    expect(rows[3]!.textContent).toContain('+120');
    expect(rows[3]!.className).toContain(styles.altBest);
    expect(rows[4]!.textContent).not.toContain('best');
    expect(within(rows[5]!).getByText('best')).toBeTruthy();
    expect(rows[5]!.textContent).toContain('+140');
    expect(rows[1]!.textContent).toContain('—');
    expect(rows[1]!.textContent).toContain('Arsenal');
    expect(rows[5]!.textContent).toContain('Chelsea');
  });

  it('skips the provenance section when the row carries none of it', () => {
    renderStructured(
      structured({
        probabilities: undefined,
        provider: undefined,
        providerModel: undefined,
        promptVersion: undefined,
        evidenceObservedAt: undefined,
        evidenceCutoff: undefined,
        evidenceHash: null,
        quoteAt: undefined,
        quoteState: undefined,
        quotedAlternatives: undefined,
      }),
    );
    expect(screen.queryByRole('region', { name: 'Provenance' })).toBeNull();
  });
});

describe('LegacyDetail', () => {
  it('keeps its Older save badge, its cells, and its slip copy, with no visualizer', () => {
    const row: LegacyRowDto = {
      legacy: true,
      id: 'legacy-1',
      columns: ['Team', 'Decision', 'Slip'],
      cells: ['Arsenal', 'Ready 0.91', 'Take Arsenal -150'],
      team: 'Arsenal',
      player: null,
      dateText: null,
      lineText: null,
      marketText: null,
      decisionText: 'Ready 0.91',
      slipText: 'Take Arsenal -150',
      commentText: '',
    };
    render(
      <MotionProvider>
        <DecisionDetail row={row} league="Premier League" sport="Soccer" />
      </MotionProvider>,
    );
    expect(screen.getAllByText('Older save')).toHaveLength(1);
    expect(screen.getByText(/saved in the older format/)).toBeTruthy();
    expect(screen.getByText('Take Arsenal -150')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Copy slip' })).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Gates' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Provenance' })).toBeNull();
  });
});

function ticket(legs: unknown[], over: Partial<TicketDto> = {}): TicketDto {
  return {
    legacy: false,
    id: 't1',
    summary: '2-leg ticket',
    legs: legs as TicketDto['legs'],
    marketProduct: 0.36,
    decimalProduct: 2.78,
    assumptions: [],
    comment: null,
    ...over,
  };
}

describe('TicketPanel legs', () => {
  it('opens the decision for a leg with a decisionId and leaves other legs as plain rows', async () => {
    const user = userEvent.setup();
    const onLegOpen = vi.fn();
    render(
      <MotionProvider>
        <TicketPanel
          tickets={[
            ticket([
              {
                team: 'Arsenal',
                priceText: '-150',
                book: 'FanDuel',
                kickoff: null,
                eventId: 'e1',
                decisionId: 'r-leg-1',
                phrase: 'to win the match',
              },
              {
                team: 'Chelsea',
                priceText: '+120',
                book: 'DraftKings',
                kickoff: null,
                eventId: 'e2',
              },
            ]),
          ]}
          league="Premier League"
          sport="Soccer"
          onLegOpen={onLegOpen}
        />
      </MotionProvider>,
    );
    const legButton = screen.getByRole('button', { name: /Arsenal to win the match/ });
    expect(legButton.textContent).toContain('-150 · FanDuel');
    expect(legButton.hasAttribute('aria-pressed')).toBe(false);
    expect(screen.queryByRole('button', { name: /Chelsea/ })).toBeNull();
    expect(screen.getByText('Chelsea').closest('button')).toBeNull();
    // SLATE-06/16: leg-count heading, summary as subline source, and the
    // static leg (no decisionId) says no detailed pick was recorded.
    expect(screen.getByRole('heading', { name: '2-leg ticket' })).toBeTruthy();
    expect(screen.getByText('No detailed pick recorded')).toBeTruthy();
    expect(legButton.textContent).not.toContain('No detailed pick recorded');

    await user.click(legButton);
    expect(onLegOpen).toHaveBeenCalledTimes(1);
    expect(onLegOpen.mock.calls[0]![0]).toBe('r-leg-1');
    expect(onLegOpen.mock.calls[0]![1]).toBe(legButton);
  });

  it('keeps legacy tickets leg-free', () => {
    render(
      <MotionProvider>
        <TicketPanel tickets={[ticket([], { legacy: true })]} league="Premier League" sport="Soccer" />
      </MotionProvider>,
    );
    expect(screen.getByText(/Stored ticket text/)).toBeTruthy();
    expect(screen.queryByText(/Leg 1/)).toBeNull();
  });

  it('copies the ticket with one line per leg, the combined chance, assumptions, and comment', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(
      <MotionProvider>
        <TicketPanel
          tickets={[
            ticket(
              [
                {
                  team: 'Arsenal',
                  priceText: '-150',
                  book: 'FanDuel',
                  kickoff: '2026-11-22T18:00:00Z',
                  quoteAt: '2026-11-22T22:00:00Z',
                  eventId: 'e1',
                  decisionId: 'r-leg-1',
                },
                { team: 'Chelsea', priceText: '+120', book: 'DraftKings', kickoff: null, eventId: 'e2' },
              ],
              {
                summary: 'Arsenal -150 + Chelsea +120',
                assumptions: ['Test assumption.'],
                comment: 'Test comment.',
              },
            ),
          ]}
          league="Premier League"
          sport="Soccer"
        />
      </MotionProvider>,
    );
    expect(screen.getByRole('heading', { name: '2-leg ticket' })).toBeTruthy();
    expect(screen.getByText('Arsenal -150 + Chelsea +120')).toBeTruthy();
    expect(screen.queryByText(/Fair combined chance/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copy ticket' }));
    expect(writeText).toHaveBeenCalledWith(
      [
        'Arsenal -150 + Chelsea +120',
        'Leg 1: Arsenal -150 · FanDuel · Sun Nov 22, 1:00 PM · Quoted Nov 22, 5:00 PM EST',
        'Leg 2: Chelsea +120 · DraftKings',
        "Combined chance from the prices: 36%. This is not the model's win chance.",
        "At these prices you'd get about 2.78× your stake if every leg wins. Your book's parlay price may differ.",
        'Test assumption.',
        'Test comment.',
      ].join('\n'),
    );
  });

  it('shows and copies the fair combined chance when the ticket recorded one', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(
      <MotionProvider>
        <TicketPanel
          tickets={[
            ticket(
              [
                { team: 'Arsenal', priceText: '-150', book: 'FanDuel', kickoff: null, eventId: 'e1' },
                { team: 'Chelsea', priceText: '+120', book: 'DraftKings', kickoff: null, eventId: 'e2' },
              ],
              { fairProduct: 0.284 },
            ),
          ]}
          league="Premier League"
          sport="Soccer"
        />
      </MotionProvider>,
    );
    expect(screen.getByText('Fair combined chance 28.4% (no-vig). Assumes independent games.')).toBeTruthy();
    expect(screen.queryByText(/Pays /)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copy ticket' }));
    expect(String(writeText.mock.calls[0]?.[0])).toContain(
      'Fair combined chance 28.4% (no-vig). Assumes independent games.',
    );
  });

  it('shows and copies the payout against the fair price', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const under = 'Pays 3.10x; fair 3.32x (−6.6%). Assumes independent games.';
    const over = 'Pays 3.50x; fair 3.20x (+9.4%). Assumes independent games.';
    const legs = [
      { team: 'Arsenal', priceText: '-150', book: 'FanDuel', kickoff: null, eventId: 'e1' },
      { team: 'Chelsea', priceText: '+120', book: 'DraftKings', kickoff: null, eventId: 'e2' },
    ];
    render(
      <MotionProvider>
        <TicketPanel
          tickets={[ticket(legs, { decimalProduct: 3.1, fairDecimal: 3.32, payoutVsFairPct: 3.1 / 3.32 - 1 })]}
          league="Premier League"
          sport="Soccer"
        />
      </MotionProvider>,
    );
    expect(screen.getByText(under)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy ticket' }));
    const copied = String(writeText.mock.calls[0]?.[0]);
    const stake = copied.indexOf("At these prices you'd get about 3.10× your stake");
    expect(stake).toBeGreaterThan(-1);
    expect(copied.indexOf(under)).toBeGreaterThan(stake);
    cleanup();
    writeText.mockClear();
    render(
      <MotionProvider>
        <TicketPanel
          tickets={[ticket(legs, { decimalProduct: 3.5, fairDecimal: 3.2, payoutVsFairPct: 3.5 / 3.2 - 1 })]}
          league="Premier League"
          sport="Soccer"
        />
      </MotionProvider>,
    );
    expect(screen.getByText(over)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy ticket' }));
    expect(String(writeText.mock.calls[0]?.[0])).toContain(over);
  });

  it('does not show the payout line on an older ticket', () => {
    const legs = [
      { team: 'Arsenal', priceText: '-150', book: 'FanDuel', kickoff: null, eventId: 'e1' },
      { team: 'Chelsea', priceText: '+120', book: 'DraftKings', kickoff: null, eventId: 'e2' },
    ];
    render(
      <MotionProvider>
        <TicketPanel tickets={[ticket(legs)]} league="Premier League" sport="Soccer" />
      </MotionProvider>,
    );
    expect(screen.queryByText(/Pays /)).toBeNull();
    expect(screen.getByText(/At these prices you'd get about 2.78×/)).toBeTruthy();
    cleanup();
    render(
      <MotionProvider>
        <TicketPanel tickets={[ticket(legs, { fairProduct: 0.284 })]} league="Premier League" sport="Soccer" />
      </MotionProvider>,
    );
    expect(screen.getByText('Fair combined chance 28.4% (no-vig). Assumes independent games.')).toBeTruthy();
    expect(screen.queryByText(/Pays /)).toBeNull();
  });

  it('keeps legacy copy to summary, assumptions, and comment, with no invented legs', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(
      <MotionProvider>
        <TicketPanel
          tickets={[
            ticket([], {
              legacy: true,
              summary: 'Stored summary',
              assumptions: ['Stored assumption.'],
              comment: 'Stored comment.',
              marketProduct: null,
            }),
          ]}
          league="Premier League"
          sport="Soccer"
        />
      </MotionProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Stored summary' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy ticket' }));
    expect(writeText).toHaveBeenCalledWith('Stored summary\nStored assumption.\nStored comment.');
  });

  it('names the empty tickets slice league instead of saying the whole slate has none', () => {
    render(
      <MotionProvider>
        <TicketPanel tickets={[]} league="NCAA" sport="Football" />
      </MotionProvider>,
    );
    expect(screen.getByText('No tickets in NCAA')).toBeTruthy();
    expect(screen.queryByText('No tickets in this slate')).toBeNull();
  });

  it('offers the Games takes jump from the empty state only when wired', async () => {
    const user = userEvent.setup();
    const onShowTakes = vi.fn();
    render(
      <MotionProvider>
        <TicketPanel tickets={[]} league="Premier League" sport="Soccer" onShowTakes={onShowTakes} />
      </MotionProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'See Take decisions on Games' }));
    expect(onShowTakes).toHaveBeenCalledTimes(1);
    cleanup();
    render(
      <MotionProvider>
        <TicketPanel tickets={[]} league="Premier League" sport="Soccer" />
      </MotionProvider>,
    );
    expect(screen.queryByRole('button', { name: 'See Take decisions on Games' })).toBeNull();
  });
});
