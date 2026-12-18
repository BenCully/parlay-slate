import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LegacyRowDto, SlateDto } from '../../../shared/contracts.js';
import { MotionProvider } from '../motion/preferences';
import {
  displayActionLabel,
  kickoffText,
  marketKeyOf,
  marketLine,
  matchesAction,
  matchesQuery,
  propMarketName,
  savedClock,
  ticketKickoff,
} from './format';
import { SlateView } from './SlateView';
import { DecisionList } from './slate/DecisionList';

function slate(): SlateDto {
  const games = Array.from({ length: 44 }, (_, index) => ({
    legacy: false as const,
    id: `game-${index}`,
    eventId: `event-${index}`,
    market: 'moneyline' as const,
    matchup: `Team ${index} at Rival ${index}`,
    team: `Team ${index}`,
    opponent: `Rival ${index}`,
    player: null,
    side: null,
    point: null,
    kickoff: '2026-11-22T18:00:00Z',
    kickoffLabel: 'Sun Nov 22, 1:00 PM',
    book: 'FanDuel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'take' as const,
    actionLabel: 'Ready 0.91',
    slip: `Take Team ${index} -150`,
    comment: 'A long comment that should stay in the detail instead of the row. '.repeat(8),
    relevance: 0.8,
    verdict: 'supported' as const,
    confidence: 0.91,
    confidenceMeaning: 'verification-confidence' as const,
    eligibility: 'Verify supports the win at 0.91, which clears 0.80.',
    evidenceHash: 'abc',
    warning: null,
  }));
  const props = Array.from({ length: 480 }, (_, index) => ({
    ...games[0]!,
    id: `prop-${index}`,
    market: 'prop' as const,
    player: `Player ${index}`,
    team: `Team ${index % 44}`,
    action: 'pass' as const,
    actionLabel: 'Pass 0.40',
  }));
  return {
    runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    revision: 1,
    savedAt: '2026-11-22T18:00:00.000Z',
    status: 'succeeded',
    model: 'jev',
    modelLabel: 'Jev',
    oddsSource: 'books',
    oddsSourceLabel: 'All books',
    oddsDay: '2026-11-22',
    oddsAt: '2026-11-22T17:00:00.000Z',
    provenance: 'structured',
    warnings: ['The configured source is all books. Which books answered was not recorded on this save.'],
    counts: { favorites: 44, take: 44, lean: 0, pass: 480, noCall: 0, tickets: 0, legacy: false },
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: {
              title: 'NFL',
              note: null,
              kind: 'games',
              rows: games,
              tickets: [],
              quoteAt: null,
              quoteAge: '1 hr old',
              cached: true,
              sourceHealth: 'recorded',
              booksAnswered: null,
            },
            props: {
              title: 'Props',
              note: null,
              kind: 'props',
              rows: props,
              tickets: [],
              quoteAt: null,
              quoteAge: null,
              cached: null,
              sourceHealth: 'recorded',
              booksAnswered: null,
            },
          },
        ],
      },
    ],
  };
}

function decision(
  index: number,
  action: 'take' | 'pass',
): Extract<SlateDto['sports'][number]['leagues'][number]['games']['rows'][number], { legacy: false }> {
  return {
    legacy: false as const,
    id: `game-${index}`,
    eventId: `event-${index}`,
    market: 'moneyline' as const,
    matchup: `Team ${index} at Rival ${index}`,
    team: `Team ${index}`,
    opponent: `Rival ${index}`,
    player: null,
    side: null,
    point: null,
    kickoff: '2026-11-22T18:00:00Z',
    kickoffLabel: 'Sun Nov 22, 1:00 PM',
    book: 'FanDuel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action,
    actionLabel: action === 'take' ? 'Ready 0.91' : 'Pass 0.40',
    slip: `Take Team ${index} -150`,
    comment: 'A long comment that should stay in the detail instead of the row. ',
    relevance: 0.8,
    verdict: 'supported' as const,
    confidence: 0.91,
    confidenceMeaning: 'verification-confidence' as const,
    eligibility: 'Verify supports the win at 0.91, which clears 0.80.',
    evidenceHash: 'abc',
    warning: null,
  };
}

