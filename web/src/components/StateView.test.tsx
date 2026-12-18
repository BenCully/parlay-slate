import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, ButtonLink } from './Button';
import { StateView } from './StateView';

afterEach(() => cleanup());

function pane() {
  return document.querySelector('[data-pane]');
}

describe('StateView', () => {
  it('renders empty kind without an alert role, with an h2 title by default', () => {
    render(<StateView kind="empty" title="Nothing here" body={<p>Body copy.</p>} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Nothing here' })).toBeTruthy();
    expect(screen.getByText('Body copy.')).toBeTruthy();
    expect(pane()?.getAttribute('data-state-kind')).toBe('empty');
    expect(pane()?.getAttribute('role')).toBeNull();
    expect(pane()?.tagName).toBe('SECTION');
  });

  it('renders error kind with alert role', () => {
    render(<StateView kind="error" title="It broke" />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(pane()?.getAttribute('data-state-kind')).toBe('error');
    expect(screen.getByRole('heading', { level: 2, name: 'It broke' })).toBeTruthy();
  });

  it('honours h1 and quiet p headings', () => {
    const view = render(<StateView kind="empty" title="Big title" heading="h1" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Big title' })).toBeTruthy();
    view.rerender(<StateView kind="empty" title="Quiet title" heading="p" />);
    expect(screen.queryByRole('heading', { name: 'Quiet title' })).toBeNull();
    expect(screen.getByText('Quiet title')).toBeTruthy();
  });

  it('renders body and children together in the copy block', () => {
    render(
      <StateView kind="empty" title="Titled" body="String body.">
        <p>Child copy.</p>
      </StateView>,
    );
    expect(screen.getByText('String body.')).toBeTruthy();
    expect(screen.getByText('Child copy.')).toBeTruthy();
    const copy = screen.getByText('Child copy.').parentElement;
    expect(copy?.textContent).toContain('String body.');
  });

  it('renders primary and secondary actions and wires clicks', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <MemoryRouter>
        <StateView
          kind="error"
          title="Failed"
          action={
            <Button variant="ghost" onClick={onRetry}>
              Try again
            </Button>
          }
          secondaryAction={
            <ButtonLink to="/runs" variant="ghost">
              All runs
            </ButtonLink>
          }
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'All runs' }).getAttribute('href')).toBe('/runs');
  });

  it('shows the icon slot only when an icon is given', () => {
    const view = render(<StateView kind="empty" title="Plain" />);
    expect(screen.getByText('Plain').parentElement?.querySelector('svg, span')).toBeNull();
    view.rerender(<StateView kind="empty" title="Plain" icon={<span data-testid="icon-slot">★</span>} />);
    expect(screen.getByTestId('icon-slot')).toBeTruthy();
  });
});

describe('StateView empty kind', () => {
  it('keeps its title, heading, children, and action', () => {
    render(
      <MemoryRouter>
        <StateView
          kind="empty"
          title="No slate saved yet"
          heading="h1"
          action={<ButtonLink to="/runs/new">New run</ButtonLink>}
        >
          <p>Reading this page does not call a book.</p>
        </StateView>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'No slate saved yet' })).toBeTruthy();
    expect(screen.getByText('Reading this page does not call a book.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'New run' }).getAttribute('href')).toBe('/runs/new');
    expect(pane()?.getAttribute('data-state-kind')).toBe('empty');
  });

  it('renders a quiet title for heading p with no copy block when childless', () => {
    render(<StateView kind="empty" title="Nothing matches" heading="p" />);
    expect(screen.queryByRole('heading', { name: 'Nothing matches' })).toBeNull();
    expect(screen.getByText('Nothing matches')).toBeTruthy();
  });
});

describe('StateView error preset', () => {
  it('renders the label as quiet text with a Try again ghost button in an alert', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<StateView kind="error" heading="p" title="Saved runs could not be read." onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Saved runs could not be read.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Saved runs could not be read.' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(pane()?.getAttribute('data-state-kind')).toBe('error');
  });
});
