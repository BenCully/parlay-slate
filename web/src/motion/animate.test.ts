import { describe, expect, it } from 'vitest';
import { EASE_IN, EASE_OUT, MOTION, cancelMotion, fadeOut, fadeRise, motionMs, staggerIn } from './animate';

type RecordedCall = {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
};

type FakeAnimation = {
  cancelled: boolean;
  cancel: () => void;
};

// jsdom does not implement Element.animate. This records the keyframes the helper asked for.
function installAnimate(el: HTMLElement) {
  const calls: RecordedCall[] = [];
  const animations: FakeAnimation[] = [];
  Object.defineProperty(el, 'animate', {
    configurable: true,
    value: (keyframes: Keyframe[] | PropertyIndexedKeyframes, options?: number | KeyframeAnimationOptions) => {
      const animation: FakeAnimation = {
        cancelled: false,
        cancel() {
          animation.cancelled = true;
        },
      };
      calls.push({
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: typeof options === 'number' ? { duration: options } : { ...options },
      });
      animations.push(animation);
      return animation as unknown as Animation;
    },
  });
  Object.defineProperty(el, 'getAnimations', {
    configurable: true,
    value: () => animations.filter((animation) => !animation.cancelled),
  });
  return { calls, animations };
}

function withoutAnimate() {
  const el = document.createElement('div');
  Object.defineProperty(el, 'animate', { configurable: true, value: undefined });
  return el;
}

function framesHaveTransform(frames: Keyframe[]) {
  return frames.some((frame) => Object.prototype.hasOwnProperty.call(frame, 'transform'));
}

describe('motion timing', () => {
  it('uses the plan ease curves and caps reduced durations at 120ms', () => {
    expect(EASE_OUT).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
    expect(EASE_IN).toBe('cubic-bezier(0.55, 0, 1, 0.45)');
    expect(motionMs(MOTION.enter, 'full')).toBe(MOTION.enter);
    expect(motionMs(MOTION.enter, 'reduced')).toBe(120);
    expect(motionMs(MOTION.press, 'reduced')).toBe(MOTION.press);
    expect(motionMs(120, 'reduced')).toBe(120);
  });
});

