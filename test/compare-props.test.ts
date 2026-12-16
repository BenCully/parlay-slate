import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSlates } from '../shared/compare-rows.js';
import type { LegacyRowDto, RowDto, SlateDto } from '../shared/contracts.js';

const structured: RowDto = {
  legacy: false,
  id: 'event-1:player_points:jaxsondart:over',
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
  sports: [
    {
      label: 'Football',
      leagues: [
        {
          label: 'NFL',
          short: 'NFL',
          games: {
            title: 'NFL',
            note: null,
            kind: 'games',
            rows: [],
            tickets: [],
            quoteAt: null,
            quoteAge: null,
            cached: null,
            sourceHealth: 'not-recorded',
            booksAnswered: null,
          },
          props: {
            title: 'Props',
            note: null,
            kind: 'props',
            rows,
            tickets: [],
            quoteAt: null,
            quoteAge: null,
            cached: null,
            sourceHealth: 'not-recorded',
            booksAnswered: null,
          },
        },
      ],
    },
  ],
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
  const points = { ...structured, id: 'event-1:player_points:jaxsondart:over' };
  const assists = { ...structured, id: 'event-1:player_assists:jaxsondart:over' };
  const left = slateWith([points], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([assists], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 2);
  assert.equal(
    compared.rows.every((row) => row.state === 'one-missing'),
    true,
  );
  assert.equal(
    compared.rows.every((row) => row.agreed === false),
    true,
  );
  assert.equal(
    compared.rows.filter((row) => row.state === 'comparable' && row.agreed).length,
    compared.agreement.agreed,
  );
});

