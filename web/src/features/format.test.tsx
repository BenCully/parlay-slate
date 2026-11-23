import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { SlateDto } from '../../../shared/contracts.js';
import { MotionProvider } from '../motion/preferences';
import { SlateView } from './SlateView';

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
    sports: [{
      label: 'Football',
      leagues: [{
        label: 'NFL',
        short: 'NFL',
        games: { title: 'NFL', note: null, kind: 'games', rows: games, tickets: [], quoteAt: null, quoteAge: '1 hr old', cached: true, sourceHealth: 'recorded', booksAnswered: null },
        props: { title: 'Props', note: null, kind: 'props', rows: props, tickets: [], quoteAt: null, quoteAge: null, cached: null, sourceHealth: 'recorded', booksAnswered: null },
      }],
    }],
  };
}

describe('slate filters', () => {
  it('filters a large board without asking for a new run', async () => {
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
        onQuery={() => { queries += 1; }}
        onAction={() => {}}
      />
      </MotionProvider>,
    );
    expect(screen.getByText('480 shown')).toBeTruthy();
    const row = screen.getByRole('button', { name: /Player 12 ·/ });
    expect(row.textContent ?? '').not.toMatch(/not a win probability/i);
    await user.type(screen.getByLabelText('Search'), 'Player 12');
    expect(queries).toBeGreaterThan(0);
  });
});
