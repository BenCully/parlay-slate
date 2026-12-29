import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { compareSlates } from '../shared/compare-rows.js';
import { CompareSchema, SlateSchema } from '../shared/contracts.js';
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

test('a saved-day odds fallback is marked apart from a recorded odds day', () => {
  const fallback = slateDto(legacyTop, { runId: 'file_0123456789abcdef01234567' });
  assert.equal(fallback.oddsDay, '2026-11-15');
  assert.equal(fallback.oddsDayFromSavedAt, true);
  const explicit = slateDto({ ...legacyTop, oddsDay: '2026-11-14' }, { runId: 'file_0123456789abcdef01234567' });
  assert.equal(explicit.oddsDay, '2026-11-14');
  assert.equal(explicit.oddsDayFromSavedAt, undefined);
  const captured = slateDto(
    { ...legacyTop, oddsAt: '2026-11-15T18:00:00Z' },
    { runId: 'file_0123456789abcdef01234567' },
  );
  assert.equal(captured.oddsDay, '2026-11-15');
  assert.equal(captured.oddsDayFromSavedAt, undefined);
  assert.equal(Value.Check(SlateSchema, fallback), true);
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
  const later = {
    ...decision,
    id: 'alpha-2',
    eventId: 'event-nov-29',
    kickoff: '2026-11-29T18:00:00Z',
  };
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    oddsSource: 'books',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: [decision] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const other: SavedSlate = {
    ...saved,
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: [later] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const left = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  const right = slateDto(other, { runId: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' });
  assert.equal(Value.Check(SlateSchema, left), true);
  // No board recorded source coverage, so the books warning still fires.
  assert.equal(
    left.warnings.some((warning) => warning.includes('Which books answered was not recorded')),
    true,
  );
  const compared = compareSlates(left, right, { left: 'nov21', right: 'nov29' });
  assert.equal(Value.Check(CompareSchema, compared), true);
  assert.ok(compared.rows.length > 0);
  assert.ok(compared.rows.every((row) => 'agreed' in row && typeof row.agreed === 'boolean'));
  assert.ok(compared.rows.every((row) => row.agreed === false));
  assert.equal(
    compared.rows.some((row) => row.state === 'comparable' && row.left && row.right),
    false,
  );
  assert.ok(compared.rows.every((row) => row.state === 'one-missing' || row.state === 'ambiguous'));
});

test('a v1 save with zero rows is structured with zero counts and no decision-text warning', () => {
  const saved: SavedSlate = {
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
            games: { title: 'NFL', groups: [] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  assert.equal(dto.provenance, 'structured');
  assert.deepEqual(dto.counts, {
    favorites: 0,
    take: 0,
    lean: 0,
    pass: 0,
    noCall: 0,
    tickets: 0,
    legacy: false,
  });
  assert.equal(
    dto.warnings.some((warning) => warning.includes('stores decision text')),
    false,
  );
});

test('an identical zero-row save without schemaVersion stays legacy with null counts and the warning', () => {
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  assert.equal(dto.provenance, 'legacy');
  assert.deepEqual(dto.counts, {
    favorites: null,
    take: null,
    lean: null,
    pass: null,
    noCall: null,
    tickets: null,
    legacy: true,
  });
  assert.equal(
    dto.warnings.some((warning) => warning.includes('stores decision text')),
    true,
  );
});

test('a v1 save with text group rows still stays legacy', () => {
  const saved: SavedSlate = {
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
            games: {
              title: 'NFL',
              groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored note']]],
            },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  assert.equal(dto.provenance, 'legacy');
  assert.deepEqual(dto.counts, {
    favorites: null,
    take: null,
    lean: null,
    pass: null,
    noCall: null,
    tickets: null,
    legacy: true,
  });
  assert.equal(
    dto.warnings.some((warning) => warning.includes('stores decision text')),
    true,
  );
});

test('provenance fields pass through to the DTO and malformed alternatives are filtered', () => {
  const baseDecision: SavedDecision = {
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
  const goodAlt = {
    market: 'spread' as const,
    side: 'Alpha -3.5',
    book: 'DraftKings',
    americanPrice: 110,
    point: -3.5,
  };
  const fullDecision: SavedDecision = {
    ...baseDecision,
    marketKey: 'moneyline',
    quoteAt: '2026-11-21T12:00:00Z',
    quoteState: 'live',
    quotedAlternatives: [
      goodAlt,
      { market: 'prop', side: 'Alpha -3.5', book: 'BetMGM', americanPrice: 100, point: -3.5 },
      { market: 'total', side: 42, book: 'Caesars', americanPrice: 100, point: 44.5 },
    ] as unknown as SavedDecision['quotedAlternatives'],
    evidenceObservedAt: '2026-11-21T11:00:00Z',
    evidenceCutoff: '2026-11-21T17:30:00Z',
    provider: 'jev',
    providerModel: 'jev-test-model',
    promptVersion: 'decision-v3',
    probabilities: { supported: 0.72, contradicted: 0.18, unsupported: 0.1, unheardOf: 0.99 },
    chosenProbability: 0.72,
    gates: { favoriteMin: 0.6, rerankMin: 0.6, topK: 8, verifyMin: 0.8 },
    dropReason: 'cap',
    marketOpen: {
      provider: 'DraftKings',
      market: 'moneyline',
      openPrice: -365,
      openPoint: null,
      currentPrice: -345,
      currentPoint: null,
      observedAt: '2026-12-28T18:00:00.000Z',
    },
    officials: [
      { name: 'Scott Foster', position: 'Crew Chief' },
      { name: '  ', position: 'Referee' },
      { name: 'James Capers', position: null },
      { name: 'Nope', position: 4 },
    ] as unknown as SavedDecision['officials'],
  };
  const propsDecision: SavedDecision = {
    ...baseDecision,
    id: 'alpha:player-points',
    market: 'prop',
    player: 'Alpha Player',
    side: 'Over',
    point: 24.5,
    gates: { favoriteMin: null, rerankMin: null, topK: null, verifyMin: 0.8 },
    probabilities: { unheardOf: 0.5 },
  };
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    oddsSource: 'books',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: {
              title: 'NFL',
              groups: [],
              decisions: [fullDecision],
              availability: 'ready',
              sourceCoverage: {
                configured: 'books',
                used: 'books',
                attempted: ['FanDuel', 'DraftKings', 'BetMGM', 'Caesars', 'Hard Rock'],
                answered: ['FanDuel', 'DraftKings'],
                empty: ['BetMGM'],
                unsupported: ['Caesars'],
                failed: ['Hard Rock'],
                reason: 'BetMGM did not post a line for this league.',
                at: '2026-11-21T12:00:00.000Z',
              },
            },
            props: {
              title: 'Props',
              groups: [],
              decisions: [propsDecision],
              availability: 'empty',
            },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  // The malformed alternatives are filtered out, so the DTO still seals.
  assert.equal(Value.Check(SlateSchema, dto), true);
  const games = dto.sports[0]?.leagues[0]?.games;
  const row = games?.rows[0];
  if (!row || row.legacy) {
    assert.fail('expected a structured games row');
    return;
  }
  assert.deepEqual(row.probabilities, { supported: 0.72, contradicted: 0.18, unsupported: 0.1 });
  assert.equal(row.chosenProbability, 0.72);
  assert.deepEqual(row.gates, { favoriteMin: 0.6, rerankMin: 0.6, topK: 8, verifyMin: 0.8 });
  assert.equal(row.gates?.favoriteMin, 0.6);
  assert.equal(row.dropReason, 'cap');
  assert.equal(row.quoteAt, '2026-11-21T12:00:00Z');
  assert.equal(row.quoteState, 'live');
  assert.deepEqual(row.quotedAlternatives, [goodAlt]);
  assert.equal(row.evidenceObservedAt, '2026-11-21T11:00:00Z');
  assert.equal(row.evidenceCutoff, '2026-11-21T17:30:00Z');
  assert.equal(row.provider, 'jev');
  assert.equal(row.providerModel, 'jev-test-model');
  assert.equal(row.promptVersion, 'decision-v3');
  assert.equal(row.marketKey, 'moneyline');
  assert.equal(row.marketOpen?.openPrice, -365);
  assert.equal(row.marketOpen?.currentPrice, -345);
  assert.equal(row.marketOpen?.provider, 'DraftKings');
  assert.deepEqual(row.officials, [
    { name: 'Scott Foster', position: 'Crew Chief' },
    { name: 'James Capers', position: null },
  ]);
  assert.equal(games?.sourceHealth, 'recorded');
  assert.deepEqual(games?.booksAnswered, ['FanDuel', 'DraftKings']);
  assert.deepEqual(games?.booksEmpty, ['BetMGM']);
  assert.deepEqual(games?.booksUnsupported, ['Caesars']);
  assert.deepEqual(games?.booksFailed, ['Hard Rock']);
  assert.equal(games?.sourceUsed, 'books');
  assert.equal(games?.coverageReason, 'BetMGM did not post a line for this league.');
  assert.equal(games?.availability, 'ready');
  // A board recorded coverage, so the books warning does not fire.
  assert.equal(
    dto.warnings.some((warning) => warning.includes('Which books answered was not recorded')),
    false,
  );

  const props = dto.sports[0]?.leagues[0]?.props;
  const propRow = props?.rows[0];
  if (!propRow || propRow.legacy) {
    assert.fail('expected a structured props row');
    return;
  }
  assert.deepEqual(propRow.gates, {
    favoriteMin: null,
    rerankMin: null,
    topK: null,
    verifyMin: 0.8,
  });
  assert.equal(propRow.gates?.favoriteMin, null);
  // No picked probability keys and no other provenance: those fields stay absent.
  assert.equal('probabilities' in propRow, false);
  assert.equal('chosenProbability' in propRow, false);
  assert.equal('dropReason' in propRow, false);
  assert.equal('quoteAt' in propRow, false);
  assert.equal('quoteState' in propRow, false);
  assert.equal('quotedAlternatives' in propRow, false);
  assert.equal('provider' in propRow, false);
  assert.equal('marketKey' in propRow, false);
  assert.equal('marketOpen' in propRow, false);
  assert.equal('officials' in propRow, false);
  assert.equal(props?.sourceHealth, 'not-recorded');
  assert.equal(props?.booksAnswered, null);
  assert.equal(props && 'booksEmpty' in props, false);
  assert.equal(props && 'booksUnsupported' in props, false);
  assert.equal(props && 'booksFailed' in props, false);
  assert.equal(props && 'sourceUsed' in props, false);
  assert.equal(props && 'coverageReason' in props, false);
  assert.equal(props?.availability, 'empty');
});

test('oversized or invalid provenance strings are truncated, whitelisted, or omitted so the DTO seals', () => {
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
    providerModel: 'm'.repeat(150),
    dropReason: 'bogus' as SavedDecision['dropReason'],
    quoteState: 'stale' as SavedDecision['quoteState'],
    quoteAt: 'q'.repeat(41),
    marketKey: 'k'.repeat(150),
  };
  const saved: SavedSlate = {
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
            games: { title: 'NFL', groups: [], decisions: [decision] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  const row = dto.sports[0]?.leagues[0]?.games.rows[0];
  if (!row || row.legacy) {
    assert.fail('expected a structured games row');
    return;
  }
  assert.equal(row.providerModel?.length, 120);
  assert.equal(row.marketKey?.length, 120);
  assert.equal('dropReason' in row, false);
  assert.equal('quoteState' in row, false);
  assert.equal('quoteAt' in row, false);
});

test('source coverage lists are filtered, sliced, and truncated so the DTO seals', () => {
  const longLabel = 'L'.repeat(50);
  const saved: SavedSlate = {
    savedAt: '2026-11-21T12:00:00.000Z',
    schemaVersion: 1,
    model: 'jev',
    oddsSource: 'books',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: {
              title: 'NFL',
              groups: [],
              sourceCoverage: {
                configured: 'books',
                used: 'u'.repeat(50),
                attempted: ['FanDuel', 'DraftKings', 'BetMGM', 'Caesars', 'Hard Rock'],
                // A non-string entry is dropped before slicing; 9 string entries
                // slice to 8 and the over-long label truncates to 40 chars.
                answered: [
                  'FanDuel',
                  42,
                  'DraftKings',
                  longLabel,
                  'Book 4',
                  'Book 5',
                  'Book 6',
                  'Book 7',
                  'Book 8',
                  'Book 9',
                ] as unknown as string[],
                empty: ['BetMGM'],
                unsupported: ['Caesars'],
                failed: ['Hard Rock', longLabel, 'Book 3', 'Book 4', 'Book 5', 'Book 6', 'Book 7', 'Book 8', 'Book 9'],
                reason: `BetMGM did not post a line. ${'x'.repeat(450)}`,
                at: '2026-11-21T12:00:00.000Z',
              },
            },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  const board = dto.sports[0]?.leagues[0]?.games;
  assert.ok(board);
  if (!board) return;
  assert.equal(board.sourceHealth, 'recorded');
  assert.deepEqual(board.booksAnswered, [
    'FanDuel',
    'DraftKings',
    'L'.repeat(40),
    'Book 4',
    'Book 5',
    'Book 6',
    'Book 7',
    'Book 8',
  ]);
  assert.equal(board.booksAnswered?.length, 8);
  assert.equal(board.booksAnswered?.[2]?.length, 40);
  assert.deepEqual(board.booksEmpty, ['BetMGM']);
  assert.deepEqual(board.booksUnsupported, ['Caesars']);
  assert.deepEqual(board.booksFailed, [
    'Hard Rock',
    'L'.repeat(40),
    'Book 3',
    'Book 4',
    'Book 5',
    'Book 6',
    'Book 7',
    'Book 8',
  ]);
  assert.equal(board.booksFailed?.length, 8);
  assert.equal(board.booksFailed?.[1]?.length, 40);
  assert.equal(board.sourceUsed, 'u'.repeat(40));
  assert.equal(board.coverageReason?.length, 400);
  assert.equal(board.coverageReason?.startsWith('BetMGM did not post a line. '), true);

  const withoutCoverage = dto.sports[0]?.leagues[0]?.props;
  assert.ok(withoutCoverage);
  if (!withoutCoverage) return;
  assert.equal(withoutCoverage.sourceHealth, 'not-recorded');
  assert.equal(withoutCoverage.booksAnswered, null);
  assert.equal('booksEmpty' in withoutCoverage, false);
  assert.equal('booksUnsupported' in withoutCoverage, false);
  assert.equal('booksFailed' in withoutCoverage, false);
  assert.equal('sourceUsed' in withoutCoverage, false);
  assert.equal('coverageReason' in withoutCoverage, false);
});

test('a board note over the DTO cap is truncated so the DTO seals', () => {
  const saved: SavedSlate = {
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
            games: { title: 'NFL', groups: [], note: 'x'.repeat(4500) },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  const note = dto.sports[0]?.leagues[0]?.games.note;
  assert.ok(note);
  assert.ok((note?.length ?? 0) <= 4000);
  assert.equal(note?.length, 4000);
  assert.equal(note?.endsWith('…'), true);
});

test('providerConfidence passes through and stays absent when null, and ticket legs carry decisionId and phrase', () => {
  const baseDecision: SavedDecision = {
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
  const saved: SavedSlate = {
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
            games: {
              title: 'NFL',
              groups: [],
              decisions: [
                { ...baseDecision, providerConfidence: 0.37 },
                { ...baseDecision, id: 'beta:moneyline', team: 'Beta', providerConfidence: null },
              ],
              tickets: [
                {
                  id: 'ticket-1',
                  legs: [
                    {
                      decisionId: 'race1:sel-max:Max Verstappen',
                      eventId: 'race1:sel-max',
                      team: 'Max Verstappen',
                      book: 'FanDuel',
                      americanPrice: -150,
                      kickoff: '2026-11-21T18:00:00Z',
                      quoteAt: '2026-11-21T12:00:00Z',
                      phrase: 'to win the race',
                    },
                    {
                      decisionId: null,
                      eventId: 'event-nov-21',
                      team: 'Alpha',
                      book: 'FanDuel',
                      americanPrice: -140,
                      kickoff: '2026-11-21T18:00:00Z',
                    },
                  ],
                  marketProduct: 0.35,
                  decimalProduct: 2.86,
                  assumptions: ['The market product multiplies vig-included prices.'],
                  comment: 'each cleared 0.80',
                },
              ],
            },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const dto = slateDto(saved, { runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(Value.Check(SlateSchema, dto), true);
  const games = dto.sports[0]?.leagues[0]?.games;
  const rows = games?.rows ?? [];
  assert.equal(rows.length, 2);
  const [withConfidence, withoutConfidence] = rows;
  if (!withConfidence || withConfidence.legacy || !withoutConfidence || withoutConfidence.legacy) {
    assert.fail('expected structured games rows');
    return;
  }
  assert.equal(withConfidence.providerConfidence, 0.37);
  assert.equal('providerConfidence' in withoutConfidence, false);

  const ticket = games?.tickets[0];
  assert.ok(ticket);
  if (!ticket) return;
  assert.equal(ticket.legs[0]?.decisionId, 'race1:sel-max:Max Verstappen');
  assert.equal(ticket.legs[0]?.phrase, 'to win the race');
  assert.equal('decisionId' in (ticket.legs[1] ?? {}), false);
  assert.equal('phrase' in (ticket.legs[1] ?? {}), false);
  assert.equal(ticket.legs[0]?.quoteAt, '2026-11-21T12:00:00Z');
  assert.equal('quoteAt' in (ticket.legs[1] ?? {}), false);
  assert.equal(ticket.summary, 'Max Verstappen to win the race -150 + Alpha -140');
});
