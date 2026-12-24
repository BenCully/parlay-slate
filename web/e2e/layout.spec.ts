import { expect, test } from '@playwright/test';

const RUN = '/runs/run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0';

test('three widths hold the board, the dialog, and the phone bar', async ({ page }) => {
  for (const [width, height] of [
    [390, 844],
    [750, 340],
    [820, 1100],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(RUN);
    await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
    const overflow = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(overflow.scroll, `at ${width}x${height}`).toBeLessThanOrEqual(overflow.client);
  }

  // Phone: the dialog is a sheet wider than 90 percent of the viewport, and the six
  // destinations sit inside the viewport.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(RUN);
  await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
  const rail = page.getByRole('navigation', { name: 'Primary' });
  const closed = await rail.boundingBox();
  expect(closed && closed.height <= 64, 'compact phone header').toBeTruthy();
  const menuButton = page.getByRole('button', { name: 'Menu' });
  const menuBox = await menuButton.boundingBox();
  expect(menuBox && menuBox.height >= 44, 'Menu button at least 44px').toBeTruthy();
  const chevron = menuButton.locator('> span').first();
  const transitionDuration = await chevron.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(transitionDuration, 'chevron has no transition').toBe('0s');
  await page.getByRole('button', { name: 'Menu' }).click();
  for (const name of ['Slate', 'Parlays', 'Runs', 'Compare', 'Saved odds', 'Analytics', 'Review', 'Settings']) {
    const link = page.getByRole('link', { name }).first();
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 390 + 1, `${name} inside 390`).toBeTruthy();
  }
  const slateTile = page.getByRole('link', { name: 'Slate' }).first();
  const tileBox = await slateTile.boundingBox();
  expect(tileBox && tileBox.height >= 44, 'first menu tile at least 44px').toBeTruthy();
  const tileIcon = slateTile.locator('svg').first();
  const iconBox = await tileIcon.boundingBox();
  expect(iconBox && iconBox.width > 0, 'menu tile icon visible').toBeTruthy();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: /Coastal Ravens/ }).click();
  const dialog = page.locator('dialog');
  await expect(dialog).toBeVisible();
  const sheet = await dialog.boundingBox();
  expect(sheet && sheet.width > 390 * 0.9).toBeTruthy();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  // Phone: a deep-linked selected sport tab is scrolled into the visible bar.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${RUN}?sport=Hockey`);
  await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
  const tabs = await page.evaluate(() => {
    const bar = document.querySelector('[role="tablist"][aria-label="Sports"]');
    const selected = bar?.querySelector('[role="tab"][aria-selected="true"]');
    if (!bar || !selected) return null;
    const barRect = bar.getBoundingClientRect();
    const tabRect = selected.getBoundingClientRect();
    return {
      barLeft: barRect.left,
      barRight: barRect.right,
      tabLeft: tabRect.left,
      tabRight: tabRect.right,
      selectedLabel: selected.textContent ?? '',
    };
  });
  expect(tabs).toBeTruthy();
  expect(tabs!.selectedLabel).toContain('Hockey');
  expect(tabs!.tabLeft, 'selected tab starts inside the sports bar').toBeGreaterThanOrEqual(tabs!.barLeft - 1);
  expect(tabs!.tabRight, 'selected tab ends inside the sports bar').toBeLessThanOrEqual(tabs!.barRight + 1);

  // Tablet: the dialog is a centered card narrower than the viewport.
  await page.setViewportSize({ width: 820, height: 1100 });
  await page.goto(RUN);
  await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
  await page.getByRole('button', { name: /Coastal Ravens/ }).click();
  await expect(dialog).toBeVisible();
  const card = await dialog.boundingBox();
  expect(card && card.width < 820 && card.width > 0).toBeTruthy();
  const center = card ? card.x + card.width / 2 : 0;
  expect(Math.abs(center - 410)).toBeLessThanOrEqual(2);
});
