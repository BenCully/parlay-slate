import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

async function expectNoScroll(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);
}

async function serious(page: import('@playwright/test').Page) {
  const result = await new AxeBuilder({ page }).analyze();
  const blocked = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical');
  expect(blocked.map((item) => item.id)).toEqual([]);
}

test('grade a run, write a lesson, and keep the phone layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/review');
  await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
  await page.getByRole('link', { name: 'Open review' }).first().click();
  await page.getByRole('button', { name: 'Fetch outcomes' }).click();
  await expect(page.getByRole('status')).toContainText(/Settled \d+ legs/);
  const pick = page.locator('tr, article').filter({ hasText: 'Coastal Ravens' }).first();
  await pick.getByRole('button', { name: /Set result/ }).click();
  await page.getByRole('radio', { name: 'Loss' }).check();
  await page.getByLabel('Note, required').fill('The final score went the other way.');
  await page.getByRole('button', { name: 'Save result' }).click();
  await page.getByRole('tab', { name: 'Parlays' }).click();
  await expect(page.getByText('Loss').first()).toBeVisible();
  await page.getByRole('button', { name: 'Generate critique' }).click();
  await expect(page.getByText('Template critique is ready.')).toBeVisible();
  await page.getByRole('button', { name: 'Track as lesson' }).first().click();
  await expect(page.getByText('Tracked as a lesson.')).toBeVisible();
  await page.getByRole('link', { name: 'Review', exact: true }).click();
  await page.getByRole('tab', { name: 'Playbook' }).click();
  await expect(page.getByRole('heading', { name: 'Playbook' })).toBeVisible();
  await serious(page);

  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/review');
    await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
    await expectNoScroll(page);
    if (width === 320) await serious(page);
  }
});

test('the review leg table fits desktop widths and shows the Actions column', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/review');
  await page
    .locator('article')
    .filter({ hasText: /Partial|Graded/ })
    .getByRole('link', { name: 'Open review' })
    .first()
    .click();
  await expect(page).toHaveURL(/\/review\/runs\/run_/);
  await expect(page.getByRole('button', { name: 'Fetch outcomes' })).toBeVisible();
  const metrics = await page.evaluate(() => {
    const table = document.querySelector('table');
    const wrap = table?.parentElement;
    const actionsCell = table?.querySelector('tbody td[data-label="Actions"]');
    if (!table || !wrap || !actionsCell) return null;
    const wrapRect = wrap.getBoundingClientRect();
    const cellRect = actionsCell.getBoundingClientRect();
    return {
      wrapClient: wrap.clientWidth,
      wrapScroll: wrap.scrollWidth,
      wrapLeft: wrapRect.left,
      wrapRight: wrapRect.right,
      cellLeft: cellRect.left,
      cellRight: cellRect.right,
    };
  });
  expect(metrics).toBeTruthy();
  expect(metrics!.wrapScroll, 'no horizontal clipping').toBeLessThanOrEqual(metrics!.wrapClient + 1);
  expect(metrics!.cellLeft, 'Actions column starts inside the wrapper').toBeGreaterThanOrEqual(metrics!.wrapLeft - 1);
  expect(metrics!.cellRight, 'Actions column ends inside the wrapper').toBeLessThanOrEqual(metrics!.wrapRight + 1);
  await expect(page.getByRole('button', { name: 'Set result' }).first()).toBeVisible();
});

test('the override dialog is keyboard only', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/review');
  await page
    .locator('article')
    .filter({ hasText: /Partial|Graded/ })
    .getByRole('link', { name: 'Open review' })
    .click();
  const pick = page.locator('tr').filter({ hasText: 'Coastal Ravens' });
  await pick.getByRole('button', { name: 'Set result' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('radio', { name: 'Loss' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Push' })).toBeChecked();
  await page.getByLabel('Note, required').focus();
  await page.keyboard.type('Keyboard note for the override.');
  await page.getByRole('button', { name: 'Save result' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('reduced motion still shows the review', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/review');
  await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
  await expectNoScroll(page);
});
