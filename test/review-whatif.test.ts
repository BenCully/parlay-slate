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
import { type WhatIfLeg, whatIf } from '../review/whatif.js';

test('what-if matches a hand-computed before and after', () => {
  const wins: WhatIfLeg[] = [0, 1, 2, 3].map((index) => ({
    legId: `w${index}`,
    result: 'win',
    action: 'take',
    american: 100,
    fairProb: 0.5,
    impliedProb: 0.5,
    modelProb: 0.5,
    sport: 'Football',
    implied: 0.5,
    day: '2026-01-01',
  }));
  const losses: WhatIfLeg[] = [0, 1, 2, 3].map((index) => ({
    legId: `l${index}`,
    result: 'loss',
    action: 'take',
    american: 100,
    fairProb: 0.5,
    impliedProb: 0.5,
    modelProb: 0.5,
    sport: 'Basketball',
    implied: 0.9,
    day: index < 2 ? '2026-01-01' : '2026-02-01',
  }));
  const result = whatIf([...wins, ...losses], [], { type: 'exclude-slice', sport: 'Basketball' }, '2026-01-15');
  assert.equal(result.before.netUnits, 0);
  assert.equal(result.before.hitRate, 0.5);
  assert.equal(result.after.netUnits, 4);
  assert.equal(result.after.hitRate, 1);
  assert.equal(result.nAffected, 4);
  assert.equal(result.holdout?.before.netUnits, -2);
  assert.equal(result.holdout?.after.netUnits, 0);
  assert.equal(result.holdout?.helped, false);
  assert.equal(result.holdout?.affected, 2);
});

test('an empty holdout, a tie, and a bad date do not count as helped', () => {
  const takes: WhatIfLeg[] = [];
  for (let index = 0; index < 12; index += 1) {
    takes.push({
      legId: `a${index}`,
      result: 'loss',
      action: 'take',
      american: -110,
      fairProb: 0.5,
      impliedProb: 0.5,
      modelProb: 0.5,
      sport: 'Soccer',
      day: '2026-03-01',
    });
  }
  for (let index = 0; index < 12; index += 1) {
    takes.push({
      legId: `b${index}`,
      result: index < 6 ? 'loss' : 'win',
      action: 'take',
      american: -110,
      fairProb: 0.5,
      impliedProb: 0.5,
      modelProb: 0.5,
      sport: 'Soccer',
      day: '2026-05-01',
    });
  }
  const rule = { type: 'exclude-slice' as const, sport: 'Soccer' };
  const empty = whatIf(takes, [], rule, '2026-06-01');
  assert.equal(empty.holdout?.helped, false);
  assert.equal(empty.holdout?.affected, 0);
  const malformed = whatIf(takes, [], rule, '9999');
  assert.equal(malformed.holdout?.helped, false);
  assert.equal(malformed.holdout?.affected, 0);
  const tied = whatIf(
    takes.map((leg) => ({ ...leg, sport: 'Football' })),
    [],
    rule,
    '2026-04-01',
  );
  assert.equal(tied.holdout?.helped, false);
});

test('validated and applied lessons are rejected until their proof is present', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-lesson-'));
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  const id = createLesson(db, {
    title: 'Fade short prices',
    body: 'Skip implied at 0.80 or higher.',
    category: 'price-filter',
    targetArea: 'odds-filter',
  });
  assert.throws(() => setLessonStatus(db, id, 'validated'), /validation_json/);
  assert.throws(() => setLessonStatus(db, id, 'applied', { appliedRef: 'note' }), /LESSON_BAD_TRANSITION/);
  assert.throws(() => setLessonStatus(db, id, 'applied'), /LESSON_BAD_TRANSITION/);
  const out = join(root, 'PLAYBOOK.md');
  await writePlaybook(paths, out);
  const text = await readFile(out, 'utf8');
  assert.match(text, /Fade short prices/);
  assert.match(text, /## Open/);
  const helped = whatIf(sampleHoldout(), [], { type: 'exclude-slice', sport: 'Soccer' }, '2026-04-01');
  assert.equal(helped.holdout?.helped, true);
  assert.ok((helped.holdout?.affected ?? 0) >= 20);
  setLessonStatus(db, id, 'validated', { validation: helped });
  assert.throws(() => setLessonStatus(db, id, 'applied'), /applied_ref/);
  closeReviewDb(paths.reviewDb);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

function sampleHoldout(): WhatIfLeg[] {
  const legs: WhatIfLeg[] = [];
  for (let index = 0; index < 4; index += 1) {
    legs.push({
      legId: `early${index}`,
      result: 'win',
      action: 'take',
      american: 100,
      fairProb: 0.5,
      impliedProb: 0.5,
      modelProb: 0.5,
      sport: 'Football',
      day: '2026-03-01',
    });
  }
  for (let index = 0; index < 22; index += 1) {
    legs.push({
      legId: `late${index}`,
      result: 'loss',
      action: 'take',
      american: 100,
      fairProb: 0.5,
      impliedProb: 0.5,
      modelProb: 0.5,
      sport: 'Soccer',
      day: index === 21 ? '2026-05-01' : '2026-04-15',
    });
  }
  return legs;
}
