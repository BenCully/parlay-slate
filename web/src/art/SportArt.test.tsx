import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SportId } from '../features/sport-id';
import { SportEmblem, TicketEmblem } from './SportArt';

const SPORTS: SportId[] = ['football', 'soccer', 'hockey', 'basketball', 'baseball', 'f1'];

describe('SportEmblem', () => {
  it.each(SPORTS)('draws %s as a static illustration', (sport) => {
    const view = render(<SportEmblem sport={sport} mode="sport" />);
    const art = view.container.querySelector('svg');
    expect(art?.getAttribute('data-sport-illustration')).toBe(sport);
    expect(art?.getAttribute('data-scene-mode')).toBe('sport');
    expect(art?.getAttribute('aria-hidden')).toBe('true');
    expect(art?.getAttribute('role')).toBeNull();
    expect(view.container.querySelector('canvas')).toBeNull();
  });

  it('draws the empty and ticket illustrations without a canvas', () => {
    const empty = render(<SportEmblem sport="football" mode="empty" />);
    expect(empty.container.querySelector('[data-scene-mode="empty"]')).toBeTruthy();
    expect(empty.container.querySelector('canvas')).toBeNull();
    empty.unmount();

    const ticket = render(<TicketEmblem ticket={{ legacy: false, legs: [{ number: 1 }, { number: 2 }] }} />);
    expect(ticket.container.querySelector('[data-scene-mode="ticket"]')).toBeTruthy();
    expect(ticket.container.querySelector('[data-sport-illustration="football"]')).toBeTruthy();
    expect(ticket.container.querySelector('canvas')).toBeNull();
    ticket.unmount();

    const blank = render(<TicketEmblem ticket={null} />);
    expect(blank.container.querySelector('[data-scene-mode="empty"]')).toBeTruthy();
    expect(blank.container.querySelector('canvas')).toBeNull();
  });
});