describe('fadeRise and fadeOut', () => {
  it('returns null when Element.animate is missing', () => {
    const el = withoutAnimate();
    expect(typeof el.animate).not.toBe('function');
    expect(fadeRise(el, 'full')).toBeNull();
    expect(fadeRise(el, 'reduced', 40)).toBeNull();
    expect(fadeOut(el, 'full')).toBeNull();
    expect(fadeOut(el, 'reduced')).toBeNull();
  });

  it('returns null and creates no animation when paused', () => {
    const el = document.createElement('div');
    const tracked = installAnimate(el);
    expect(fadeRise(el, 'full', 40, true)).toBeNull();
    expect(fadeRise(el, 'reduced', 40, true)).toBeNull();
    expect(fadeOut(el, 'full', true)).toBeNull();
    expect(fadeOut(el, 'reduced', true)).toBeNull();
    expect(tracked.calls).toHaveLength(0);
    expect(tracked.animations).toHaveLength(0);
  });

  it('rises 8px in full mode and fades opacity only in reduced mode', () => {
    const full = document.createElement('div');
    const fullTrack = installAnimate(full);
    const fullAnimation = fadeRise(full, 'full', 40);
    expect(fullAnimation).toBe(fullTrack.animations[0]);
    expect(fullTrack.calls).toHaveLength(1);
    expect(fullTrack.calls[0]?.keyframes).toEqual([
      { opacity: 0, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ]);
    expect(fullTrack.calls[0]?.options).toMatchObject({
      duration: MOTION.enter,
      delay: 40,
      easing: EASE_OUT,
      fill: 'backwards',
    });

    const reduced = document.createElement('div');
    const reducedTrack = installAnimate(reduced);
    expect(fadeRise(reduced, 'reduced', 40)).toBe(reducedTrack.animations[0]);
    expect(reducedTrack.calls[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(framesHaveTransform(reducedTrack.calls[0]?.keyframes ?? [])).toBe(false);
    expect(reducedTrack.calls[0]?.options).toMatchObject({
      duration: motionMs(160, 'reduced'),
      easing: 'linear',
      fill: 'backwards',
    });
    expect(reducedTrack.calls[0]?.options.delay).toBeUndefined();
  });

  it('fades out without a transform in both modes', () => {
    const full = document.createElement('div');
    const fullTrack = installAnimate(full);
    expect(fadeOut(full, 'full')).not.toBeNull();
    expect(fullTrack.calls[0]?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(framesHaveTransform(fullTrack.calls[0]?.keyframes ?? [])).toBe(false);
    expect(fullTrack.calls[0]?.options).toMatchObject({
      duration: MOTION.exit,
      easing: EASE_IN,
      fill: 'both',
    });

    const reduced = document.createElement('div');
    const reducedTrack = installAnimate(reduced);
    expect(fadeOut(reduced, 'reduced')).not.toBeNull();
    expect(reducedTrack.calls[0]?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(framesHaveTransform(reducedTrack.calls[0]?.keyframes ?? [])).toBe(false);
    expect(reducedTrack.calls[0]?.options).toMatchObject({
      duration: 80,
      easing: 'linear',
      fill: 'both',
    });
  });

  it('cancels an in-flight animation before the next fade', () => {
    const el = document.createElement('div');
    const tracked = installAnimate(el);
    const first = fadeRise(el, 'full');
    const second = fadeOut(el, 'reduced');
    expect(first).toBe(tracked.animations[0]);
    expect(tracked.animations[0]?.cancelled).toBe(true);
    expect(second).toBe(tracked.animations[1]);
    expect(tracked.calls[1]?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
  });

  it('still fades when getAnimations is missing', () => {
    const el = document.createElement('div');
    const tracked = installAnimate(el);
    Object.defineProperty(el, 'getAnimations', { configurable: true, value: undefined });
    expect(fadeRise(el, 'full')).not.toBeNull();
    expect(tracked.calls).toHaveLength(1);
    expect(() => cancelMotion(el)).not.toThrow();
  });
});

describe('staggerIn', () => {
  it('animates at most the first 8 elements and does not delay reduced fades', () => {
    const fullElements = Array.from({ length: 10 }, () => document.createElement('div'));
    const fullTracks = fullElements.map((el) => installAnimate(el));
    staggerIn(fullElements, 'full');
    expect(fullTracks.map((track) => track.calls.length)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
    fullTracks.slice(0, MOTION.staggerCap).forEach((track, index) => {
      expect(track.calls[0]?.options.delay).toBe(index * MOTION.stagger);
      expect(track.calls[0]?.keyframes).toEqual([
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ]);
    });
    const last = fullTracks[7]?.calls[0]?.options;
    expect(Number(last?.delay) + Number(last?.duration)).toBeLessThan(400);

    const reducedElements = Array.from({ length: 9 }, () => document.createElement('div'));
    const reducedTracks = reducedElements.map((el) => installAnimate(el));
    staggerIn(reducedElements, 'reduced');
    expect(reducedTracks.map((track) => track.calls.length)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0]);
    for (const track of reducedTracks.slice(0, MOTION.staggerCap)) {
      expect(track.calls[0]?.options.delay).toBeUndefined();
      expect(framesHaveTransform(track.calls[0]?.keyframes ?? [])).toBe(false);
    }
  });

  it('animates a short list without throwing when animate is missing', () => {
    const elements = [withoutAnimate(), withoutAnimate(), withoutAnimate()];
    expect(() => staggerIn(elements, 'full')).not.toThrow();
    expect(() => staggerIn([], 'reduced')).not.toThrow();
  });

  it('creates no animations when paused', () => {
    const fullElements = Array.from({ length: 10 }, () => document.createElement('div'));
    const fullTracks = fullElements.map((el) => installAnimate(el));
    staggerIn(fullElements, 'full', true);
    expect(fullTracks.map((track) => track.calls.length)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(fullTracks.flatMap((track) => track.animations)).toHaveLength(0);

    const reducedElements = Array.from({ length: 3 }, () => document.createElement('div'));
    const reducedTracks = reducedElements.map((el) => installAnimate(el));
    staggerIn(reducedElements, 'reduced', true);
    expect(reducedTracks.map((track) => track.calls.length)).toEqual([0, 0, 0]);
  });
});

describe('cancelMotion', () => {
  it('cancels current animations and ignores an element with no getAnimations', () => {
    const el = document.createElement('div');
    const animations: FakeAnimation[] = [
      {
        cancelled: false,
        cancel() {
          this.cancelled = true;
        },
      },
      {
        cancelled: false,
        cancel() {
          this.cancelled = true;
        },
      },
    ];
    Object.defineProperty(el, 'getAnimations', { configurable: true, value: () => animations });
    cancelMotion(el);
    expect(animations.map((animation) => animation.cancelled)).toEqual([true, true]);

    const bare = document.createElement('div');
    Object.defineProperty(bare, 'getAnimations', { configurable: true, value: undefined });
    expect(() => cancelMotion(bare)).not.toThrow();
  });
});
