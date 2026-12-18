import { expect, test } from '@playwright/test';

const LINKS = {
  hardrock:
    'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/8524803380690944416,1445395385322439065',
  draftkings: 'https://sportsbook.draftkings.com/event/mem-grizzlies-phi-76ers/35109943?outcomes=0ML87502421_3',
  fanduel: 'https://sportsbook.fanduel.com/addToBetslip?marketId[0]=717.200097614&selectionId[0]=237471',
  betmgm: 'https://www.il.betmgm.com/en/sports?options=20132093-1583664361-2364869887',
};

test('load a fixture slip from each book, then uncheck and analyze Hard Rock', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/parlay-intelligence');
  await expect(page.getByRole('heading', { name: 'Parlay intelligence' })).toBeVisible();

  await page.getByLabel('Share link').fill(LINKS.hardrock);
  await page.getByRole('button', { name: 'Load slip' }).click();
  await expect(page.getByText('New Jersey Devils · moneyline')).toBeVisible();
  await expect(page.getByText(/Over 8\.5 · total/)).toBeVisible();
  const before = await page.getByLabel('Extracted slip').innerText();
  await page.getByRole('checkbox', { name: /Include leg 2:/ }).uncheck();
  const after = await page.getByLabel('Extracted slip').innerText();
  expect(after).not.toBe(before);
  await page.getByRole('button', { name: 'Analyze parlay' }).click();
  await expect(page.getByText(/Coin flip —/)).toBeVisible();

  await page.getByRole('button', { name: 'Paste another link' }).click();
  await page.getByLabel('Share link').fill(LINKS.draftkings);
  await page.getByRole('button', { name: 'Load slip' }).click();
  await expect(page.getByText('MEM Grizzlies · moneyline')).toBeVisible();

  await page.getByRole('button', { name: 'Paste another link' }).click();
  await page.getByLabel('Share link').fill(LINKS.fanduel);
  await page.getByRole('button', { name: 'Load slip' }).click();
  await expect(page.getByText('San Antonio Spurs · moneyline')).toBeVisible();

  await page.getByRole('button', { name: 'Paste another link' }).click();
  await page.getByLabel('Share link').fill(LINKS.betmgm);
  await page.getByRole('button', { name: 'Load slip' }).click();
  await expect(page.getByText(/Minnesota Timberwolves · spread -2\.5/)).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const field = page.getByLabel('Share link');
  await page.getByRole('button', { name: 'Paste another link' }).click();
  const load = page.getByRole('button', { name: 'Load slip' });
  const fieldBox = await field.boundingBox();
  const loadBox = await load.boundingBox();
  expect(fieldBox && loadBox && loadBox.y >= fieldBox.y + fieldBox.height - 1).toBeTruthy();
  const title = page.getByText(/Leg 1/).first();
  const card = page.locator('article').first();
  const titleBox = await title.boundingBox();
  const cardBox = await card.boundingBox();
  expect(
    titleBox && cardBox && titleBox.x >= cardBox.x && titleBox.x + titleBox.width <= cardBox.x + cardBox.width + 1,
  ).toBeTruthy();
});
