import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('open a sport card and follow a failure tag into Review', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/analytics');
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Parlays' })).toBeVisible();
  await page
    .getByRole('link', { name: /Football/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Football' })).toBeVisible();
  await page.getByRole('link', { name: 'Review these runs' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
  await expect(page).toHaveURL(/tag=/);
  const wide = await new AxeBuilder({ page }).analyze();
  expect(
    wide.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id),
  ).toEqual([]);

  // RESP-01: the sport page must not overflow horizontally at phone widths.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/analytics/football');
  await expect(page.getByRole('heading', { level: 1, name: 'Football' })).toBeVisible();
  // Measure only after the calibration tables (the widest content) render.
  await expect(page.getByText('Loading calibration.')).toHaveCount(0);
  const overflow390 = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(overflow390.scroll).toBeLessThanOrEqual(overflow390.client + 1);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/analytics');
  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);
  await page.goto('/analytics/football');
  await expect(page.getByRole('heading', { level: 1, name: 'Football' })).toBeVisible();
  await expect(page.getByText('Loading calibration.')).toHaveCount(0);
  const overflow320 = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(overflow320.scroll).toBeLessThanOrEqual(overflow320.client + 1);
  const drill = await new AxeBuilder({ page }).analyze();
  expect(
    drill.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id),
  ).toEqual([]);
});
