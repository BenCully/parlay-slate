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
  await expect(page).toHaveTitle('Run e0e2e0 · Parlay Slate');
  await expect(page.getByRole('link', { name: 'All runs' })).toBeVisible();

  // Switch sport to Soccer, then back to Football and the other league.
  await page.getByRole('tab', { name: 'Soccer' }).click();
  await expect(page.getByRole('button', { name: /Arsenal/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Football' }).click();
  await page.getByRole('tab', { name: 'NCAA' }).click();
  await expect(page.getByRole('button', { name: /State College/ })).toBeVisible();
  await page.getByRole('tab', { name: 'NFL' }).click();
  await expect(page.getByText('2 shown')).toBeVisible();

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

  // Filter to Take and the pass row is gone.
  await page.getByLabel('Action').selectOption('take');
  await expect(page.getByText('1 of 2 shown')).toBeVisible();
  await expect(page.getByRole('button', { name: /Coastal Ravens/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Gridiron Bears/ })).toHaveCount(0);

  expect(posts).toEqual([]);
});
