// The loading field's freeze rules are pure CSS keyed off :root attributes
// (data-paused, data-motion) and the prefers-reduced-motion media query. jsdom
// never computes those rules, so the unit test could only ever pass vacuously.
// This spec holds the report query pending with a gated route so the field stays
// on screen, then checks what a real browser actually computes under each motion
// setting: the crest runs, and both Pause and reduced motion freeze it.
import { expect, type Page, test } from '@playwright/test';

/** Hold the report query pending so the field stays on screen for the assertions. */
async function holdReport(page: Page) {
  await page.route('**/api/v1/user-analytics*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 30_000));
    await route.continue();
  });
}

async function firstDot(page: Page) {
  await expect(page.locator('[data-field-mark]')).toBeVisible();
  // data-dot is the wrapping <g>; the mint circle on it runs crest.
  return page.locator('[data-field-mark] [data-dot] circle').first();
}

test('the loading field wave runs under normal motion', async ({ page }) => {
  // Pin the media query so a host with Reduce motion on still exercises the wave.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await holdReport(page);
  await page.goto('/user-analytics');
  const dot = await firstDot(page);
  // CSS modules hash the keyframe names (`_crest_…`); match the local name.
  await expect(dot).toHaveCSS('animation-name', /crest/);
  const cloud = page.locator('[data-field-mark] svg > g').first();
  await expect(cloud).toHaveCSS('animation-name', /drift/);
});

test('the OS reduced-motion setting freezes the field wave', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await holdReport(page);
  await page.goto('/user-analytics');
  const dot = await firstDot(page);
  await expect(dot).toHaveCSS('animation-name', 'none');
  await expect(page.locator('[data-field-mark] svg > g').first()).toHaveCSS('animation-name', 'none');
});

test('the Settings Pause toggle freezes the field wave', async ({ page }) => {
  await holdReport(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Pause motion highlights' }).click();
  await expect(page.getByRole('button', { name: 'Resume motion highlights' })).toBeVisible();
  // Pause is in-memory for this visit, so stay in the same document.
  await page.getByRole('link', { name: 'User analytics' }).click();
  const dot = await firstDot(page);
  await expect(dot).toHaveCSS('animation-name', 'none');
  await expect(page.locator('[data-field-mark] svg > g').first()).toHaveCSS('animation-name', 'none');
});
