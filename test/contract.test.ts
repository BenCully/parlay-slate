import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { compareSlates } from '../shared/compare-rows.js';
import { SlateSchema } from '../shared/contracts.js';
import { loadSavedSlate, slateDto } from '../shared/legacy.js';
import type { SavedDecision, SavedSlate } from '../shared/saved-slate.js';

const legacyTop: SavedSlate = {
  savedAt: '2026-11-15T18:00:00.000Z',
  model: 'jev',
  title: 'NFL',
  groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored note']]],
};

test('a top-level NFL save stays legacy text', () => {
  const loaded = loadSavedSlate(legacyTop);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const dto = slateDto(loaded.slate, { runId: 'file_0123456789abcdef01234567' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  assert.equal(dto.provenance, 'legacy');
  assert.equal(dto.counts.take, null);
  const row = dto.sports[0]?.leagues[0]?.games.rows[0];
  assert.equal(row?.legacy, true);
  if (!row?.legacy) return;
  assert.equal(row.slipText, 'Take Chiefs -150');
  assert.equal(JSON.stringify(row).includes('americanPrice'), false);
  assert.equal(dto.sports[0]?.label, 'Football');
});

test('corrupt JSON is rejected and a nested save round-trips', () => {
  assert.equal(loadSavedSlate('nope').ok, false);
  assert.equal(loadSavedSlate({ savedAt: '2026-11-15T18:00:00.000Z', groups: 'bad' }).ok, false);
  const decision: SavedDecision = {
    id: 'alpha:moneyline',
    eventId: 'event-nov-21',
    market: 'moneyline',
    matchup: 'Alpha at Beta',
    team: 'Alpha',
    opponent: 'Beta',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-11-21T18:00:00Z',
    book: 'FanDuel',
    americanPrice: -140,
    implied: 0.583,
    action: 'take',
    actionLabel: 'Ready 0.91',
    slip: 'Take Alpha -140',
    comment: 'supported',
    relevance: 0.8,
    verdict: 'supported',
    confidence: 0.91,
    eligibility: 'clears 0.80',
    evidenceHash: 'aaaa1111',
    warning: null,
  };
  const later = { ...decision, id: 'alpha-2', eventId: 'event-nov-29', kickoff: '2026-11-29T18:00:00Z' };
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    oddsSource: 'books',
    title: 'NFL',
    groups: [],
    sports: [{
      label: 'Football',
      leagues: [{
        label: 'NFL',
        games: { title: 'NFL', groups: [], decisions: [decision] },
        props: { title: 'Props', groups: [] },
      }],
    }],
  };
  const other: SavedSlate = {
    ...saved,
    sports: [{
      label: 'Football',
      leagues: [{
        label: 'NFL',
        games: { title: 'NFL', groups: [], decisions: [later] },
        props: { title: 'Props', groups: [] },
      }],
    }],
  };
  const left = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  const right = slateDto(other, { runId: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' });
  assert.equal(Value.Check(SlateSchema, left), true);
  const compared = compareSlates(left, right, { left: 'nov21', right: 'nov29' });
  assert.equal(compared.rows.some((row) => row.state === 'comparable' && row.left && row.right), false);
  assert.ok(compared.rows.every((row) => row.state === 'one-missing' || row.state === 'ambiguous'));
});

test('a v1 save with zero rows is structured with zero counts and no decision-text warning', () => {
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{
      label: 'Football',
      leagues: [{
        label: 'NFL',
        games: { title: 'NFL', groups: [] },
        props: { title: 'Props', groups: [] },
      }],
    }],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  assert.equal(dto.provenance, 'structured');
  assert.deepEqual(dto.counts, { favorites: 0, take: 0, lean: 0, pass: 0, noCall: 0, tickets: 0, legacy: false });
  assert.equal(dto.warnings.some((warning) => warning.includes('stores decision text')), false);
});

test('an identical zero-row save without schemaVersion stays legacy with null counts and the warning', () => {
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{
      label: 'Football',
      leagues: [{
        label: 'NFL',
        games: { title: 'NFL', groups: [] },
        props: { title: 'Props', groups: [] },
      }],
    }],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  assert.equal(dto.provenance, 'legacy');
  assert.deepEqual(dto.counts, { favorites: null, take: null, lean: null, pass: null, noCall: null, tickets: null, legacy: true });
  assert.equal(dto.warnings.some((warning) => warning.includes('stores decision text')), true);
});

test('a v1 save with text group rows still stays legacy', () => {
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [{
      label: 'Football',
      leagues: [{
        label: 'NFL',
        games: { title: 'NFL', groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored note']]] },
        props: { title: 'Props', groups: [] },
      }],
    }],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  assert.equal(dto.provenance, 'legacy');
  assert.deepEqual(dto.counts, { favorites: null, take: null, lean: null, pass: null, noCall: null, tickets: null, legacy: true });
  assert.equal(dto.warnings.some((warning) => warning.includes('stores decision text')), true);
});
