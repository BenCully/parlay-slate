// Still-shot walker for the polish standard (docs/plans/UI-POLISH-PASS-PLAN.md
// §5): 1440x900 and 390x844 screenshots of every route plus the slate's
// sport/view tabs, the decision dialog, hover stills, and the phone menu.
// Stills are evidence for a human; this script never judges them.
//
// Start the fake-engine server first:
//   npm run demo
//   PARLAY_E2E_PORT=5199 PARLAY_E2E_API_PORT=8899 npm run demo
// Then:
//   node scripts/ui-shots.mjs --out ./ui-shots [--base http://127.0.0.1:5173] [--run <runId>]

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

function parseArgs() {
  const args = process.argv.slice(2);
  const get = (flag, fallback) => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
  };
  return {
    out: get('--out', 'ui-shots'),
    base: get('--base', 'http://127.0.0.1:5173').replace(/\/$/, ''),
    run: get('--run', ''),
  };
}

const { out: OUT, base, run: runArg } = parseArgs();
await mkdir(OUT, { recursive: true });

let runId = runArg;
if (!runId) {
  try {
    const res = await fetch(`${base}/api/v1/bootstrap`);
    runId = (await res.json()).latestRunId || '';
  } catch {
    runId = '';
  }
}
if (!runId) {
  console.error('No run id: start `npm run demo` or pass --run <runId>.');
  process.exit(1);
}
const RUN = `${base}/runs/${runId}`;

async function capture(browser, name, { url, viewport, actions, hover }) {
  const page = await browser.newPage({ viewport });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(900);
    if (actions) await actions(page);
    if (hover) {
      const el = page.locator(hover).first();
      if ((await el.count()) > 0) {
        await el.hover();
        await page.waitForTimeout(450);
      }
    }
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    console.log(`ok ${name}`);
  } catch (err) {
    console.log(`FAIL ${name}: ${err.message.split('\n')[0]}`);
    process.exitCode = 1;
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch();

// Desktop: every route, the slate's tabs and views, the dialog, hover stills.
await capture(browser, '01-home', { url: `${base}/`, viewport: DESKTOP });
await capture(browser, '02-slate', { url: RUN, viewport: DESKTOP });
await capture(browser, '03-slate-ncaa', {
  url: RUN,
  viewport: DESKTOP,
  actions: async (p) => {
    await p.getByRole('tab', { name: 'NCAA' }).click();
    await p.waitForTimeout(500);
  },
});
await capture(browser, '04-slate-props', {
  url: RUN,
  viewport: DESKTOP,
  actions: async (p) => {
    await p.getByRole('tab', { name: 'Props' }).click();
    await p.waitForTimeout(500);
  },
});
await capture(browser, '05-slate-tickets', {
  url: RUN,
  viewport: DESKTOP,
  actions: async (p) => {
    await p.getByRole('tab', { name: 'Tickets' }).click();
    await p.waitForTimeout(500);
  },
});
await capture(browser, '06-slate-soccer', {
  url: RUN,
  viewport: DESKTOP,
  actions: async (p) => {
    await p.getByRole('tab', { name: 'Soccer' }).click();
    await p.waitForTimeout(500);
  },
});
await capture(browser, '07-dialog', {
  url: RUN,
  viewport: DESKTOP,
  actions: async (p) => {
    await p.locator('main button').filter({ hasText: /\S/ }).first().click();
    await p.locator('dialog').waitFor({ state: 'visible', timeout: 5000 });
    await p.waitForTimeout(400);
  },
});
await capture(browser, '08-runs', { url: `${base}/runs`, viewport: DESKTOP });
await capture(browser, '09-new-run', { url: `${base}/runs/new`, viewport: DESKTOP });
await capture(browser, '10-compare', { url: `${base}/compare`, viewport: DESKTOP });
await capture(browser, '11-saved-odds', { url: `${base}/saved-odds`, viewport: DESKTOP });
await capture(browser, '12-settings', { url: `${base}/settings`, viewport: DESKTOP });
await capture(browser, '13-analytics', { url: `${base}/analytics`, viewport: DESKTOP });
await capture(browser, '14-review', { url: `${base}/review`, viewport: DESKTOP });
await capture(browser, '15-intelligence', { url: `${base}/parlay-intelligence`, viewport: DESKTOP });
await capture(browser, '16-hover-rail', { url: RUN, viewport: DESKTOP, hover: "nav[aria-label='Primary'] a >> nth=0" });
await capture(browser, '17-hover-tab', { url: RUN, viewport: DESKTOP, hover: "role=tab[name='NCAA']" });
await capture(browser, '18-hover-row', {
  url: RUN,
  viewport: DESKTOP,
  hover: 'main button',
});
await capture(browser, '19-hover-new-run', { url: `${base}/runs`, viewport: DESKTOP, hover: "role=link[name='New run']" });

// Phone: the routes a person carries, plus the menu sheet.
await capture(browser, '20-m-home', { url: `${base}/`, viewport: MOBILE });
await capture(browser, '21-m-slate', { url: RUN, viewport: MOBILE });
await capture(browser, '22-m-props', {
  url: RUN,
  viewport: MOBILE,
  actions: async (p) => {
    await p.getByRole('tab', { name: 'Props' }).click();
    await p.waitForTimeout(500);
  },
});
await capture(browser, '23-m-menu', {
  url: RUN,
  viewport: MOBILE,
  actions: async (p) => {
    await p.getByRole('button', { name: 'Menu' }).click();
    await p.waitForTimeout(500);
  },
});
await capture(browser, '24-m-runs', { url: `${base}/runs`, viewport: MOBILE });
await capture(browser, '25-m-settings', { url: `${base}/settings`, viewport: MOBILE });
await capture(browser, '26-m-analytics', { url: `${base}/analytics`, viewport: MOBILE });
await capture(browser, '27-m-review', { url: `${base}/review`, viewport: MOBILE });
await capture(browser, '28-m-intelligence', { url: `${base}/parlay-intelligence`, viewport: MOBILE });

await browser.close();
console.log(`Stills in ${OUT}`);
