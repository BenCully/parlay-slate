import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindSheen, edgePoint, rimAngle, sheenTravelAllowed } from './sheen';

describe('pointer sheen', () => {
  it('travels when motion is full', () => {
    expect(sheenTravelAllowed({ motion: 'full', paused: 'off' }, true)).toBe(true);
  });

  it('stays put for reduced motion, pause, and the system reduce preference', () => {
    expect(sheenTravelAllowed({ motion: 'reduced', paused: 'off' }, false)).toBe(false);
    expect(sheenTravelAllowed({ motion: 'full', paused: 'on' }, false)).toBe(false);
    expect(sheenTravelAllowed({ motion: 'system', paused: 'off' }, true)).toBe(false);
  });

  it('points the rim at the pointer and lands it on the near edge', () => {
    expect(rimAngle(40, 0)).toBeCloseTo(90);
    expect(rimAngle(0, -30)).toBeCloseTo(0);
    expect(rimAngle(0, 30)).toBeCloseTo(180);
    expect(rimAngle(-40, 0)).toBeCloseTo(-90);
    const right = edgePoint(120, 48, 30, 4);
    expect(right.x).toBeCloseTo(120);
    expect(right.y).toBeGreaterThan(0);
    expect(right.y).toBeLessThan(48);
    expect(edgePoint(80, 40, 0, 0)).toEqual({ x: 40, y: 0 });
  });
});

describe('bindSheen frame coalescing (M1)', () => {
  const root = document.documentElement;

  afterEach(() => {
    vi.unstubAllGlobals();
    root.dataset.motion = '';
    root.dataset.paused = '';
    document.body.replaceChildren();
  });

  function glassCard() {
    const el = document.createElement('div');
    el.setAttribute('data-glass', '');
    el.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 100, bottom: 50, width: 100, height: 50, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    document.body.append(el);
    return el;
  }

  function move(el: Element, x: number, y: number) {
    el.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
  }

  function stubFrames() {
    const frames: FrameRequestCallback[] = [];
    const raf = vi.fn((cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    return { frames, raf };
  }

  it('paints at most once per frame and the newest pointer position wins', () => {
    root.dataset.motion = 'full';
    root.dataset.paused = 'off';
    const { frames, raf } = stubFrames();
    const el = glassCard();
    const unbind = bindSheen(document);

    move(el, 60, 30);
    move(el, 70, 40);
    expect(raf).toHaveBeenCalledTimes(1);

    frames[0]?.(0);
    // Newest position: dx 20, dy 15 on a 100x50 card lands on the right edge.
    expect(parseFloat(el.style.getPropertyValue('--ex'))).toBeCloseTo(83.33, 1);
    expect(parseFloat(el.style.getPropertyValue('--ey'))).toBeCloseTo(50, 1);
    expect(parseFloat(el.style.getPropertyValue('--rim'))).toBeCloseTo(126.87, 1);
    unbind();
  });

  it('schedules nothing while paused', () => {
    root.dataset.motion = 'full';
    root.dataset.paused = 'on';
    const { raf } = stubFrames();
    const el = glassCard();
    const unbind = bindSheen(document);
    move(el, 60, 30);
    expect(raf).not.toHaveBeenCalled();
    unbind();
  });

  it('parks a frame that was already scheduled when Pause turned on', () => {
    root.dataset.motion = 'full';
    root.dataset.paused = 'off';
    const { frames } = stubFrames();
    const el = glassCard();
    const unbind = bindSheen(document);
    move(el, 60, 30);
    root.dataset.paused = 'on';
    frames[0]?.(0);
    expect(el.style.getPropertyValue('--ex')).toBe('');
    unbind();
  });

  it('cancels a pending frame on unbind', () => {
    root.dataset.motion = 'full';
    root.dataset.paused = 'off';
    const { raf } = stubFrames();
    const caf = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', caf);
    const el = glassCard();
    const unbind = bindSheen(document);
    move(el, 60, 30);
    expect(raf).toHaveBeenCalledTimes(1);
    unbind();
    expect(caf).toHaveBeenCalledWith(1);
  });
});
