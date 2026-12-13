import { describe, expect, it } from 'vitest';
import { PANEL, SPORT_ACCENT } from './sport-accent';

function channel(hex: string, shift: number) {
  const value = parseInt(hex.slice(1), 16) >> shift & 255;
  const unit = value / 255;
  return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
}

function contrast(hex: string, background: string) {
  const luminance = (color: string) => 0.2126 * channel(color, 16) + 0.7152 * channel(color, 8) + 0.0722 * channel(color, 0);
  const left = luminance(hex);
  const right = luminance(background);
  const lighter = Math.max(left, right);
  const darker = Math.min(left, right);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Sport accents', () => {
  it('keeps every accent at least 3:1 on the panel', () => {
    for (const color of Object.values(SPORT_ACCENT)) {
      expect(contrast(color, PANEL)).toBeGreaterThanOrEqual(3);
    }
  });
});
