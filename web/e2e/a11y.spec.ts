// UI-POLISH-PASS-PLAN V2 — the axe matrix. Every route at both plan widths
// goes through @axe-core/playwright; the run fails on serious or critical
// violations only, matching the standard the analytics and review specs
// already use. The fixture is the fake-engine demo seed, so every route has
// real content to scan.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const RUN = '/runs/run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0';

// Route plus the heading that proves the page finished loading.
const ROUTES: ReadonlyArray<{ path: string; heading: string | RegExp }> = [
  { path: '/', heading: /Slate/ },
  { path: RUN, heading: /Slate/ },
  { path: '/runs', heading: 'Runs' },
  { path: '/runs/new', heading: 'New run' },
  { path: '/compare', heading: 'Compare' },
  { path: '/saved-odds', heading: 'Saved odds' },
  { path: '/settings', heading: 'Settings' },
  { path: '/analytics', heading: 'Analytics' },
  { path: '/analytics/football', heading: 'Football' },
  { path: '/review', heading: 'Review' },
  { path: '/parlay-intelligence', heading: 'Parlay intelligence' },
];

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

// Known exemptions (UI-POLISH-PASS-PLAN V2), both on decision rows:
// - flat rows carry aria-hidden decorative crest initials (the team name is
//   always text beside the mark; see the T6 note in crest.module.css),
// - grouped rows carry the visible threshold-meter widget, whose text the
//   screen-reader summary already states in the row's name.
// axe's textContent-based visible-text extraction counts text the accessible
// name — correctly — omits, so the rule fires on these deliberate patterns.
// Everything else serious/critical still fails, per node.
const KNOWN_EXEMPT_RULE = 'label-content-name-mismatch';

async function scan(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const bad: string[] = [];
  for (const item of results.violations) {
    if (item.impact !== 'serious' && item.impact !== 'critical') continue;
    for (const node of item.nodes) {
      const exempt = item.id === KNOWN_EXEMPT_RULE && (node.html ?? '').includes('data-decision-row');
      if (!exempt) bad.push(`${item.id} (${item.impact}) in ${label}`);
    }
  }
  expect(bad).toEqual([]);
}

/** Same wait contract as the visual spec: heading on screen means loaded. */
async function ready(page: Page, heading: string | RegExp) {
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await page.waitForTimeout(150);
}

for (const vp of VIEWPORTS) {
  test(`axe is clean on every route at ${vp.width}px (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const route of ROUTES) {
      await page.goto(route.path);
      await ready(page, route.heading);
      await scan(page, route.path);
    }
  });
}

test('the open decision dialog stays axe-clean', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(RUN);
  await expect(page.getByRole('button', { name: /Coastal Ravens/ })).toBeVisible();
  await page.getByRole('button', { name: /Coastal Ravens/ }).click();
  await expect(page.locator('dialog')).toBeVisible();
  await page.waitForTimeout(150);
  await scan(page, 'decision dialog');
});
