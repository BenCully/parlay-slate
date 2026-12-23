import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { setDeveloperMode, useDeveloperMode } from './developer-mode';

function Switch() {
  const [on, setOn] = useDeveloperMode();
  return (
    <input
      type="checkbox"
      role="switch"
      aria-checked={on}
      aria-label="Developer mode"
      checked={on}
      onChange={(event) => setOn(event.target.checked)}
    />
  );
}

afterEach(() => {
  cleanup();
  setDeveloperMode(false);
});

describe('developer mode', () => {
  it('starts off and stays on in this browser after the switch', async () => {
    const user = userEvent.setup();
    const view = render(<Switch />);
    const box = screen.getByRole('switch', { name: 'Developer mode' });
    expect((box as HTMLInputElement).checked).toBe(false);
    await user.click(box);
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(localStorage.getItem('parlay-developer-mode')).toBe('on');
    view.unmount();
    render(<Switch />);
    expect((screen.getByRole('switch', { name: 'Developer mode' }) as HTMLInputElement).checked).toBe(true);
  });
});
