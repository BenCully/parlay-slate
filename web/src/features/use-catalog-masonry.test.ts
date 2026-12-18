import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameCoalescer, masonrySpan } from './use-catalog-masonry';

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