function smallSlate(): SlateDto {
  const games = Array.from({ length: 9 }, (_, index) => decision(index, index % 3 === 0 ? 'take' : 'pass'));
  return {
    runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    revision: 1,
    savedAt: '2026-11-22T18:00:00.000Z',
    status: 'succeeded',
    model: 'jev',
    modelLabel: 'Jev',
    oddsSource: 'books',
    oddsSourceLabel: 'All books',
    oddsDay: '2026-11-22',
    oddsAt: '2026-11-22T17:00:00.000Z',
    provenance: 'structured',
    warnings: [],
    counts: { favorites: 3, take: 3, lean: 0, pass: 6, noCall: 0, tickets: 0, legacy: false },
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: {
              title: 'NFL',
              note: null,
              kind: 'games',
              rows: games,
              tickets: [],
              quoteAt: null,
              quoteAge: '1 hr old',
              cached: true,
              sourceHealth: 'recorded',
              booksAnswered: null,
            },
            props: {
              title: 'Props',
              note: null,
              kind: 'props',
              rows: [],
              tickets: [],
              quoteAt: null,
              quoteAge: null,
              cached: null,
              sourceHealth: 'recorded',
              booksAnswered: null,
            },
          },
        ],
      },
    ],
  };
}

type StructuredFixture = Extract<
  SlateDto['sports'][number]['leagues'][number]['games']['rows'][number],
  { legacy: false }
>;

function propFixture(over: Partial<StructuredFixture>): StructuredFixture {
  return {
    ...decision(0, 'pass'),
    id: 'evt-priced:player_points:alice:over',
    eventId: 'evt-priced',
    market: 'prop' as const,
    matchup: 'Alpha vs Beta',
    team: 'Alpha',
    opponent: 'Beta',
    player: 'Alice',
    side: 'Over',
    point: 10.5,
    relevance: null,
    ...over,
  };
}

function missingFixture(over: Partial<StructuredFixture>): StructuredFixture {
  return propFixture({
    matchup: 'Alpha',
    opponent: '',
    player: null,
    side: null,
    point: null,
    book: null,
    americanPrice: null,
    priceText: null,
    implied: null,
    action: 'no-line',
    actionLabel: 'No line',
    verdict: null,
    confidence: null,
    confidenceMeaning: 'not-recorded',
    slip: 'Pass',
    ...over,
  });
}

/** One priced game (with a missing Alpha row) beside one missing-only game. */
function propsSlate(): SlateDto {
  const full = slate();
  const rows: StructuredFixture[] = [
    propFixture({ marketKey: 'player_points' }),
    propFixture({
      id: 'evt-priced:player_points:bob:over',
      team: 'Beta',
      opponent: 'Alpha',
      player: 'Bob',
      point: 8.5,
      marketKey: 'player_points',
    }),
    missingFixture({ id: 'Alpha:Rebounds:missing' }),
    missingFixture({
      id: 'Gamma:Points:missing',
      eventId: 'evt-missing',
      team: 'Gamma',
      matchup: 'Gamma',
    }),
    missingFixture({
      id: 'Gamma:Assists:missing',
      eventId: 'evt-missing',
      team: 'Gamma',
      matchup: 'Gamma',
    }),
    missingFixture({
      id: 'Delta:Points:missing',
      eventId: 'evt-missing',
      team: 'Delta',
      matchup: 'Delta',
    }),
  ];
  full.sports[0]!.leagues[0]!.props.rows = rows;
  full.counts = { ...full.counts, pass: 2, noCall: 4 };
  return full;
}

function Harness() {
  const [query, setQuery] = useState('');
  const [action, setAction] = useState('');
  const [view, setView] = useState('games');
  return (
    <MemoryRouter>
      <MotionProvider>
        <SlateView
          slate={smallSlate()}
          sport="Football"
          league="NFL"
          view={view}
          query={query}
          action={action}
          onSport={() => {}}
          onLeague={() => {}}
          onView={setView}
          onQuery={setQuery}
          onAction={setAction}
        />
      </MotionProvider>
    </MemoryRouter>
  );
}

afterEach(cleanup);

