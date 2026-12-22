import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameCoalescer, masonrySpan, useCatalogMasonry } from './use-catalog-masonry';

describe('masonrySpan', () => {
  it('rounds a card up to the next row, counting the gap', () => {
    expect(masonrySpan(164, 2, 10)).toBe(15);
    expect(masonrySpan(0, 2, 10)).toBe(1);
    expect(masonrySpan(20, 0, 0)).toBe(1);
  });
});

describe('frameCoalescer (M2)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('runs one pass per frame no matter how many schedules arrive', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    let passes = 0;
    const { schedule } = frameCoalescer(() => {
      passes++;
    });
    schedule();
    schedule();
    schedule();
    expect(frames.length).toBe(1);
    frames[0]?.(0);
    expect(passes).toBe(1);
    schedule();
    expect(frames.length).toBe(2);
  });

  it('cancels a pending pass', () => {
    const frames: FrameRequestCallback[] = [];
    const caf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', caf);
    const { schedule, cancel } = frameCoalescer(() => {});
    schedule();
    cancel();
    expect(caf).toHaveBeenCalledWith(1);
  });

  it('places the cards when the grid mounts after the count is already known', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      display: 'grid',
      gridAutoRows: '2px',
      rowGap: '10px',
    } as CSSStyleDeclaration);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 164,
      width: 0,
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    });

    function Host({ show }: { show: boolean }) {
      const ref = useCatalogMasonry(2);
      if (!show) return createElement('p', null, 'waiting');
      return createElement(
        'div',
        { ref },
        createElement('article', { 'data-testid': 'card' }, 'One'),
        createElement('article', null, 'Two'),
      );
    }

    const view = render(createElement(Host, { show: false }));
    view.rerender(createElement(Host, { show: true }));
    expect(screen.getByTestId('card').style.gridRowEnd).toBe('span 15');
    cleanup();
    vi.restoreAllMocks();
  });

  it('places synchronously when requestAnimationFrame is missing', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    let passes = 0;
    const { schedule } = frameCoalescer(() => {
      passes++;
    });
    schedule();
    expect(passes).toBe(1);
  });
});
