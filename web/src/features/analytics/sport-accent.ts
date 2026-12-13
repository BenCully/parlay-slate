import type { SportId } from '../sport-id';

/** Non-text accents. Each is at least 3:1 against --panel #151d26. */
export const SPORT_ACCENT: Record<SportId, string> = {
  football: '#d98b5f',
  soccer: '#4fbf86',
  hockey: '#78bfff',
  basketball: '#f0924f',
  baseball: '#f07a7a',
  f1: '#c9d2dd',
};

export const PANEL = '#151d26';