describe('display time', () => {
  it('formats a saved clock in the zone it is given', () => {
    expect(savedClock('2026-11-22T18:00:00Z', 'America/Chicago')).toMatch(/Nov 22, 12:00 PM/);
    expect(savedClock('2026-11-22T18:00:00Z', 'America/New_York')).toMatch(/Nov 22, 1:00 PM/);
  });

  it('formats a ticket kickoff in the display zone and keeps stored text', () => {
    expect(ticketKickoff({ kickoff: '2026-11-22T23:00:00Z' }, 'America/Chicago')).toBe('Sun Nov 22, 5:00 PM');
    expect(ticketKickoff({ kickoff: 'Sun Nov 22, 6:00 PM' }, 'America/Chicago')).toBe('Sun Nov 22, 6:00 PM');
    expect(ticketKickoff({ kickoff: null })).toBe('');
  });

  it('re-formats a structured kickoff in the display zone and keeps legacy text', () => {
    const structured = slate().sports[0]!.leagues[0]!.games.rows[0]!;
    if (!structured || structured.legacy) throw new Error('fixture row missing');
    expect(kickoffText(structured, 'America/Chicago')).toBe('Sun Nov 22, 12:00 PM');
    const legacy: LegacyRowDto = {
      legacy: true,
      id: 'legacy-1',
      columns: ['Team', 'Date', 'Market', 'Price', 'Decision'],
      cells: ['Team 0', 'Sun Nov 22', 'moneyline', '-150', 'Ready 0.91'],
      team: 'Team 0',
      player: null,
      dateText: 'Sun Nov 22, 1:00 PM ET',
      lineText: '-150',
      marketText: 'moneyline',
      decisionText: 'Ready 0.91',
      slipText: 'Take Team 0',
      commentText: '',
    };
    expect(kickoffText(legacy, 'America/Chicago')).toBe('Sun Nov 22, 1:00 PM ET');
  });
});

