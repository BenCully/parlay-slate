import { expect, test } from '@playwright/test';

const ORIGIN = `http://127.0.0.1:${process.env.PARLAY_E2E_PORT?.trim() || '5173'}`;

// One fake worker serves every test. These two start a run, so they cannot overlap.
test.describe.configure({ mode: 'serial' });

test('start a fake run, land on the board, and see Start locked while it runs', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/runs/new');
  await expect(page.getByRole('heading', { name: 'New run' })).toBeVisible();
  await page.getByRole('button', { name: 'Start analysis' }).click();
  await expect(page).toHaveURL(/\/runs\/run_/);
  const runUrl = page.url();
  await expect(page.getByText('Run progress')).toBeVisible();
  await expect(page.getByText('Test engine started.')).toBeVisible();

  // A fresh page reads the active run, and Start stays locked while it runs.
  await page.goto('/runs/new');
  const start = page.getByRole('button', { name: 'Start analysis' });
  await expect(start).toBeDisabled();

  // The fake engine finishes and the board shows.
  await page.goto(runUrl);
  await expect(page.getByRole('button', { name: /Harbor FC/ })).toBeVisible();
});

test('a weather-on fake run shows the matchup forecast and the partial chip', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/runs/new');
  await page.getByRole('checkbox', { name: 'Factor weather into decisions' }).check();
  await page.getByRole('button', { name: 'Start analysis' }).click();
  await expect(page.getByRole('button', { name: /Harbor FC/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /31°F/ })).toBeVisible();
  await expect(page.getByText('Weather used · partial')).toBeVisible();
  await page.getByRole('button', { name: /31°F/ }).click();
  await expect(page.getByRole('region', { name: 'Weather at the game' }).getByText('Soldier Field')).toBeVisible();
});

test('cancel a fake run inside the window, and send nothing off localhost', async ({ page }) => {
  const offSite: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(ORIGIN)) offSite.push(request.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/runs/new');
  await expect(page.getByRole('heading', { name: 'New run' })).toBeVisible();
  await page.getByRole('button', { name: 'Start analysis' }).click();
  await expect(page).toHaveURL(/\/runs\/run_/);
  await page.getByRole('button', { name: 'Cancel run' }).click();
  await expect(page.getByText('This run finished without a board.')).toBeVisible();
  await expect(page.getByText('The run was cancelled.')).toBeVisible();
  expect(offSite).toEqual([]);
});
