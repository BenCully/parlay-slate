import { expect, test } from '@playwright/test';

const LINK = 'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/891421064219984292,8524803380690944416,2171092886297379214,1721086519627874728';

test('load a shared slip, recompute a leg, and analyze it', async ({ page }) => {
  await page.goto('/parlay-intelligence');
  await expect(page.getByRole('heading', { name: 'Parlay intelligence' })).toBeVisible();
  await page.getByLabel('Share link').fill(LINK);
  await page.getByRole('button', { name: 'Load slip' }).click();
  await expect(page.getByText('Kansas City Chiefs -3.5 (-110)')).toBeVisible();
  await expect(page.getByText('Chicago Bulls ML (+195)')).toBeVisible();
  const before = await page.getByLabel('Extracted slip').innerText();
  await page.getByRole('checkbox', { name: /Leg 2/ }).uncheck();
  const after = await page.getByLabel('Extracted slip').innerText();
  expect(after).not.toBe(before);
  await page.getByRole('button', { name: 'Analyze parlay' }).click();
  await expect(page.getByText('Good pick — Jayson Tatum cleared 26.5')).toBeVisible();
  await expect(page.getByText('Risky leg — recent form cuts against Chicago Bulls.')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('heading', { name: 'Parlay intelligence' })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByText('Kansas City Chiefs -3.5')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analyze parlay' })).toBeVisible();
});
