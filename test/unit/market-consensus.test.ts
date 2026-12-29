import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { SlateSchema } from '../../shared/contracts.js';
import { loadSavedSlate, slateDto } from '../../shared/legacy.js';
import { implied, pointsOffMedian } from '../../shared/parlay-math.js';
import type { SavedDecision, SavedSlate } from '../../shared/saved-slate.js';
import { marketConsensus } from '../../slate/board/decisions.js';

function quote(book: string, americanPrice: number, point: number | null, market = 'moneyline') {
  return { market, book, americanPrice, point };
}

test('market consensus uses four books, two books, and omits a single book', () => {
  const four = marketConsensus({
    market: 'moneyline',
    point: null,
    book: 'FanDuel',
    americanPrice: -140,
    quotedAlternatives: [
      quote('FanDuel', -150, null),
      quote('FanDuel', -400, null),
      quote('DraftKings', -200, null),
      quote('BetMGM', 100, null),
      quote('Caesars', -110, null),
      quote('Hard Rock', -300, -3),
      quote('FanDuel', -130, null, 'spread'),
    ],
  });
  const probs = [-150, -200, 100, -110].map((price) => implied(price) ?? 0).sort((a, b) => a - b);
  assert.ok(four);
  assert.equal(four.books, 4);
  assert.equal(four.fairConsensus, null);
  assert.equal(four.medianImplied, (probs[1]! + probs[2]!) / 2);
  assert.equal(four.spreadImplied, probs[3]! - probs[0]!);

  const two = marketConsensus({
    market: 'moneyline',
    point: null,
    book: 'FanDuel',
    americanPrice: -150,
    quotedAlternatives: [quote('DraftKings', 100, null)],
  });
  const fan = implied(-150) ?? 0;
  const draft = implied(100) ?? 0;
  assert.deepEqual(two, {
    books: 2,
    medianImplied: (fan + draft) / 2,
    fairConsensus: null,
    spreadImplied: Math.abs(fan - draft),
  });

  assert.equal(
    marketConsensus({
      market: 'moneyline',
      point: null,
      book: 'FanDuel',
      americanPrice: -150,
      quotedAlternatives: [quote('FanDuel', -150, null)],
    }),
    undefined,
  );
  assert.equal(
    marketConsensus({
      market: 'spread',
      point: -3.5,
      book: 'FanDuel',
      americanPrice: -110,
      quotedAlternatives: [quote('FanDuel', -110, -3.5, 'spread'), quote('DraftKings', -115, -4, 'spread')],
    }),
    undefined,
  );
  assert.equal(
    marketConsensus({
      market: 'prop',
      point: 24.5,
      book: 'FanDuel',
      americanPrice: -120,
      quotedAlternatives: [],
    }),
    undefined,
  );
});

test('a book 3.2 points from the median is flagged and a smaller gap is not', () => {
  assert.equal(pointsOffMedian(0.632, 0.6), '3.2');
  assert.equal(pointsOffMedian(0.568, 0.6), '3.2');
  assert.equal(pointsOffMedian(0.63, 0.6), '3.0');
  assert.equal(pointsOffMedian(0.62, 0.6), null);
  assert.equal(pointsOffMedian(0.629, 0.6), null);
});

function decision(over: Partial<SavedDecision> = {}): SavedDecision {
  return {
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
    ...over,
  };
}

function slate(rows: SavedDecision[]): SavedSlate {
  return {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: rows },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
}

test('a bad consensus fails closed and a good one reaches the row', () => {
  const consensus = { books: 4, medianImplied: 0.55, fairConsensus: null, spreadImplied: 0.1 };
  const bad = loadSavedSlate(slate([decision({ consensus: { ...consensus, medianImplied: Number.NaN } })]));
  assert.equal(bad.ok, false);
  const missing = loadSavedSlate(
    slate([
      decision({ consensus: { books: 2, fairConsensus: null, spreadImplied: 0.1 } as SavedDecision['consensus'] }),
    ]),
  );
  assert.equal(missing.ok, false);

  const loaded = loadSavedSlate(slate([decision({ consensus }), decision({ id: 'alpha:prop', market: 'prop' })]));
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const dto = slateDto(loaded.slate, { runId: 'run_consensus01' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  const row = dto.sports[0]?.leagues[0]?.games.rows[0];
  if (!row || row.legacy) {
    assert.fail('expected a structured row');
    return;
  }
  assert.deepEqual(row.consensus, consensus);
  const older = dto.sports[0]?.leagues[0]?.games.rows[1];
  if (!older || older.legacy) {
    assert.fail('expected the older row');
    return;
  }
  assert.equal('consensus' in older, false);
});
