// UI probe for the polish standard (docs/plans/UI-POLISH-PASS-PLAN.md §5).
// Measures, without eyes: horizontal overflow, clipped text, sub-44px touch
// targets (with label/stretched-link credit), sub-12px type (aria-hidden
// decoration exempt), approximate contrast, stray alt-less images, h1 count,
// and animation counts. Exits 1 on any violation so it can gate a pass.
//
// Start the fake-engine server first (it never calls a paid engine):
//   npm run demo                      # 127.0.0.1:5173, API 8787
//   PARLAY_E2E_PORT=5199 PARLAY_E2E_API_PORT=8899 npm run demo
// Then:
//   node scripts/ui-probe.mjs [--base http://127.0.0.1:5173] [--run <runId>]
//
// Known false positives handled here, not "fixed" in the app:
// - the skip link is 1x1 until focused, and .sr spans are clip-rect hidden;
// - .pageTitle/.pageLine carry a deliberate 110% underline (::after), so the
//   heading's scrollWidth exceeds its box by design (ui.module.css);
// - inputs wrapped in a >=44px label (mode cards, .check rows) take the
//   label's hit area;
// - links with an absolute ::after over a positioned card (ANLY-11 stretched
//   link) take the card's hit area.
import { chromium } from 'playwright';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

function parseArgs() {
  const args = process.argv.slice(2);
  const get = (flag, fallback) => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
  };
  return { base: get('--base', 'http://127.0.0.1:5173').replace(/\/$/, ''), run: get('--run', '') };
}

const AUDIT = `(() => {
  const out = { violations: [], exempt: [] };
  const de = document.documentElement;
  out.overflowX = Math.max(0, de.scrollWidth - window.innerWidth);
  if (out.overflowX > 0) out.violations.push('overflowX ' + out.overflowX);
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) > 0.05;
  };
  const cls = (el) => (typeof el.className === 'string' ? el.className : '');
  const label = (el) =>
    el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
    cls(el).split(/\\s+/).filter(Boolean).slice(0, 2).map((c) => '.' + c).join('');
  const ariaHidden = (el) => Boolean(el.closest('[aria-hidden="true"]'));

  // Clipped text. Headings are exempt (the 110% underline rule), .sr and the
  // skip link are the documented sr-only pattern.
  const clipped = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || cls(el).includes('sr') || cls(el).includes('skip')) continue;
    const s = getComputedStyle(el);
    const isHeading = /^H[1-6]$/.test(el.tagName);
    const hasText = el.children.length === 0 && (el.textContent || '').trim().length > 0;
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && !isHeading &&
        (hasText || s.overflowX === 'hidden' || s.overflowX === 'clip')) {
      const t = (el.textContent || '').trim().slice(0, 40);
      if (t) clipped.push({ el: label(el), over: el.scrollWidth - el.clientWidth, text: t });
    }
  }
  if (clipped.length) out.violations.push('clippedText ' + JSON.stringify(clipped.slice(0, 5)));

  // Touch targets, with label and stretched-link credit.
  const targets = 'a, button, input, select, textarea, [role="tab"], [role="link"], [role="button"], [role="switch"], [role="checkbox"], summary';
  let smallCount = 0;
  const small = [];
  for (const el of document.querySelectorAll(targets)) {
    if (!vis(el) || cls(el).includes('sr') || cls(el).includes('skip')) continue;
    if (getComputedStyle(el).pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.height >= 44 && r.width >= 44) continue;
    // Credit: input inside a >=44px label.
    const lab = el.closest('label');
    if (lab) {
      const lr = lab.getBoundingClientRect();
      if (lr.height >= 44 && lr.width >= 44) { out.exempt.push('labelled ' + label(el)); continue; }
    }
    // Credit: stretched link (absolute ::after over a positioned ancestor,
    // the ANLY-11 card pattern). The ::after's containing block is the
    // nearest positioned ancestor, not necessarily the direct parent.
    const after = getComputedStyle(el, '::after');
    if (after.position === 'absolute') {
      let holder = el.parentElement;
      while (holder && getComputedStyle(holder).position === 'static') holder = holder.parentElement;
      if (holder) {
        const hr = holder.getBoundingClientRect();
        if (hr.height >= 44 && hr.width >= 44) {
          out.exempt.push('stretched ' + label(el));
          continue;
        }
      }
    }
    smallCount++;
    small.push({ el: label(el), w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30) });
  }
  out.smallTargetCount = smallCount;
  if (smallCount) out.violations.push('smallTargets ' + JSON.stringify(small.slice(0, 8)));

  // Type floor: 12px, aria-hidden decoration exempt.
  const tiny = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || el.children.length > 0 || ariaHidden(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 12 && (el.textContent || '').trim()) {
      tiny.push({ el: label(el), fs: Math.round(fs * 10) / 10, text: (el.textContent || '').trim().slice(0, 30) });
    }
  }
  if (tiny.length) out.violations.push('tinyType ' + JSON.stringify(tiny.slice(0, 5)));

  // Approximate contrast (translucent backgrounds composited over --bg; the
  // room-light gradient is ignored). Informational: reported, never a fail.
  const parse = (c) => {
    const m = c && c.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(',').map((x) => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => { const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };
  const base = parse(getComputedStyle(document.body).backgroundColor) || { r: 11, g: 15, b: 20, a: 1 };
  const bgOf = (el) => {
    const layers = [];
    let n = el;
    while (n && n !== document.documentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0) layers.push(c);
      n = n.parentElement;
    }
    let bg = base;
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return bg;
  };
  const low = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || el.children.length > 0) continue;
    const t = (el.textContent || '').trim();
    if (!t) continue;
    const s = getComputedStyle(el);
    const fg = parse(s.color);
    if (!fg) continue;
    const fs = parseFloat(s.fontSize);
    const fw = parseInt(s.fontWeight, 10) || 400;
    const large = fs >= 24 || (fs >= 18.66 && fw >= 700);
    const bg = bgOf(el);
    const r = ratio(over(fg, bg), bg);
    if (r < (large ? 3 : 4.5)) low.push({ el: label(el), fs: Math.round(fs * 10) / 10, ratio: Math.round(r * 100) / 100, text: t.slice(0, 30) });
  }
  low.sort((a, b) => a.ratio - b.ratio);
  out.lowContrast = low.slice(0, 5);

  out.backdropBlurCount = [...document.querySelectorAll('body *')]
    .filter((el) => { const s = getComputedStyle(el); return (s.backdropFilter && s.backdropFilter !== 'none') || (s.webkitBackdropFilter && s.webkitBackdropFilter !== 'none'); }).length;
  out.animations = document.getAnimations().length;
  out.imagesNoAlt = [...document.querySelectorAll('img')].filter((i) => !i.alt).length;
  if (out.imagesNoAlt) out.violations.push('imagesNoAlt ' + out.imagesNoAlt);
  out.h1 = document.querySelectorAll('h1').length;
  if (out.h1 !== 1) out.violations.push('h1Count ' + out.h1);
  return out;
})()`;

