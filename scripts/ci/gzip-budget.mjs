// Gzip budgets for the built web chunks. Extracted from the CI heredoc
// (Phase 1 of docs/plans/agent-friendly-repo-plan.md) so local check:full
// and CI run exactly the same budgets. Requires build/web/assets to exist
// (run npm run build:web first).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = 'build/web/assets';
const files = readdirSync(dir).filter((name) => name.endsWith('.js'));
function gzip(name) { return gzipSync(readFileSync(join(dir, name))).length; }
const sized = files.map((name) => ({ name, bytes: gzip(name) })).sort((a, b) => b.bytes - a.bytes);
const main = sized[0];
// Classify by camelCase token, not substring: "CompareView" contains
// "review" as a substring (pa**reView**) and must never count toward
// the review budget again. ComparePage is "compare", ReviewPage and
// RunReviewPage are "review".
function chunkTokens(name) {
  const base = name.replace(/-[A-Za-z0-9_-]+\.js$/, '').replace(/\.js$/, '');
  return base.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean).map((token) => token.toLowerCase());
}
const sumToken = (token) => sized.filter((file) => chunkTokens(file.name).includes(token)).reduce((sum, file) => sum + file.bytes, 0);
const analyticsBytes = sumToken('analytics');
const reviewBytes = sumToken('review');
const compareBytes = sumToken('compare');
console.log(JSON.stringify({ main: main && main.bytes, analytics: analyticsBytes, review: reviewBytes, compare: compareBytes }));
// Ceilings: a chunk may shrink, never grow past its budget.
if (!main || main.bytes > 175000) throw new Error('main chunk gzip grew past 175 KB');
if (analyticsBytes > 35000) throw new Error('analytics gzip grew past 35 KB');
// Review chunks crossed 12 KB when the bug hunt added filter errors, the
// fetch-outcomes alert, and the derived-flip scorecard (measured 12008).
if (reviewBytes > 13000) throw new Error('review gzip grew past 13 KB');
if (compareBytes > 12000) throw new Error('compare gzip grew past 12 KB');
// Floors (UI-POLISH-PASS-PLAN V3): the opposite failure — a lazy chunk that
// collapsed toward zero means the split broke and its code moved into main.
// A deliberate diet lowers the floor in the same change.
if (main && main.bytes < 70000) throw new Error('main chunk gzip collapsed below 70 KB');
if (analyticsBytes < 4000) throw new Error('analytics gzip collapsed below 4 KB');
if (reviewBytes < 5000) throw new Error('review gzip collapsed below 5 KB');
if (compareBytes < 2000) throw new Error('compare gzip collapsed below 2 KB');
