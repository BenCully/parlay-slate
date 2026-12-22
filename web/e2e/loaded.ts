import { expect, type Page } from '@playwright/test';

/**
 * Titles stay while FieldMark is in the well, so the heading is not proof of
 * load. Wait until the field is gone, then let finite enter fades (staggerIn)
 * settle so axe does not grade a mid-animation composite. View-transition
 * pseudos and infinite animations (the title line) are left alone.
 */
export async function waitUntilLoaded(page: Page, heading: string | RegExp) {
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  // Two frames lets the route chunk mount a field before we assert it is gone.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  await expect(page.locator('[data-field-mark]')).toHaveCount(0);
  await page.evaluate(async () => {
    const pending: Promise<void>[] = [];
    for (const animation of document.getAnimations()) {
      const effect = animation.effect;
      const pseudo = effect && 'pseudoElement' in effect ? effect.pseudoElement : null;
      if (typeof pseudo === 'string' && pseudo.includes('view-transition')) continue;
      if (!(animation instanceof CSSAnimation)) continue;
      const iterations = effect?.getTiming().iterations;
      if (typeof iterations === 'number' && !Number.isFinite(iterations)) continue;
      pending.push(
        animation.finished.then(
          () => undefined,
          () => undefined,
        ),
      );
    }
    await Promise.race([
      Promise.all(pending),
      new Promise<void>((resolve) => {
        setTimeout(resolve, 2000);
      }),
    ]);
  });
}
