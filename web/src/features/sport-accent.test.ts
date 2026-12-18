import { describe, expect, it } from 'vitest';
import { PANEL, SPORT_ACCENT } from './sport-accent';

function channel(hex: string, shift: number) {
  const value = (parseInt(hex.slice(1), 16) >> shift) & 255;
  const unit = value / 255;
  return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
}

function contrast(hex: string, background: string) {
  const luminance = (color: string) =>
    0.2126 * channel(color, 16) + 0.7152 * channel(color, 8) + 0.0722 * channel(color, 0);
  const left = luminance(hex);
  const right = luminance(background);
  const lighter = Math.max(left, right);
  const darker = Math.min(left, right);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Worst-case rendered fill behind text (A11Y-02 re-pin): --glass-fill
 * rgba(18,26,36,0.62) composited over the mint room gradient
 * (rgba(114,230,186,0.26) over --room-base top #141c26). Reduced-motion and
 * Pause hover no longer whiten the fill (tokens.css), so full-motion glass
 * is the worst case a reader sees. Composite ≈ #1c2f33.
 */
function glassOverRoomBase(): string {
  const over = (fg: [number, number, number], alpha: number, bg: [number, number, number]) =>
    fg.map((f, i) => Math.round(alpha * f + (1 - alpha) * (bg[i] ?? 0)));
  const mint = over([114, 230, 186], 0.26, [20, 28, 38]);
  const glass = over([18, 26, 36], 0.62, mint as [number, number, number]);
  return `#${glass.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

describe('Sport accents', () => {
  it('has exactly the six sport ids as keys', () => {
    expect(Object.keys(SPORT_ACCENT).sort()).toEqual(['baseball', 'basketball', 'f1', 'football', 'hockey', 'soccer']);
  });

  it('keeps --faint at least 4.5:1 on the rendered mint glass composite', () => {
    expect(contrast('#93a5ba', glassOverRoomBase())).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps every accent at least 4.5:1 on the panel and on the rendered composite', () => {
    const worstGlass = glassOverRoomBase();
    for (const color of Object.values(SPORT_ACCENT)) {
      expect(contrast(color, PANEL)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color, worstGlass)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
