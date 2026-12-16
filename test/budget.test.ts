import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { directoryBytes } from '../server/budget.js';

test('directory bytes skip dotfiles and stop at the cap', async () => {
  const root = join(tmpdir(), `parlay-budget-${process.pid}`);
  await mkdir(join(root, 'keep'), { recursive: true });
  await writeFile(join(root, 'keep', 'slip.json'), 'x'.repeat(50));
  await writeFile(join(root, '.hidden'), 'y'.repeat(80));
  assert.equal(await directoryBytes(root, 1000), 50);
  assert.ok((await directoryBytes(root, 10)) >= 10);
});