describe('slate filters', () => {
  it('matches actions the way the run-wide counts group them', () => {
    const base = slate().sports[0]!.leagues[0]!.games.rows[0]! as Extract<
      SlateDto['sports'][number]['leagues'][number]['games']['rows'][number],
      { legacy: false }
    >;
    expect(matchesAction({ ...base, action: 'take' }, 'take')).toBe(true);
    expect(matchesAction({ ...base, action: 'lean' }, 'lean')).toBe(true);
    expect(matchesAction({ ...base, action: 'pass' }, 'pass')).toBe(true);
    expect(matchesAction({ ...base, action: 'dropped' }, 'pass')).toBe(true);
    expect(matchesAction({ ...base, action: 'dropped' }, 'no-call')).toBe(false);
    expect(matchesAction({ ...base, action: 'no-line' }, 'no-call')).toBe(true);
    expect(matchesAction({ ...base, action: 'no-line' }, 'pass')).toBe(false);
    expect(matchesAction({ ...base, action: 'no-call' }, 'no-call')).toBe(true);
    const legacy = (decisionText: string) => ({
      legacy: true as const,
      id: 'legacy-1',
      columns: [],
      cells: [],
      team: 'Team 0',
      player: null,
      dateText: null,
      lineText: null,
      marketText: null,
      decisionText,
      slipText: '',
      commentText: '',
    });
    expect(matchesAction(legacy('Ready 0.91'), 'take')).toBe(true);
    expect(matchesAction(legacy('Ready 0.91'), 'lean')).toBe(false);
    expect(matchesAction(legacy('Review 0.55'), 'lean')).toBe(true);
    expect(matchesAction(legacy('No call'), 'no-call')).toBe(true);
    expect(matchesAction(legacy('Pass 0.40'), 'pass')).toBe(true);
    expect(matchesAction(legacy('Take Chiefs -150'), 'take')).toBe(true);
    expect(matchesAction(legacy('Dropped 0.59'), 'pass')).toBe(true);
  });

  it('prints Take and Lean for stored Ready and Review labels', () => {
    const row = {
      legacy: false as const,
      id: 'r1',
      eventId: 'e1',
      market: 'prop' as const,
      matchup: 'A @ B',
      team: 'A',
      opponent: 'B',
      player: 'Jokic',
      side: 'Over',
      point: 9.5,
      kickoff: '2026-12-01T00:00:00Z',
      kickoffLabel: 'Mon',
      book: 'fanduel',
      americanPrice: -120,
      priceText: '-120',
      implied: 0.55,
      action: 'take' as const,
      actionLabel: 'Ready 0.86',
      slip: 'Take Jokic over 9.5',
      comment: '',
      relevance: null,
      verdict: 'supported' as const,
      confidence: 0.86,
      confidenceMeaning: 'verification-confidence' as const,
      eligibility: '',
      evidenceHash: null,
      warning: null,
    };
    expect(displayActionLabel(row)).toBe('Take 0.86');
    expect(displayActionLabel({ ...row, action: 'lean', actionLabel: 'Review 0.72' })).toBe('Lean 0.72');
    expect(displayActionLabel({ ...row, action: 'pass', actionLabel: 'Pass 0.40' })).toBe('Pass 0.40');
    expect(displayActionLabel({ ...row, action: 'dropped', actionLabel: 'Dropped 0.59' })).toBe('Pass 0.59');
    expect(displayActionLabel({ ...row, action: 'dropped', actionLabel: 'Dropped 0.59' }, { detail: true })).toBe(
      'Pass · dropped at rerank 0.59',
    );
    expect(displayActionLabel({ ...row, action: 'no-call', actionLabel: 'No call' })).toBe('No call');
    expect(displayActionLabel({ ...row, action: 'no-line', actionLabel: 'No line' }, { detail: true })).toBe(
      'No call · no line',
    );
    expect(
      displayActionLabel({
        legacy: true,
        id: 'old',
        columns: [],
        cells: [],
        team: 'Bills',
        player: null,
        dateText: null,
        lineText: null,
        marketText: null,
        decisionText: 'Ready 0.91',
        slipText: '',
        commentText: '',
      }),
    ).toBe('Take 0.91');
    expect(matchesQuery(row, 'Take')).toBe(true);
    expect(
      marketLine({
        ...row,
        market: 'spread',
        player: null,
        side: 'favorite',
        point: -6.5,
        team: 'Seahawks',
      }),
    ).toBe('Seahawks -6.5');
    expect(marketLine({ ...row, market: 'total', side: 'Over', point: 51.5 })).toBe('total Over 51.5');
  });

  // 480 rendered rows plus userEvent typing exceed the 5s default on slower
  // CI runners (a loaded runner once took 21.7s); the memoization in
  // SlateView/DecisionList keeps this bounded. 30s leaves headroom for load.
  it('filters a large board without asking for a new run', { timeout: 30_000 }, async () => {
    const user = userEvent.setup();
    let queries = 0;
    render(
      <MotionProvider>
        <SlateView
          slate={slate()}
          sport="Football"
          league="NFL"
          view="props"
          query=""
          action=""
          onSport={() => {}}
          onLeague={() => {}}
          onView={() => {}}
          onQuery={() => {
            queries += 1;
          }}
          onAction={() => {}}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('480 shown')).toBeTruthy();
    expect(screen.queryByText(/placeholder rows/)).toBeNull();
    const row = screen.getByRole('button', { name: /Player 12 ·/ });
    expect(row.textContent ?? '').not.toMatch(/not a win probability/i);
    await user.type(screen.getByLabelText('Search'), 'Player 12');
    expect(queries).toBeGreaterThan(0);
  });

  it('collapses placeholder-only games on props and expands them from the toggle', async () => {
    const user = userEvent.setup();
    render(
      <MotionProvider>
        <SlateView
          slate={propsSlate()}
          sport="Football"
          league="NFL"
          view="props"
          query=""
          action=""
          onSport={() => {}}
          onLeague={() => {}}
          onView={() => {}}
          onQuery={() => {}}
          onAction={() => {}}
          onPropMarket={() => {}}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('No priced props for 2 teams in this run — 3 placeholder rows hidden')).toBeTruthy();
    expect(screen.getByText('3 shown · 3 placeholders hidden')).toBeTruthy();
    // The priced game stays whole, missing row included; the missing game is absent.
    expect(screen.getByText('Alpha vs Beta')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Rebounds ·/ })).toBeTruthy();
    expect(screen.queryByText('Gamma')).toBeNull();
    expect(screen.queryByText('Delta')).toBeNull();
    expect(document.querySelectorAll('[data-decision-row]')).toHaveLength(3);
    const toggle = screen.getByRole('button', { name: 'Show 3 placeholders' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const controlled = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(controlled?.id).toBeTruthy();
    expect(controlled?.textContent ?? '').toContain('Alice');

    await user.click(toggle);
    expect(screen.getByText('No priced props for 2 teams in this run — 3 placeholder rows shown')).toBeTruthy();
    expect(screen.getByText('6 shown')).toBeTruthy();
    expect(screen.getAllByText('Gamma').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('[data-decision-row]')).toHaveLength(6);
    const hide = screen.getByRole('button', { name: 'Hide placeholders' });
    expect(hide.getAttribute('aria-expanded')).toBe('true');

    await user.click(hide);
    expect(screen.getByText('3 shown · 3 placeholders hidden')).toBeTruthy();
    expect(screen.queryByText('Gamma')).toBeNull();
  });

  it('lifts the placeholder collapse while a filter is on', () => {
    render(
      <MotionProvider>
        <SlateView
          slate={propsSlate()}
          sport="Football"
          league="NFL"
          view="props"
          query="Gamma"
          action=""
          onSport={() => {}}
          onLeague={() => {}}
          onView={() => {}}
          onQuery={() => {}}
          onAction={() => {}}
          onPropMarket={() => {}}
        />
      </MotionProvider>,
    );
    expect(screen.queryByText(/placeholder rows/)).toBeNull();
    expect(screen.getByText('2 of 6 shown')).toBeTruthy();
    const buttons = Array.from(document.querySelectorAll('[data-decision-row]'));
    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => (button.textContent ?? '').includes('Gamma'))).toBe(true);
  });

  it('names the league when every prop row is a placeholder', async () => {
    const user = userEvent.setup();
    const full = propsSlate();
    full.sports[0]!.leagues[0]!.props.rows = full.sports[0]!.leagues[0]!.props.rows.slice(3);
    render(
      <MotionProvider>
        <SlateView
          slate={full}
          sport="Football"
          league="NFL"
          view="props"
          query=""
          action=""
          onSport={() => {}}
          onLeague={() => {}}
          onView={() => {}}
          onQuery={() => {}}
          onAction={() => {}}
          onPropMarket={() => {}}
        />
      </MotionProvider>,
    );
    expect(
      screen.getByText('Books posted no priced props for NFL in this run — 3 placeholder rows hidden'),
    ).toBeTruthy();
    expect(screen.getByText('0 shown · 3 placeholders hidden')).toBeTruthy();
    expect(document.querySelectorAll('[data-decision-row]')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Show 3 placeholders' }));
    expect(screen.getByText('3 shown')).toBeTruthy();
    expect(document.querySelectorAll('[data-decision-row]')).toHaveLength(3);
  });

  it('counts a filtered board out of the whole board and hides reset until a filter is on', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(await screen.findByText('9 shown')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();
    await user.type(screen.getByLabelText('Search'), 'Rival 2');
    expect(await screen.findByText('1 of 9 shown')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(await screen.findByText('9 shown')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();
  });

  it('names the league and the view when an unfiltered board is empty', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText('9 shown');
    await user.click(screen.getByRole('tab', { name: 'Props' }));
    expect(await screen.findByText('NFL has no Props in this run.')).toBeTruthy();
  });

  it('names each grouped games row by selection, market, price, action, and meter summary, not the kickoff', async () => {
    render(<Harness />);
    const row = await screen.findByRole('button', {
      name: 'Team 1 moneyline -150 · FanDuel Pass Price chance 60 percent. Check 0.91. Rank score 0.80.',
    });
    expect(row.textContent).not.toContain('Sun Nov 22, 1:00 PM');
    expect(row.textContent).toContain('-150');
    // The kickoff moved to the matchup group header above the rows.
    expect(screen.getAllByText('Sun Nov 22, 1:00 PM').length).toBeGreaterThan(0);
  });

  it('walks the board with j, k, Home, and End without opening the dialog', async () => {
    render(<Harness />);
    await screen.findByText('9 shown');
    const press = (key: string) =>
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    const rows = screen.getAllByRole('button', { name: /\s(Pass|Take)/ });
    press('j');
    await Promise.resolve();
    expect(document.activeElement).toBe(rows[0]);
    press('j');
    await Promise.resolve();
    expect(document.activeElement).toBe(rows[1]);
    press('k');
    await Promise.resolve();
    expect(document.activeElement).toBe(rows[0]);
    press('End');
    await Promise.resolve();
    expect(document.activeElement).toBe(rows[rows.length - 1]);
    press('Home');
    await Promise.resolve();
    expect(document.activeElement).toBe(rows[0]);
  });

  it('moves focus to search on slash and clears the filters on escape', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText('9 shown');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    await Promise.resolve();
    const field = screen.getByLabelText('Search') as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    await user.type(field, 'Rival 2');
    expect(await screen.findByText('1 of 9 shown')).toBeTruthy();
    // AppShell listens on document for Escape to close the mobile menu; the
    // search handler must stop Escape from reaching a parent listener.
    const onParentKeyDown = vi.fn();
    document.addEventListener('keydown', onParentKeyDown);
    try {
      fireEvent.keyDown(field, { key: 'Escape' });
    } finally {
      document.removeEventListener('keydown', onParentKeyDown);
    }
    expect(onParentKeyDown).not.toHaveBeenCalled();
    expect(await screen.findByText('9 shown')).toBeTruthy();
    expect(document.activeElement).not.toBe(field);
  });
});