async function auditRoute(browser, name, url) {
  for (const [width, vp] of [['desktop', DESKTOP], ['mobile', MOBILE]]) {
    const page = await browser.newPage({ viewport: vp });
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(1000);
      const res = await page.evaluate(AUDIT);
      console.log(JSON.stringify({ page: `${name}/${width}`, ...res }));
      if (res.violations?.length) process.exitCode = 1;
    } catch (err) {
      console.log(JSON.stringify({ page: `${name}/${width}`, error: err.message.split('\n')[0] }));
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
}

const { base, run } = parseArgs();

// Discover the run id from bootstrap so the probe works on any checkout's
// fixture; --run overrides.
let runId = run;
if (!runId) {
  try {
    const res = await fetch(`${base}/api/v1/bootstrap`);
    const caps = await res.json();
    runId = caps.latestRunId || '';
  } catch {
    runId = '';
  }
}

const routes = [
  ['home', `${base}/`],
  ...(runId ? [['slate', `${base}/runs/${runId}`]] : []),
  ['runs', `${base}/runs`],
  ['new-run', `${base}/runs/new`],
  ['compare', `${base}/compare`],
  ['saved-odds', `${base}/saved-odds`],
  ['settings', `${base}/settings`],
  ['analytics', `${base}/analytics`],
  ['review', `${base}/review`],
  ['intelligence', `${base}/parlay-intelligence`],
];

const browser = await chromium.launch();
for (const [name, url] of routes) await auditRoute(browser, name, url);
await browser.close();
console.log(process.exitCode ? 'PROBE: violations found' : 'PROBE: clean');
