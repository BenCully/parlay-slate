import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TabBar } from './TabBar';

function Harness() {
  const [value, setValue] = useState('football');
  return (
    <TabBar
      label="Sports"
      variant="sport"
      value={value}
      options={[
        { value: 'football', label: 'Football', accent: '#d98b5f' },
        { value: 'soccer', label: 'Soccer', accent: '#4fbf86' },
        { value: 'plain', label: 'Plain' },
      ]}
      onChange={setValue}
    />
  );
}

afterEach(() => cleanup());

describe('TabBar sport accent', () => {
  it('sets --sport-accent from the selected option accent', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const tablist = screen.getByRole('tablist', { name: 'Sports' });
    expect(tablist.style.getPropertyValue('--sport-accent').trim()).toBe('#d98b5f');
    await user.click(screen.getByRole('tab', { name: 'Soccer' }));
    expect(tablist.style.getPropertyValue('--sport-accent').trim()).toBe('#4fbf86');
  });

  it('leaves --sport-accent absent when the selected option has no accent', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('tab', { name: 'Plain' }));
    const tablist = screen.getByRole('tablist', { name: 'Sports' });
    expect(tablist.style.getPropertyValue('--sport-accent')).toBe('');
  });

  it('brings the selected sport tab into view horizontally when a deep link lands off-screen', () => {
    const original = Element.prototype.getBoundingClientRect;
    Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
      configurable: true,
      value(this: Element) {
        if (this.getAttribute('role') === 'tablist') {
          return {
            left: 0,
            right: 340,
            top: 0,
            bottom: 44,
            width: 340,
            height: 44,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.textContent?.includes('Hockey')) {
          return {
            left: 396,
            right: 588,
            top: 0,
            bottom: 44,
            width: 192,
            height: 44,
            x: 396,
            y: 0,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          left: 0,
          right: 100,
          top: 0,
          bottom: 44,
          width: 100,
          height: 44,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      },
    });
    try {
      render(
        <TabBar
          label="Sports"
          variant="sport"
          value="hockey"
          options={[
            { value: 'football', label: 'Football' },
            { value: 'soccer', label: 'Soccer' },
            { value: 'hockey', label: 'Hockey' },
          ]}
          onChange={() => undefined}
        />,
      );
      const bar = screen.getByRole('tablist', { name: 'Sports' });
      expect(bar.scrollLeft).toBe(248);
      expect(screen.getByRole('tab', { name: 'Hockey' }).getAttribute('aria-selected')).toBe('true');
    } finally {
      Object.defineProperty(Element.prototype, 'getBoundingClientRect', { configurable: true, value: original });
    }
  });
});