test('an over on one save meets an under on the other and scores a disagreement', () => {
  const over = { ...structured };
  const under = { ...structured, side: 'Under' as const, slip: 'Lean Under 25.5' };
  const left = slateWith([over], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([under], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 1);
  // The side flip stays joined on the shared number and counts as a
  // disagreement, not as a moved line.
  assert.equal(compared.rows[0]?.state, 'comparable');
  assert.match(compared.rows[0]?.note ?? '', /opposite sides/);
  assert.equal(compared.agreement.comparable, 1);
  assert.equal(compared.agreement.agreed, 0);
  assert.equal(compared.agreement.rate, 0);
  assert.equal(compared.rows[0]?.agreed, false);
  assert.equal(
    compared.rows.filter((row) => row.state === 'comparable' && row.agreed).length,
    compared.agreement.agreed,
  );
});

test('two no-line props do not collide and do not blank the agreement rate', () => {
  const missing = (team: string, eventId: string): RowDto => ({
    ...structured,
    id: `${team}:rushing_yards:missing`,
    eventId,
    team,
    player: null,
    side: null,
    point: null,
    americanPrice: null,
    priceText: null,
    implied: null,
    action: 'no-line',
    actionLabel: 'No line',
    slip: 'Pass',
    relevance: null,
    verdict: null,
    confidence: null,
    evidenceHash: null,
  });
  const giants = missing('New York Giants', 'event-1');
  const jets = missing('New York Jets', 'event-2');
  const withHash = { ...structured, evidenceHash: 'hash-2' };
  // Both saves carry the same two no-line rows plus one priced row with
  // matching evidence on both sides.
  const left = slateWith([giants, jets, withHash], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([giants, jets, withHash], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  // The two no-line rows keep their own identities instead of sharing one.
  assert.equal(compared.rows.length, 3);
  assert.ok(compared.rows.every((row) => row.state === 'comparable'));
  // The rows without an evidence hash do not withhold the slate-wide rate.
  assert.equal(compared.agreement.comparable, 3);
  assert.equal(compared.agreement.agreed, 3);
  assert.equal(compared.agreement.rate, 1);
  assert.equal(compared.agreement.reason, null);
});

test('two stored hashes that differ still leave the rate for the rows that match', () => {
  const left = slateWith([{ ...structured, evidenceHash: 'hash-a' }], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([{ ...structured, evidenceHash: 'hash-b' }], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows[0]?.state, 'different-evidence');
  assert.equal(compared.agreement.rate, null);
  assert.match(compared.agreement.reason ?? '', /different evidence/);
});

test('a legacy save beside a structured save still shows its rows', () => {
  const legacySlate: SlateDto = {
    ...slateWith([], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'),
    provenance: 'legacy',
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: {
              title: 'NFL',
              note: null,
              kind: 'games',
              rows: [],
              tickets: [],
              quoteAt: null,
              quoteAge: null,
              cached: null,
              sourceHealth: 'not-recorded',
              booksAnswered: null,
            },
            props: {
              title: 'Props',
              note: null,
              kind: 'props',
              rows: [legacyRow],
              tickets: [],
              quoteAt: null,
              quoteAge: null,
              cached: null,
              sourceHealth: 'not-recorded',
              booksAnswered: null,
            },
          },
        ],
      },
    ],
    counts: {
      favorites: null,
      take: null,
      lean: null,
      pass: null,
      noCall: null,
      tickets: null,
      legacy: true,
    },
  };
  const left = slateWith([structured], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const compared = compareSlates(left, legacySlate, { left: 'a', right: 'b' });
  const states = compared.rows.map((row) => row.state);
  // The structured row and the legacy row each appear; neither is dropped.
  assert.equal(states.filter((state) => state === 'one-missing').length, 2);
  assert.ok(compared.rows.every((row) => row.left || row.right));
});

test('an old save with a truncated eventId pairs with a full-eventId row on the intact id', () => {
  const composite = 'fd=10,dk=20,mgm=6:44037,czr=';
  const truncated = 'fd=10,dk=20,mgm=6';
  const id = `${composite}:player_points:jaxsondart:over`;
  const oldRow: RowDto = { ...structured, id, eventId: truncated };
  const newRow: RowDto = { ...structured, id, eventId: composite };
  const left = slateWith([oldRow], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([newRow], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 1);
  assert.equal(compared.rows[0]?.state, 'comparable');
  assert.equal(compared.agreement.comparable, 1);
});

test('different stats on composite ids stay separate', () => {
  const composite = 'fd=10,dk=20,mgm=6:44037,czr=';
  const points: RowDto = {
    ...structured,
    id: `${composite}:player_points:jaxsondart:over`,
    eventId: composite,
  };
  const assists: RowDto = {
    ...structured,
    id: `${composite}:player_assists:jaxsondart:over`,
    eventId: composite,
  };
  const left = slateWith([points], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([assists], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 2);
  assert.equal(
    compared.rows.every((row) => row.state === 'one-missing'),
    true,
  );
});

test('two missing rows for one team and event with different labels stay distinct', () => {
  const missing = (label: string): RowDto => ({
    ...structured,
    id: `New York Giants:${label}:missing`,
    eventId: 'event-1',
    team: 'New York Giants',
    player: null,
    side: null,
    point: null,
    americanPrice: null,
    priceText: null,
    implied: null,
    action: 'no-line',
    actionLabel: 'No line',
    slip: 'Pass',
    relevance: null,
    verdict: null,
    confidence: null,
    evidenceHash: null,
  });
  const rushing = missing('Rushing Yards');
  const receiving = missing('Receiving Yards');
  const left = slateWith([rushing, receiving], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([rushing, receiving], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 2);
  assert.ok(compared.rows.every((row) => row.state === 'comparable'));
  assert.equal(
    compared.rows.some((row) => row.state === 'ambiguous'),
    false,
  );
});

test('a comparable row with the same action on both saves is agreed', () => {
  const left = slateWith([{ ...structured }], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([{ ...structured }], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 1);
  assert.equal(compared.rows[0]?.state, 'comparable');
  assert.equal(compared.rows[0]?.agreed, true);
  assert.equal(compared.agreement.comparable, 1);
  assert.equal(compared.agreement.agreed, 1);
  assert.equal(
    compared.rows.filter((row) => row.state === 'comparable' && row.agreed).length,
    compared.agreement.agreed,
  );
});

test('a comparable row whose actions differ is not agreed', () => {
  const left = slateWith([{ ...structured }], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([{ ...structured, action: 'take' as const }], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 1);
  assert.equal(compared.rows[0]?.state, 'comparable');
  assert.match(compared.rows[0]?.note ?? '', /actions differ/);
  assert.equal(compared.rows[0]?.agreed, false);
  assert.equal(compared.agreement.comparable, 1);
  assert.equal(compared.agreement.agreed, 0);
  assert.equal(
    compared.rows.filter((row) => row.state === 'comparable' && row.agreed).length,
    compared.agreement.agreed,
  );
});

test('a different-line row is not agreed', () => {
  const left = slateWith([{ ...structured }], 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const right = slateWith([{ ...structured, priceText: '-120' }], 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const compared = compareSlates(left, right, { left: 'a', right: 'b' });
  assert.equal(compared.rows.length, 1);
  assert.equal(compared.rows[0]?.state, 'different-line');
  assert.equal(compared.rows[0]?.agreed, false);
  assert.equal(compared.agreement.comparable, 0);
  assert.equal(
    compared.rows.filter((row) => row.state === 'comparable' && row.agreed).length,
    compared.agreement.agreed,
  );
});
