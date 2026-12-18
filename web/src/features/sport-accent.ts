import type { SportId } from './sport-id';

/** Non-text accents. Each is ≥4.5:1 on panel and worst-case reduced-hover glass (sport-accent.test.ts pins both). */
export const SPORT_ACCENT: Record<SportId, string> = {
  football: '#d98b5f',
  soccer: '#4fbf86',
  hockey: '#78bfff',
  basketball: '#f0924f',
  baseball: '#f07a7a',
  f1: '#c9d2dd',
};

export const PANEL = '#151d26';
