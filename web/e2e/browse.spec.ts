import { expect, test } from '@playwright/test';

test('browse a saved slate and open the run form without starting work', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') posts.push(request.url());
  });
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
