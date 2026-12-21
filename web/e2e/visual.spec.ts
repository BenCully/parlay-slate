// UI-POLISH-PASS-PLAN V1 — the freeze. One viewport screenshot per key route
// on the fake-engine fixture at the plan's two widths. Baselines are stored
// beside this file and carry a platform suffix (-darwin, -linux), so each
// machine compares against its own render. After a deliberate visual change,
// re-adopt every baseline in one command:
//
//   npm run test:e2e:visual:update
//
// A baseline change without a deliberate visual change is a regression; the
// diff lands in test-results/ as a mismatch image plus an expected/actual
// pair. Fixture data is local and fixed, so two runs of the same platform
// must produce identical shots.
import { expect, type Locator, type Page, test } from '@playwright/test';

const RUN = '/runs/run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0';

// The rail clock and the settings time preview tick every second, so the
// fixture is only stable when the client clock stands still. setFixedTime
// freezes Date at all times while timers keep running, so skeletons still
// resolve. The settings "Checked …" line carries the server's clock and
// cannot be frozen client-side; the settings shot masks it instead.
// Server-computed quote ages advance the same way and cannot be frozen at
// all: the runs cards' "· Odds … old" span and the slate context bar's
// "Odds captured: …" bit are recomputed per request from the server's clock
// (shared/legacy.ts), so those shots mask them too. Without that the freeze
// drifts across every age boundary ("25 days old" -> "26 days old").
const FROZEN_TIME = new Date('2026-12-17T12:00:00-06:00');

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

// Animations finish to their end state and the caret hides, so the fixture is
// the only variable between two runs.
const SETTLED = { animations: 'disabled', caret: 'hide' } as const;

// ubuntu-latest has redrawn the runs-card Compare labels by 56 pixels
// between two otherwise identical renders. A real layout change is far
// larger than this.
const MAX_DIFF_PIXELS = 100;

async function shot(page: Page, name: string, viewport: string, mask?: readonly Locator[]) {
  await expect(page).toHaveScreenshot(`${name}-${viewport}.png`, {
    ...SETTLED,
    maxDiffPixels: MAX_DIFF_PIXELS,
    ...(mask ? { mask } : {}),
  });
}

/** Wait until the route's data is on screen: heading plus known content. */
async function ready(page: Page, heading: RegExp | string, content?: { gone?: string; shown?: RegExp }) {
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  if (content?.gone) await expect(page.getByText(content.gone)).toHaveCount(0);
  if (content?.shown) await expect(page.getByRole('button', { name: content.shown }).first()).toBeVisible();
  // The fixture is local; one settle frame keeps a skeleton out of the shot.
  await page.waitForTimeout(250);
}

const SAVED_ODDS_EMPTY = 'No saved odds yet. A slate run stores prices in the local cache.';

// Server-computed quote ages, masked wherever they render (see the header).
// The slate context bar bit and the runs card span each resolve to one element:
// the anchors hold because the surrounding text starts differently. The runs
// span's text begins with a space; \s* keeps the match exact whether the
// matcher trims it or not.
const CAPTURED_AGE = /^Odds captured:/;
const RUN_AGE = /^\s*· Odds /;

for (const vp of VIEWPORTS) {
  // The [visual] tag keeps this spec in its own test:e2e invocation: run.spec
  // starts fake runs, and home always shows the latest run, so the visual
  // suite needs a freshly seeded server to see the fixture board.
  test(`freeze the key routes at ${vp.width}px (${vp.name}) [visual]`, async ({ page }) => {
    await page.clock.setFixedTime(FROZEN_TIME);
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto('/');
    await ready(page, /Slate/, { shown: /Harbor FC/ });
    await shot(page, 'home', vp.name);

    await page.goto(RUN);
    await ready(page, /Slate/, { shown: /Coastal Ravens/ });
    await shot(page, 'slate-games', vp.name, [page.getByText(CAPTURED_AGE)]);

    // The props and tickets boards render from the same DTO, so the selected
    // tab plus one settle frame is enough to catch the finished board.
    await page.getByRole('tab', { name: 'Props' }).click();
    await expect(page.getByRole('tab', { name: 'Props' })).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(250);
    await shot(page, 'slate-props', vp.name, [page.getByText(CAPTURED_AGE)]);

    await page.getByRole('tab', { name: 'Tickets' }).click();
    await expect(page.getByRole('tab', { name: 'Tickets' })).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(250);
    await shot(page, 'slate-tickets', vp.name, [page.getByText(CAPTURED_AGE)]);

    await page.goto(RUN);
    await ready(page, /Slate/, { shown: /Coastal Ravens/ });
    await page.getByRole('button', { name: /Coastal Ravens/ }).click();
    await expect(page.locator('dialog')).toBeVisible();
    await page.waitForTimeout(250);
    await shot(page, 'decision-dialog', vp.name, [page.getByText(CAPTURED_AGE)]);
    await page.keyboard.press('Escape');

    await page.goto('/runs');
    await ready(page, 'Runs', { gone: 'Loading history.' });
    await shot(page, 'runs', vp.name, [page.getByText(RUN_AGE)]);

    await page.goto('/compare');
    await ready(page, 'Compare');
    await shot(page, 'compare', vp.name);

    await page.goto('/saved-odds');
    await ready(page, 'Saved odds', { gone: SAVED_ODDS_EMPTY });
    await shot(page, 'saved-odds', vp.name);

    await page.goto('/settings');
    await ready(page, 'Settings');
    // The diagnostics "Checked …" line carries the server's clock, which no
    // client-side freeze can hold; mask it out of the settings shot.
    await shot(page, 'settings', vp.name, [page.getByText(/^Checked /)]);

    await page.goto('/analytics');
    await ready(page, 'Analytics', { gone: 'Loading calibration.' });
    await shot(page, 'analytics', vp.name);

    await page.goto('/review');
    await ready(page, 'Review');
    await shot(page, 'review', vp.name);

    await page.goto('/parlay-intelligence');
    await ready(page, 'Parlay intelligence');
    await shot(page, 'intelligence', vp.name);
  });
}
