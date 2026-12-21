import { expect, type Page, test } from '@playwright/test';

const RUN = '/runs/run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0';

async function railAfterScroll(page: Page) {
  await page.goto(RUN);
  await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 400));
  return page.evaluate(() => {
    const nav = document.querySelector('nav');
    const style = nav ? getComputedStyle(nav) : null;
    const raw = nav ? nav.getBoundingClientRect().top : null;
    const rounded = raw == null ? null : Math.round(raw);
    // Math.round of a fraction above the viewport is -0, which toBe(0) rejects.
    return {
      top: rounded === 0 ? 0 : rounded,
      position: style?.position ?? '',
      scrollY: window.scrollY,
    };
  });
}

test('the desktop sidebar stays on screen while the page scrolls', async ({ page }) => {
  for (const [width, height] of [
    [1280, 500],
    [1280, 800],
    [800, 700],
    [1024, 700],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    const rail = await railAfterScroll(page);
    expect(rail.position, `${width}x${height}`).toBe('sticky');
    expect(rail.top, `${width}x${height} scrolled ${rail.scrollY}`).toBe(0);
  }

  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto(RUN);
  const reached = await page.evaluate(() => {
    const nav = document.querySelector('nav');
    const link = [...document.querySelectorAll('a')].find((el) => el.textContent?.trim() === 'Settings');
    if (!nav || !link) return false;
    nav.scrollTop = nav.scrollHeight;
    const box = link.getBoundingClientRect();
    const rail = nav.getBoundingClientRect();
    return box.top >= rail.top - 1 && box.bottom <= rail.bottom + 1;
  });
  expect(reached).toBe(true);
});

test('the phone bar stays sticky and does not use the desktop scroll padding', async ({ page }) => {
  for (const [width, height] of [
    [390, 844],
    [760, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    const rail = await railAfterScroll(page);
    expect(rail.position, `${width}x${height}`).toBe('sticky');
    expect(rail.top, `${width}x${height}`).toBe(0);
    const padding = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      const rail = Number.parseFloat(style.getPropertyValue('--rail-h')) || 0;
      return { pad: Number.parseFloat(style.scrollPaddingTop), rail };
    });
    expect(Math.abs(padding.pad - (padding.rail + 8)), `${width}x${height}`).toBeLessThanOrEqual(1);
  }
});

test('desktop focus does not jump for scroll padding', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto(RUN);
  await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
  const padding = await page.evaluate(() =>
    Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
  );
  expect(padding).toBeLessThanOrEqual(16);
  await page.evaluate(() => window.scrollTo(0, 300));
  const moved = await page.evaluate(() => {
    const before = window.scrollY;
    const target = [...document.querySelectorAll('button, a')].find((el) => {
      const box = el.getBoundingClientRect();
      return box.top > 80 && box.top < 220 && box.width > 0;
    });
    if (!(target instanceof HTMLElement)) return { before, after: before, found: false };
    target.focus();
    return { before, after: window.scrollY, found: true };
  });
  expect(moved.found).toBe(true);
  expect(moved.after).toBe(moved.before);
});

test('the phone menu closes on escape, an outside click, and a route change', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(RUN);
  const menu = page.getByRole('button', { name: 'Menu' });
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();

  await menu.click();
  await page.getByRole('heading', { level: 1 }).click({ position: { x: 8, y: 8 } });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');

  await menu.click();
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Runs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Runs' })).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('an open dialog keeps the page from scrolling and does not change the content width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto(RUN);
  const row = page.getByRole('button', { name: /Coastal Ravens/ });
  await row.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await row.click();
  const dialog = page.locator('dialog');
  await expect(dialog).toBeVisible();
  const pinned = await page.evaluate(() => {
    const heading = document.querySelector('h1');
    return {
      top: heading?.getBoundingClientRect().top ?? 0,
      client: document.documentElement.clientWidth,
      fixed: getComputedStyle(document.body).position,
    };
  });
  expect(pinned.fixed).toBe('fixed');
  await page.mouse.move(640, 250);
  await page.mouse.wheel(0, 600);
  const during = await page.evaluate(() => {
    const heading = document.querySelector('h1');
    return {
      top: heading?.getBoundingClientRect().top ?? 0,
      client: document.documentElement.clientWidth,
    };
  });
  expect(during.top).toBe(pinned.top);
  expect(during.client).toBe(pinned.client);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Coastal Ravens/ })).toBeFocused();
  const after = await page.evaluate(() => window.scrollY);
  expect(after).toBe(before);
});
