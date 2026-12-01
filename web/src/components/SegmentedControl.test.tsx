import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from './SegmentedControl';

describe('SegmentedControl', () => {
  it('moves selection with arrows, Home, and End', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SegmentedControl
        label="View"
        value="games"
        options={[
          { value: 'games', label: 'Games' },
          { value: 'props', label: 'Props' },
          { value: 'tickets', label: 'Tickets' },
        ]}
        onChange={onChange}
      />,
    );
    const games = screen.getByRole('tab', { name: 'Games' });
    expect(games.getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('tab', { name: 'Props' }).getAttribute('tabindex')).toBe('-1');
    games.focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith('props');
    await user.keyboard('{End}');
    expect(onChange).toHaveBeenCalledWith('tickets');
    await user.keyboard('{Home}');
    expect(onChange).toHaveBeenCalledWith('games');
  });
});
