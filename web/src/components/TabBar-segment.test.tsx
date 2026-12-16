import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TabBar } from './TabBar';

describe('TabBar segment variant', () => {
  it('moves selection with arrows, Home, and End', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TabBar
        variant="segment"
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

describe('TabBar radio semantics (A11Y-06 preference toggles)', () => {
  it('renders radiogroup/radio with aria-checked instead of tabs', () => {
    const { container } = render(
      <TabBar
        label="Transparency"
        semantics="radio"
        variant="segment"
        value="system"
        options={[
          { value: 'system', label: 'System' },
          { value: 'reduced', label: 'Reduced' },
        ]}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Transparency' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'System' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Reduced' }).getAttribute('aria-checked')).toBe('false');
    expect(container.querySelector('[role="tablist"]')).toBeNull();
  });
});
