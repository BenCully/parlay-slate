import type { ResolvedMotion } from './preferences';

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const EASE_IN = 'cubic-bezier(0.55, 0, 1, 0.45)';

/**
 * JS-only durations, in milliseconds. CSS durations live in tokens.css
 * (--dur-enter 240ms wins for enters, DS-09); reduced mode never uses the
 * spatial values.
 */
export const MOTION = {
  enter: 240,
  exit: 160,
  stagger: 20,
  staggerCap: 8,
} as const;

export function motionMs(fullMs: number, resolved: ResolvedMotion) {
  if (resolved === 'reduced') return Math.min(120, fullMs);
  return fullMs;
}

export function cancelMotion(el: Element) {
  if (typeof el.getAnimations !== 'function') return;
  for (const animation of el.getAnimations()) animation.cancel();
}

function canAnimate(el: Element): el is HTMLElement {
  return el instanceof HTMLElement && typeof el.animate === 'function';
}

/** Enter. Full motion rises 8px. Reduced motion is opacity only. */
export function fadeRise(el: Element, resolved: ResolvedMotion, delayMs = 0, paused = false): Animation | null {
  if (paused) return null;
  if (!canAnimate(el)) return null;
  cancelMotion(el);
  if (resolved === 'reduced') {
    return el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: motionMs(160, resolved),
      easing: 'linear',
      fill: 'backwards',
    });
  }
  return el.animate(
    [
      { opacity: 0, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: MOTION.enter, delay: delayMs, easing: EASE_OUT, fill: 'backwards' },
  );
}

/** Exit. Faster than enter. Reduced motion is a short fade with no movement. */
export function fadeOut(el: Element, resolved: ResolvedMotion, paused = false): Animation | null {
  if (paused) return null;
  if (!canAnimate(el)) return null;
  cancelMotion(el);
  return el.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: resolved === 'reduced' ? 80 : MOTION.exit,
    easing: resolved === 'reduced' ? 'linear' : EASE_IN,
    fill: 'both',
  });
}

/** First visible rows only. Later rows appear immediately. Total stagger stays under 400ms. */
export function staggerIn(elements: readonly Element[], resolved: ResolvedMotion, paused = false) {
  if (paused) return;
  const count = Math.min(MOTION.staggerCap, elements.length);
  for (let index = 0; index < count; index += 1) {
    const el = elements[index];
    if (!el) continue;
    fadeRise(el, resolved, resolved === 'reduced' ? 0 : index * MOTION.stagger);
  }
}