describe('prop market name', () => {
  const priced = () => {
    const row = slate().sports[0]!.leagues[0]!.props.rows[0]!;
    if (row.legacy) throw new Error('fixture row missing');
    return {
      ...row,
      id: 'evt:player_rebounds:victorwembanyama:under',
      side: 'Under',
      point: 12.5,
      player: 'Victor Wembanyama',
      team: 'Spurs',
    };
  };

  it('reads the prop name from a priced row id', () => {
    const row = priced();
    expect(propMarketName(row)).toBe('rebounds');
    expect(
      propMarketName({
        ...row,
        id: 'fd=1,dk=2,czr=6f998bdb-2312-49cb-a709-53233590d3ff:player_points:alextuch:over',
      }),
    ).toBe('points');
    expect(
      propMarketName({
        ...row,
        id: 'evt:player_goal_scorer_anytime:name:yes',
        side: 'Yes',
        point: null,
      }),
    ).toBe('anytime goal');
    expect(propMarketName({ ...row, id: 'Spurs:Threes:missing', player: null, side: null, point: null })).toBeNull();
    expect(propMarketName({ ...row, market: 'moneyline', player: null })).toBeNull();
  });

  it('prefers the recorded market key and falls back to the id', () => {
    const row = priced();
    expect(marketKeyOf(row)).toBe('player_rebounds');
    expect(marketKeyOf({ ...row, id: 'no-market-here', marketKey: 'player_rebounds' })).toBe('player_rebounds');
    expect(propMarketName({ ...row, id: 'no-market-here', marketKey: 'player_rebounds' })).toBe('rebounds');
    expect(propMarketName({ ...row, id: 'no-market-here', marketKey: 'player_goal_scorer_anytime' })).toBe(
      'anytime goal',
    );
    expect(
      marketKeyOf({
        ...row,
        id: 'Spurs:Threes:missing',
        player: null,
        side: null,
        point: null,
        marketKey: 'player_threes',
      }),
    ).toBeNull();
  });

  it('shows the prop name beside the line', () => {
    const row = priced();
    render(
      <MotionProvider>
        <DecisionList
          label="Props"
          rows={[row]}
          selectedId={null}
          staggerKey="props"
          league="NBA"
          sport="Basketball"
          query=""
          onOpen={() => {}}
        />
      </MotionProvider>,
    );
    const market = screen.getByRole('button', { name: /Victor Wembanyama/ }).querySelector('[class*="market"]');
    expect(market?.textContent).toBe('Under 12.5 rebounds');
    expect(market?.querySelector('strong')?.textContent).toBe('rebounds');
  });
});
