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

/** Worst-case fill behind --faint text: the reduced/paused hover glass from
 * tokens.css (`color-mix(in srgb, var(--glass-fill) 86%, white)`, where
 * --glass-fill is rgba(18,26,36,0.62)) composited over --bg #0b0f14.
 * Color-mix interpolates premultiplied channels, so the mixed alpha is
 * 0.86*0.62 + 0.14 = 0.6732 and the composite over --bg is about #31363d. */
function reducedHoverGlassOnBg(): string {
  const alpha = 0.86 * 0.62 + 0.14;
  const pairs: [number, number][] = [[18, 11], [26, 15], [36, 20]];
  const channels = pairs.map(([glass, bg]) => {
    const mixed = (0.86 * 0.62 * glass + 0.14 * 255) / alpha;
    return Math.round(mixed * alpha + bg * (1 - alpha)).toString(16).padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

describe('Sport accents', () => {
  it('has exactly the six sport ids as keys', () => {
    expect(Object.keys(SPORT_ACCENT).sort()).toEqual([
      'baseball',
      'basketball',
      'f1',
      'football',
      'hockey',
      'soccer',
    ]);
  });

  it('keeps --faint at least 4.5:1 on the worst-case reduced-hover glass', () => {
    expect(contrast('#93a5ba', reducedHoverGlassOnBg())).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps every accent at least 4.5:1 on the panel and on the worst-case glass', () => {
    const worstGlass = reducedHoverGlassOnBg();
    for (const color of Object.values(SPORT_ACCENT)) {
      expect(contrast(color, PANEL)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color, worstGlass)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
