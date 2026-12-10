import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyButton } from './CopyButton';

afterEach(() => cleanup());

describe('CopyButton', () => {
  it('shows Copied after a successful copy and refuses a Pass slip', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<CopyButton text="Take Seahawks -6.5" label="Copy slip" />);
    await user.click(screen.getByRole('button', { name: 'Copy slip' }));
    expect(writeText).toHaveBeenCalledWith('Take Seahawks -6.5');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    const visible = screen.getAllByText('Copied').filter((node) => !node.hasAttribute('aria-live'));
    expect(visible).toHaveLength(1);
    expect(screen.getByText('Copied', { selector: '[aria-live]' })).toBeTruthy();
    cleanup();
    render(<CopyButton text="Pass" label="Copy slip" />);
    const blocked = screen.getByRole('button', { name: 'No slip to copy' });
    expect(blocked.hasAttribute('disabled')).toBe(true);
  });
});
