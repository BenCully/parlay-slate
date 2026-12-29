import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RowDto } from '../../../../shared/contracts.js';
import type { SavedStartersGame } from '../../../../shared/saved-slate.js';
import { MotionProvider } from '../../motion/preferences';
import { DecisionDetail } from './DecisionDetail';
import { DecisionList } from './DecisionList';
import { groupRows } from './grouping';

type StructuredRow = Extract<RowDto, { legacy: false }>;

const goalies: SavedStartersGame = {
  eventId: 'e1',
  league: 'NHL',
  status: 'used',
  sentence: null,
  starters: [
    { side: 'away', name: 'Filip Gustavsson', status: 'confirmed', savePct: 0.912, wins: 20, losses: 12 },
    { side: 'home', name: 'Carter Hart', status: 'confirmed', savePct: 0.901 },
  ],
};

function row(): StructuredRow {
  return {
    legacy: false,
    id: 'r1',
    eventId: 'e1',
    market: 'moneyline',
    matchup: 'Minnesota Wild @ Vegas Golden Knights',
    team: 'Minnesota Wild',
    opponent: 'Vegas Golden Knights',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-28T00:30:00Z',
    kickoffLabel: 'Sun Dec 27, 7:30 PM ET',
    book: 'FanDuel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'take',
    actionLabel: 'Take',
    slip: 'Take Minnesota Wild -150',
    comment: '',
    relevance: 0.9,
    verdict: 'supported',
    confidence: 0.9,
    confidenceMeaning: 'verification-confidence',
    eligibility: '',
    evidenceHash: null,
    warning: null,
  };
}

afterEach(() => cleanup());

describe('starting goalies', () => {
  it('shows the goalie line on the matchup and the stored season stats in the detail', () => {
    const rows = [row()];
    render(
      <MotionProvider>
        <DecisionList
          label="Games"
          rows={rows}
          groups={groupRows(rows, 'Hockey')}
          selectedId={null}
          staggerKey="goalies"
          league="NHL"
          sport="Hockey"
          query=""
          onOpen={() => {}}
          starterGames={[goalies]}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('G: Gustavsson (confirmed) vs Hart (confirmed)')).toBeTruthy();
    cleanup();
    render(<DecisionDetail row={row()} league="NHL" sport="Hockey" starterGame={goalies} />);
    expect(screen.getByText(/Filip Gustavsson \(confirmed, \.912 save percentage, 20 wins, 12 losses\)/)).toBeTruthy();
    expect(screen.getByText(/Carter Hart \(confirmed, \.901 save percentage\)/)).toBeTruthy();
  });

  it('renders an older save that has no starters', () => {
    const rows = [row()];
    render(
      <MotionProvider>
        <DecisionList
          label="Games"
          rows={rows}
          groups={groupRows(rows, 'Hockey')}
          selectedId={null}
          staggerKey="older"
          league="NHL"
          sport="Hockey"
          query=""
          onOpen={() => {}}
        />
      </MotionProvider>,
    );
    expect(screen.queryByText(/Gustavsson/)).toBeNull();
    cleanup();
    render(<DecisionDetail row={row()} league="NHL" sport="Hockey" />);
    expect(screen.queryByText(/Goalies:/)).toBeNull();
    expect(screen.queryByText(/Gustavsson/)).toBeNull();
  });
});
