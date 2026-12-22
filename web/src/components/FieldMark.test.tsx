import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FieldMark, FieldSwap } from './FieldMark';
import { Skeleton } from './Skeleton';

afterEach(() => cleanup());

describe('FieldMark', () => {
  it('keeps the busy sentence and draws twenty dots in a 168 by 64 field', () => {
    const { container } = render(<FieldMark label="Loading diagnostics." />);
    expect(screen.getByText('Loading diagnostics.')).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(container.querySelectorAll('[data-dot]')).toHaveLength(20);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 168 64');
    expect(container.querySelector('[data-field-mark="default"]')).toBeTruthy();
  });

  it('shrinks the breakdown field to 48px', () => {
    const { container } = render(<FieldMark label="Loading breakdown." size="compact" />);
    expect(container.querySelector('[data-field-mark="compact"]')).toBeTruthy();
    expect(
      container.querySelector('svg')?.className.baseVal ?? container.querySelector('svg')?.getAttribute('class'),
    ).toContain('compact');
  });

  it('lets Skeleton keep the existing screen-reader sentences', () => {
    render(<Skeleton variant="form" label="Loading diagnostics." />);
    expect(screen.getByText('Loading diagnostics.')).toBeTruthy();
  });

  it('swaps the field for the ready block in one slot', () => {
    const view = render(
      <FieldSwap pending label="Loading history.">
        <p>Ready catalog</p>
      </FieldSwap>,
    );
    expect(screen.getByText('Loading history.')).toBeTruthy();
    expect(screen.queryByText('Ready catalog')).toBeNull();
    view.rerender(
      <FieldSwap pending={false} label="Loading history.">
        <p>Ready catalog</p>
      </FieldSwap>,
    );
    expect(screen.getByText('Ready catalog')).toBeTruthy();
    expect(screen.queryByText('Loading history.')).toBeNull();
  });
});
