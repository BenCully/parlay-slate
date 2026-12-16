import { expect, test } from '@playwright/test';

test('browse a saved slate and open the run form without starting work', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') posts.push(request.url());
  });
  // FLOW-08: the fake engine seeds one saved-odds day, so Replay is reachable.
  // Clicking Replay only prefills the form; Start is never pressed here.
  await page.goto('/saved-odds');
  await expect(page.getByRole('heading', { level: 1, name: 'Saved odds' })).toBeVisible();
  await expect(page.getByText('No saved odds yet. A slate run stores prices in the local cache.')).toHaveCount(0);
  const replay = page.getByRole('link', { name: 'Replay' });
  await expect(replay).toBeVisible();
  await expect(replay).toHaveAttribute('href', '/runs/new?mode=odds-replay&oddsDay=2026-11-22&source=books');
  await replay.click();
  await expect(page).toHaveURL(/\/runs\/new\?mode=odds-replay&oddsDay=2026-11-22&source=books/);
  await expect(page.getByRole('heading', { name: 'New run' })).toBeVisible();
  expect(posts).toEqual([]);

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
  await expect(page.getByText('Model Jev')).toBeVisible();
  await expect(page.getByRole('button', { name: /Harbor FC/ })).toBeVisible();
  await page.getByRole('link', { name: 'New run' }).click();
  await expect(page.getByRole('heading', { name: 'New run' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start analysis' })).toBeVisible();
  expect(posts).toEqual([]);
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByRole('heading', { name: 'New run' })).toBeVisible();
  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to Slate' })).toBeVisible();
  await expect(page).toHaveTitle('Page not found · Parlay Slate');
});
