// File-size budget (Phase 4 of docs/plans/agent-friendly-repo-plan.md):
// files should fit one read. Source files warn over 600 lines and fail
// over 900; test files fail over 1,500; any code line over 400 chars
// fails. Allow-listed files warn instead of failing and must be gone by
// their removal phase (Phase 5 splits the current offenders).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ALLOW = new Map([
  ['slate/board.ts', 'Phase 5'],
  ['props/board.ts', 'Phase 5'],
  ['odds/fanduel.ts', 'Phase 5'],
  ['server/review-routes.ts', 'Phase 5'],
  ['server/app.ts', 'Phase 5'],
  ['web/src/features/intelligence/ParlayIntelligenceView.tsx', 'Phase 5'],
  ['test/pure.test.ts', 'Phase 5'],
  ['test/board.test.ts', 'Phase 5'],
  ['test/pace.test.ts', 'Phase 5'],
]);

const SKIP = new Set(['node_modules', '.git', 'build', 'runs', 'snapshots', 'odds-cache', 'espn-cache', 'local-scratch', 'test-results']);
const root = process.cwd();

function isTestFile(rel) {
  return rel.startsWith('test/') || rel.startsWith('web/e2e/') || /\.test\./.test(rel) || /\.spec\./.test(rel);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

const failures = [];
for (const file of walk(root)) {
  const rel = relative(root, file);
  const lines = readFileSync(file, 'utf8').split('\n');
  const count = lines.length;
  const allowed = ALLOW.get(rel);
  const longLines = lines.filter((line) => line.length > 400).length;
  if (longLines > 0) failures.push(`${rel}: ${longLines} line(s) over 400 chars`);
  if (isTestFile(rel)) {
    if (count > 1500 && !allowed) failures.push(`${rel}: test file has ${count} lines (max 1500)`);
    else if (count > 1500) console.warn(`size-budget: ${rel} has ${count} lines (allow-listed until ${allowed})`);
  } else if (count > 900) {
    if (!allowed) failures.push(`${rel}: source file has ${count} lines (max 900)`);
    else console.warn(`size-budget: ${rel} has ${count} lines (allow-listed until ${allowed})`);
  } else if (count > 600) {
    console.warn(`size-budget: ${rel} has ${count} lines (warn over 600)`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`size-budget: ${failure}`);
  process.exit(1);
}
console.log('size-budget: ok');
