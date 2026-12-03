import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSlates } from '../shared/compare-rows.js';
import type { LegacyRowDto, RowDto, SlateDto } from '../shared/contracts.js';

const structured: RowDto = {
  legacy: false,
  id: 'event-1:player_points:jaxson:dart:over',
  eventId: 'event-1',
  market: 'prop',
  matchup: 'Giants @ Patriots',
  team: 'New York Giants',
  opponent: 'New England Patriots',
  player: 'Jaxson Dart',
  side: 'Over',
  point: 25.5,
  kickoff: '2026-12-06T18:00:00Z',
  kickoffLabel: 'Sun Dec 6, 1:00 PM',
  book: 'fanduel',
  americanPrice: -110,
  priceText: '-110',
  implied: 0.524,
  action: 'lean',
  actionLabel: 'Review 0.55',
  slip: 'Lean Over 25.5',
  comment: 'supported',
  relevance: 0.9,
  verdict: 'supported',
  confidence: 0.55,
  confidenceMeaning: 'verification-confidence',
  eligibility: '',
  evidenceHash: 'hash-1',
  warning: null,
};

const slateWith = (rows: RowDto[], runId: string): SlateDto => ({
  runId,
  revision: 1,
  savedAt: '2026-12-03T12:00:00Z',
  status: 'succeeded',
  model: 'jev',
  modelLabel: 'Jev',
  oddsSource: 'books',
  oddsSourceLabel: 'All books',
  oddsDay: '2026-12-06',
  oddsAt: '2026-12-03T12:00:00Z',
  provenance: 'structured',
  sports: [{
    label: 'Football',
    leagues: [{
      label: 'NFL',
      short: 'NFL',
      games: { title: 'NFL', note: null, kind: 'games', rows: [], tickets: [], quoteAt: null, quoteAge: null, cached: null, sourceHealth: 'not-recorded', booksAnswered: null },
      props: { title: 'Props', note: null, kind: 'props', rows, tickets: [], quoteAt: null, quoteAge: null, cached: null, sourceHealth: 'not-recorded', booksAnswered: null },
    }],
  }],
  counts: { favorites: 0, take: 0, lean: 0, pass: 0, noCall: 0, tickets: 0, legacy: false },
  warnings: [],
});

const legacyRow: LegacyRowDto = {
  legacy: true,
  id: 'legacy-1',
  columns: ['Team', 'Date', 'Market', 'Price', 'Decision'],
  cells: ['Alpha', 'Sun Dec 6', 'points', '-110', 'Review 0.55'],
  team: 'Alpha',
  player: null,
  dateText: 'Sun Dec 6, 1:00 PM',
  lineText: '-110',
  marketText: 'points',
  decisionText: 'Review 0.55',
  slipText: 'Lean Alpha',
  commentText: 'supported',
};

test('props at the same number on different stats stay separate rows', () => {
  const points = { ...structured, id: 'event-1:player_points:jaxson:dart:over' };
  const assists = { ...structured, id: 'event-1:player_assists:jaxson:dart:over' };
  const left = slateWith([points], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([assists], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 2);
  assert.equal(compared.rows.every((row) => row.state === 'one-missing'), true);
});

test('an over on one save meets an under on the other', () => {
  const over = { ...structured };
  const under = { ...structured, side: 'Under' as const, slip: 'Lean Under 25.5' };
  const left = slateWith([over], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([under], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 1);
  assert.equal(compared.rows[0]?.state, 'different-line');
  assert.match(compared.rows[0]?.note ?? '', /differs/);
});

test('a legacy save beside a structured save still shows its rows', () => {
  const legacySlate: SlateDto = {
    ...slateWith([], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'),
    provenance: 'legacy',
    sports: [{
      label: 'Football',
      leagues: [{
        label: 'NFL',
        short: 'NFL',
        games: { title: 'NFL', note: null, kind: 'games', rows: [], tickets: [], quoteAt: null, quoteAge: null, cached: null, sourceHealth: 'not-recorded', booksAnswered: null },
        props: { title: 'Props', note: null, kind: 'props', rows: [legacyRow], tickets: [], quoteAt: null, quoteAge: null, cached: null, sourceHealth: 'not-recorded', booksAnswered: null },
      }],
    }],
    counts: { favorites: null, take: null, lean: null, pass: null, noCall: null, tickets: null, legacy: true },
  };
  const left = slateWith([structured], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const compared = compareSlates(left, legacySlate, { left: 'a', right: 'b' });
  const states = compared.rows.map((row) => row.state);
  // The structured row and the legacy row each appear; neither is dropped.
  assert.equal(states.filter((state) => state === 'one-missing').length, 2);
  assert.ok(compared.rows.every((row) => row.left || row.right));
});
