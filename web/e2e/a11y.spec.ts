// UI-POLISH-PASS-PLAN V2 — the axe matrix. Every route at both plan widths
// goes through @axe-core/playwright; the run fails on serious or critical
// violations only, matching the standard the analytics and review specs
// already use. The fixture is the fake-engine demo seed, so every route has
// real content to scan.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { waitUntilLoaded } from './loaded';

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
  { path: '/user-analytics', heading: 'User analytics' },
  { path: '/analytics/football', heading: 'Football' },
  // Filtered state: the active-filter chips only render with params, so the
  // matrix would otherwise never scan them (PR #45 review note). The from date
  // stays in the past — the API rejects a range whose from is after to, and a
  // rejected fetch leaves the page without its h1.
  { path: '/analytics?risk=balanced&from=2026-12-01', heading: 'Analytics' },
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
//
// The exemption is not a blanket skip of decision rows: a flagged node is
// forgiven only when an in-page audit confirms the row's accessible name
// covers every visible text chunk except those two shapes (below). A future
// mismatch — e.g. a new visible column that never joins labelledBy — fails
// like anything else, and every forgiveness is echoed to the test log so the
// output shows what it exempted. Everything else serious/critical still
// fails, per node.
const KNOWN_EXEMPT_RULE = 'label-content-name-mismatch';

/**
 * Audit one flagged decision-row button in the page. Rebuilds the row's
 * accessible name the way name computation does (aria-labelledby targets
 * joined, aria-hidden subtrees contributing nothing, aria-label overriding
 * content), then walks the row's visible text: every chunk outside the
 * aria-hidden decorations and — for grouped rows — the threshold-meter widget
 * restated by its sr summary must sit inside that name. Returns null when the
 * mismatch is decoration-only (exempt), otherwise the reason it is not.
 */
async function auditDecisionRow(page: Page, labelIds: readonly string[]): Promise<string | null> {
  return page.evaluate((ids) => {
    const row = ids
      .map((id) => document.getElementById(id)?.closest('button[data-decision-row]'))
      .find((el): el is Element => el != null);
    if (!row) return 'the flagged node is not a decision row';
    const norm = (value: string) => value.replace(/\s+/g, ' ').trim();
    const nameOf = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const el = node as Element;
      if (el.getAttribute('aria-hidden') === 'true') return '';
      const label = el.getAttribute('aria-label');
      if (label) return label;
      return [...el.childNodes].map(nameOf).join(' ');
    };
    const rowIds = (row.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
    const name = norm(
      rowIds
        .map((id) => document.getElementById(id))
        .filter((el): el is Element => el != null)
        .map(nameOf)
        .join(' '),
    );
    // The grouped row's meter widget sits beside its sr summary; the summary
    // restates the reading, so the widget's own text is the exempt shape.
    const metersId = rowIds.find((id) => id.endsWith('-meters'));
    const meterWidget = metersId ? (document.getElementById(metersId)?.previousElementSibling ?? null) : null;
    const missing: string[] = [];
    const walk = (el: Element) => {
      for (const node of el.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          const chunk = norm(node.textContent ?? '');
          if (chunk && !name.includes(chunk)) missing.push(chunk);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const child = node as Element;
          if (child.getAttribute('aria-hidden') === 'true' || child === meterWidget) continue;
          walk(child);
        }
      }
    };
    walk(row);
    if (missing.length)
      return `visible text missing from the accessible name: ${missing
        .slice(0, 3)
        .map((t) => JSON.stringify(t))
        .join(', ')}`;
    return null;
  }, labelIds);
}

async function scan(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const bad: string[] = [];
  for (const item of results.violations) {
    if (item.impact !== 'serious' && item.impact !== 'critical') continue;
    for (const node of item.nodes) {
      if (item.id === KNOWN_EXEMPT_RULE && (node.html ?? '').includes('data-decision-row')) {
        const labelIds = (/aria-labelledby="([^"]*)"/.exec(node.html ?? '')?.[1] ?? '').split(/\s+/).filter(Boolean);
        const reason = await auditDecisionRow(page, labelIds);
        if (!reason) {
          console.log(
            `a11y exemption: ${item.id} on a decision row in ${label} — the row's accessible name covers ` +
              'every visible chunk except the aria-hidden decorations and the meter widget',
          );
          continue;
        }
        bad.push(`${item.id} (${item.impact}) in ${label} — decision-row exemption denied: ${reason}`);
        continue;
      }
      const where = (node.target ?? []).join(' ');
      const why = node.failureSummary?.replace(/\s+/g, ' ').trim() ?? node.html ?? '';
      bad.push(`${item.id} (${item.impact}) in ${label}${where ? ` [${where}]` : ''}${why ? ` — ${why}` : ''}`);
    }
  }
  expect(bad).toEqual([]);
}

async function ready(page: Page, heading: string | RegExp) {
  await waitUntilLoaded(page, heading);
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
  await ready(page, /Slate/);
  await expect(page.getByRole('button', { name: /Coastal Ravens/ })).toBeVisible();
  await page.getByRole('button', { name: /Coastal Ravens/ }).click();
  await expect(page.locator('dialog')).toBeVisible();
  await page.waitForTimeout(150);
  await scan(page, 'decision dialog');
});
