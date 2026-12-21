import { expect, type Page } from '@playwright/test';

/**
 * Titles stay while FieldMark is in the well, so the heading is not proof of
 * load. Wait until the field is gone, then snap enter fades (staggerIn and
 * the field-fade view transition use opacity) so axe does not grade a
 * mid-animation composite.
 */
export async function waitUntilLoaded(page: Page, heading: string | RegExp) {
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await expect(page.locator('[data-field-mark]')).toHaveCount(0);
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      try {
        animation.finish();
      } catch {
        // Infinite animations (the title line) throw InvalidStateError.
      }
    }
  });
}
