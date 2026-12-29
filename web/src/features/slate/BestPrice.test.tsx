import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RowDto } from '../../../../shared/contracts.js';
import { BestPrice } from './BestPrice';

type Structured = Extract<RowDto, { legacy: false }>;

function row(over: Partial<Structured> = {}): Structured {
  return {
    legacy: false,
    id: 'r1',
    eventId: 'e1',
    market: 'prop',
    matchup: 'Home vs Away',
    team: 'Home',
    opponent: 'Away',
    player: 'Pat Player',
    side: 'Over',
    point: 24.5,
    kickoff: '2026-12-01T17:30:00Z',
    kickoffLabel: 'Mon Dec 1',
    book: 'FanDuel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'pass',
    actionLabel: 'Pass',
    slip: 'Pass',
    comment: '',
    relevance: null,
    verdict: null,
    confidence: null,
    confidenceMeaning: 'not-recorded',
    eligibility: '',
    evidenceHash: null,
    warning: null,
    ...over,
  };
}

afterEach(() => cleanup());

describe('BestPrice', () => {
  it('names the better book at the same point and stays quiet otherwise', () => {
    const { rerender } = render(
      <BestPrice
        row={row({
          quotedAlternatives: [
            { market: 'prop', side: 'Over', book: 'DraftKings', americanPrice: -135, point: 24.5 },
            { market: 'prop', side: 'Over', book: 'BetMGM', americanPrice: -160, point: 24.5 },
          ],
        })}
      />,
    );
    expect(screen.getByText('Best: DraftKings -135')).toBeTruthy();
    rerender(<BestPrice row={row()} />);
    expect(screen.queryByText(/Best:/)).toBeNull();
  });
});
