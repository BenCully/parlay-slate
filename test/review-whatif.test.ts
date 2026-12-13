import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { closeReviewDb } from '../review/db.js';
import { openReview } from '../review/import.js';
import { createLesson, setLessonStatus } from '../review/lessons.js';
import { writePlaybook } from '../review/playbook.js';
import { whatIf, type WhatIfLeg } from '../review/whatif.js';

test('what-if matches a hand-computed before and after', () => {
  const wins: WhatIfLeg[] = [0, 1, 2, 3].map((index) => ({
    legId: `w${index}`, result: 'win', action: 'take', american: 100, fairProb: 0.5, impliedProb: 0.5, modelProb: 0.5,
    sport: 'Football', implied: 0.5, day: '2026-01-01',
  }));
  const losses: WhatIfLeg[] = [0, 1, 2, 3].map((index) => ({
    legId: `l${index}`, result: 'loss', action: 'take', american: 100, fairProb: 0.5, impliedProb: 0.5, modelProb: 0.5,
    sport: 'Basketball', implied: 0.9, day: index < 2 ? '2026-01-01' : '2026-02-01',
  }));
  const result = whatIf([...wins, ...losses], [], { type: 'exclude-slice', sport: 'Basketball' }, '2026-02-01');
  assert.equal(result.before.netUnits, 0);
  assert.equal(result.before.hitRate, 0.5);
  assert.equal(result.after.netUnits, 4);
  assert.equal(result.after.hitRate, 1);
  assert.equal(result.nAffected, 4);
  assert.equal(result.holdout?.before.netUnits, -2);
  assert.equal(result.holdout?.after.netUnits, 0);
  assert.equal(result.holdout?.helped, true);
});

test('validated and applied lessons are rejected until their proof is present', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-lesson-'));
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  const id = createLesson(db, { title: 'Fade short prices', body: 'Skip implied at 0.80 or higher.', category: 'price-filter', targetArea: 'odds-filter' });
  assert.throws(() => setLessonStatus(db, id, 'validated'), /validation_json/);
  assert.throws(() => setLessonStatus(db, id, 'applied'), /applied_ref/);
  const out = join(root, 'PLAYBOOK.md');
  await writePlaybook(paths, out);
  const text = await readFile(out, 'utf8');
  assert.match(text, /Fade short prices/);
  assert.match(text, /## Open/);
  closeReviewDb(paths.reviewDb);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});
