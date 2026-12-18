import assert from 'node:assert/strict';
import test from 'node:test';
import { groupClaimsByBatch } from '../slate/board/index.js';

test('game claims share one verify group and props stay in slices of 50', () => {
  const games = groupClaimsByBatch([
    { id: 'a', claim: 'a', evidence: 'a', batchKey: 'g1' },
    { id: 'b', claim: 'b', evidence: 'b', batchKey: 'g2' },
    { id: 'a:spread', claim: 's', evidence: 's', batchKey: 'g1' },
    { id: 'a:over', claim: 'o', evidence: 'o', batchKey: 'g1' },
    { id: 'a:under', claim: 'u', evidence: 'u', batchKey: 'g1' },
  ]);
  assert.equal(games.length, 2);
  assert.deepEqual(
    games[0]?.map((claim) => claim.id),
    ['a', 'a:spread', 'a:over', 'a:under'],
  );
  assert.deepEqual(
    games[1]?.map((claim) => claim.id),
    ['b'],
  );
  const props = Array.from({ length: 51 }, (_, index) => ({
    id: `p${index}`,
    claim: 'c',
    evidence: 'e',
  }));
  const slices = groupClaimsByBatch(props);
  assert.equal(slices.length, 2);
  assert.equal(slices[0]?.length, 50);
  assert.equal(slices[1]?.length, 1);
});
