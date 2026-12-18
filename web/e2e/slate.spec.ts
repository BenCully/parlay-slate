import { expect, test } from '@playwright/test';

const RUN = '/runs/run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0';

test('walk a structured slate, and post nothing', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') posts.push(request.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(RUN);
  await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
  await expect(page.getByText('Take', { exact: true }).first()).toBeVisible();
  await expect(page).toHaveTitle('Run e0e2e0 · Parlay Slate');
  await expect(page.getByRole('link', { name: 'All runs' })).toBeVisible();

  // Switch sport to Soccer, then back to Football and the other league.
  await page.getByRole('tab', { name: 'Soccer' }).click();
  await expect(page.getByRole('button', { name: /Arsenal/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Football' }).click();
  await page.getByRole('tab', { name: 'NCAA' }).click();
  await expect(page.getByRole('button', { name: /State College/ })).toBeVisible();
  await page.getByRole('tab', { name: 'NFL' }).click();
  await expect(page.getByText('3 shown')).toBeVisible();

  // Open a row and read the verdict sentence.
  await page.getByRole('button', { name: /Coastal Ravens/ }).click();
  const dialog = page.locator('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByText('Verify supports the win at 0.91, which clears 0.80.')).toBeVisible();
  await expect(page.getByText('Take Coastal Ravens -150')).toBeVisible();

  // The scrim closes it, the same click the Close button uses.
  const box = await dialog.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.click(8, 450);
  await expect(dialog).toBeHidden();

  // Filter to Take (count chip is the Action filter, SLATE-03) and the pass row is gone.
  await page.getByRole('button', { name: /Take — passed every check/ }).click();
  await expect(page.getByText('2 of 3 shown')).toBeVisible();
  await expect(page.getByRole('button', { name: /Coastal Ravens/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Harbor FC/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Gridiron Bears/ })).toHaveCount(0);

  expect(posts).toEqual([]);
});

test('rapid tabs, search, escape, and an empty ticket scene stay in step', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(RUN);
  await expect(page.getByRole('heading', { level: 1, name: /Football/ })).toBeVisible();
  const search = page.getByLabel('Search');
  await search.fill('Cowboys');
  await expect(search).toHaveValue('Cowboys');
  await expect(page.getByText('0 of 3 shown')).toBeVisible();
  await search.fill('');
  await expect(search).toHaveValue('');
  await expect(page.getByText('3 shown')).toBeVisible();
  await page.evaluate(() => {
    const click = (name: string) => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.includes(name));
      tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    };
    click('Soccer');
    click('Hockey');
    click('Basketball');
  });
  await expect(page.getByRole('tab', { name: 'Basketball', selected: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: /Basketball/ })).toBeVisible();

  await page.getByRole('tab', { name: 'Football' }).click();
  await page.getByRole('tab', { name: 'NFL' }).click();
  await page.getByRole('button', { name: /Coastal Ravens/ }).click();
  const dialog = page.locator('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Coastal Ravens/ })).toBeFocused();

  await page.getByRole('tab', { name: 'NCAA' }).click();
  await page.getByRole('tab', { name: 'Tickets' }).click();
  await expect(page.locator('[data-scene-mode="sport"]')).toHaveCount(0);
  await expect(page.locator('[data-scene-mode="empty"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play intro' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show 3D preview' })).toHaveCount(0);
});
