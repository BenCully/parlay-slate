import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { type CatalogEntry, listCatalog, pageRuns } from '../server/catalog.js';
import { slateDto } from '../shared/legacy.js';
import type { SavedSlate } from '../shared/saved-slate.js';

const entry = (id: string): CatalogEntry => ({
  id,
  relativePath: `runs/${id}.json`,
  savedAt: null,
  invalid: false,
  summary: { id } as unknown as CatalogEntry['summary'],
});

test('paging starts the next page after the cursor instead of past it', () => {
  const entries = ['run_aaaa0001', 'run_aaaa0002', 'run_aaaa0003', 'run_aaaa0004', 'run_aaaa0005'].map(entry);
  const first = pageRuns(entries, null, 2);
  assert.deepEqual(
    first.runs?.map((run) => run.id),
    ['run_aaaa0001', 'run_aaaa0002'],
  );
  assert.equal(first.nextCursor, 'run_aaaa0002');
  const second = pageRuns(entries, 'run_aaaa0002', 2);
  assert.deepEqual(
    second.runs?.map((run) => run.id),
    ['run_aaaa0003', 'run_aaaa0004'],
  );
  assert.equal(second.nextCursor, 'run_aaaa0004');
  const third = pageRuns(entries, 'run_aaaa0004', 2);
  assert.deepEqual(
    third.runs?.map((run) => run.id),
    ['run_aaaa0005'],
  );
  assert.equal(third.nextCursor, null);
  const past = pageRuns(entries, 'run_aaaa0005', 2);
  assert.deepEqual(past.runs, []);
  assert.equal(past.nextCursor, null);
});

// Minimal valid save, same shape as test/api/http.test.ts. No oddsAt, so the
// summary's quoteAge stays null and repeat listings compare equal.
function slateJson(savedAt: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    savedAt,
    model: 'jev',
    oddsSource: 'books',
    title: 'NFL',
    groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored']]],
    ...extra,
  });
}

async function catalogRoot(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'parlay-catalog-'));
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
  return root;
}

test('listCatalog repeats equal summaries in savedAt order', async () => {
  const root = await catalogRoot({
    'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z'),
    'snapshots/late.json': slateJson('2026-11-15T19:00:00.000Z'),
    'snapshots/early.json': slateJson('2026-11-15T17:00:00.000Z'),
  });
  try {
    const paths = resolveDataPaths(root);
    const first = await listCatalog(paths);
    assert.deepEqual(
      first.map((entry) => entry.savedAt),
      ['2026-11-15T19:00:00.000Z', '2026-11-15T18:00:00.000Z', '2026-11-15T17:00:00.000Z'],
    );
    const second = await listCatalog(paths);
    assert.deepEqual(second, first);
    // Same object, not a re-parsed copy: the stat hit reused the entry.
    assert.equal(second[0], first[0]);
    assert.equal(second[0]?.summary.modelLabel, 'Jev');
    assert.equal(second[0]?.summary.sourceLabel, 'All books');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog picks up a rewritten file and drops a deleted one', async () => {
  const root = await catalogRoot({
    'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z'),
    'snapshots/gone.json': slateJson('2026-11-15T19:00:00.000Z'),
  });
  try {
    const paths = resolveDataPaths(root);
    const first = await listCatalog(paths);
    assert.equal(first.length, 2);

    // Different size (and stat), so the cached summary must not be reused.
    await writeFile(join(root, 'runs', 'last-run.json'), slateJson('2026-11-15T20:00:00.000Z', { padding: 'xxxx' }));
    await rm(join(root, 'snapshots', 'gone.json'));

    const second = await listCatalog(paths);
    assert.equal(second.length, 1);
    assert.equal(second[0]?.savedAt, '2026-11-15T20:00:00.000Z');
    assert.equal(second[0]?.relativePath, 'runs/last-run.json');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog flags an invalid file on every call until it is fixed', async () => {
  const root = await catalogRoot({
    'snapshots/bad.json': '{not json',
  });
  try {
    const paths = resolveDataPaths(root);
    const first = await listCatalog(paths);
    assert.equal(first.length, 1);
    assert.equal(first[0]?.invalid, true);
    assert.equal(first[0]?.summary.invalid, true);
    assert.equal(first[0]?.summary.warnings, 1);
    assert.equal(first[0]?.summary.status, 'failed');

    const second = await listCatalog(paths);
    assert.deepEqual(second, first);

    await writeFile(join(root, 'snapshots', 'bad.json'), slateJson('2026-11-15T21:00:00.000Z', { padding: 'xxxx' }));
    const fixed = await listCatalog(paths);
    assert.equal(fixed.length, 1);
    assert.equal(fixed[0]?.invalid, false);
    assert.equal(fixed[0]?.savedAt, '2026-11-15T21:00:00.000Z');
    assert.equal(fixed[0]?.summary.warnings, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog recomputes quoteAge on a cache hit instead of freezing it', async () => {
  const root = await catalogRoot({
    'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z', {
      oddsAt: '2026-11-15T18:00:00.000Z',
    }),
  });
  const realNow = Date.now;
  const previousStale = process.env.STALE_HOURS;
  delete process.env.STALE_HOURS;
  try {
    const paths = resolveDataPaths(root);
    Date.now = () => Date.parse('2026-11-15T18:10:00.000Z');
    const first = await listCatalog(paths);
    assert.equal(first[0]?.summary.quoteAge, '10 min old');
    // Same stat, so the entry is reused — but its age is relative to now.
    Date.now = () => Date.parse('2026-11-15T21:00:00.000Z');
    const second = await listCatalog(paths);
    assert.equal(second[0], first[0]);
    assert.equal(second[0]?.summary.quoteAge, '3 hr old');
  } finally {
    Date.now = realNow;
    if (previousStale === undefined) delete process.env.STALE_HOURS;
    else process.env.STALE_HOURS = previousStale;
    await rm(root, { recursive: true, force: true });
  }
});

function decision(
  id: string,
  market: string,
  action: string,
  usage?: { inputTokens: number | null; outputTokens: number | null } | null,
) {
  return {
    id,
    eventId: `evt-${id}`,
    market,
    matchup: 'Chiefs vs Bills',
    team: 'Chiefs',
    opponent: 'Bills',
    player: null,
    side: 'Chiefs',
    point: null,
    kickoff: '2026-11-15T18:00:00.000Z',
    book: 'FanDuel',
    americanPrice: -150,
    implied: 0.6,
    action,
    actionLabel: action,
    slip: `Take Chiefs ${id}`,
    comment: 'Stored comment.',
    relevance: 0.9,
    verdict: 'supported',
    confidence: 0.9,
    eligibility: 'eligible',
    evidenceHash: null,
    warning: null,
    ...(usage !== undefined ? { usage } : {}),
  };
}

test('listCatalog aggregates per-decision usage and attaches slate counts', async () => {
  const structured = {
    schemaVersion: 1,
    savedAt: '2026-11-15T18:00:00.000Z',
    status: 'succeeded',
    model: 'jev',
    oddsSource: 'books',
    title: 'Games',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: {
              title: 'Games',
              groups: [],
              decisions: [
                decision('d1', 'moneyline', 'take', { inputTokens: 100, outputTokens: 40 }),
                decision('d2', 'spread', 'lean', { inputTokens: 50, outputTokens: null }),
                decision('d3', 'total', 'pass', { inputTokens: null, outputTokens: 25 }),
                decision('d5', 'moneyline', 'dropped', null),
                decision('d6', 'spread', 'no-call'),
              ],
              tickets: [
                {
                  id: 'ticket-1',
                  legs: [
                    {
                      decisionId: 'd1',
                      eventId: 'evt-d1',
                      team: 'Chiefs',
                      book: 'FanDuel',
                      americanPrice: -150,
                      kickoff: '2026-11-15T18:00:00.000Z',
                    },
                  ],
                  marketProduct: 0.6,
                  decimalProduct: 1.67,
                  assumptions: [],
                  comment: null,
                },
              ],
            },
            props: {
              title: 'Props',
              groups: [],
              decisions: [decision('d4', 'prop', 'no-call', { inputTokens: null, outputTokens: null })],
            },
          },
        ],
      },
    ],
  };
  const inputOnly = {
    schemaVersion: 1,
    savedAt: '2026-11-15T19:00:00.000Z',
    status: 'succeeded',
    model: 'jev',
    oddsSource: 'books',
    title: 'Games',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: {
              title: 'Games',
              groups: [],
              decisions: [decision('i1', 'moneyline', 'take', { inputTokens: 10, outputTokens: null })],
            },
            props: {
              title: 'Props',
              groups: [],
              decisions: [decision('i2', 'prop', 'no-call', { inputTokens: null, outputTokens: null })],
            },
          },
        ],
      },
    ],
  };
  const root = await catalogRoot({
    'runs/last-run.json': JSON.stringify(structured),
    'snapshots/input-only.json': JSON.stringify(inputOnly),
    'snapshots/legacy.json': slateJson('2026-11-15T17:00:00.000Z'),
    'snapshots/bad.json': '{not json',
  });
  try {
    const entries = await listCatalog(resolveDataPaths(root));
    const byPath = (relativePath: string) => entries.find((entry) => entry.relativePath === relativePath);

    const main = byPath('runs/last-run.json');
    assert.ok(main);
    assert.equal(main.summary.usageKnown, true);
    // Input sums only the decisions that reported it; output likewise.
    assert.equal(main.summary.inputTokens, 150);
    assert.equal(main.summary.outputTokens, 65);
    assert.deepEqual(main.summary.counts, {
      favorites: 2,
      take: 1,
      lean: 1,
      pass: 2,
      noCall: 2,
      tickets: 1,
      legacy: false,
    });
    assert.deepEqual(main.summary.counts, slateDto(structured as unknown as SavedSlate, { runId: main.id }).counts);

    const onlyInput = byPath('snapshots/input-only.json');
    assert.ok(onlyInput);
    // A both-null usage object still marks usage known, but a field with no
    // reported value stays null instead of becoming a summed zero.
    assert.equal(onlyInput.summary.usageKnown, true);
    assert.equal(onlyInput.summary.inputTokens, 10);
    assert.equal(onlyInput.summary.outputTokens, null);
    assert.deepEqual(
      onlyInput.summary.counts,
      slateDto(inputOnly as unknown as SavedSlate, { runId: onlyInput.id }).counts,
    );

    const legacy = byPath('snapshots/legacy.json');
    assert.ok(legacy);
    assert.equal(legacy.summary.usageKnown, false);
    assert.equal(legacy.summary.inputTokens, null);
    assert.equal(legacy.summary.outputTokens, null);
    assert.deepEqual(legacy.summary.counts, {
      favorites: null,
      take: null,
      lean: null,
      pass: null,
      noCall: null,
      tickets: null,
      legacy: true,
    });

    const bad = byPath('snapshots/bad.json');
    assert.ok(bad);
    assert.equal(bad.invalid, true);
    assert.equal(bad.summary.usageKnown, false);
    assert.equal(bad.summary.inputTokens, null);
    assert.equal(bad.summary.outputTokens, null);
    assert.equal('counts' in bad.summary, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog does not leak cached summaries across roots', async () => {
  const first = await catalogRoot({ 'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z') });
  const second = await catalogRoot({ 'runs/last-run.json': slateJson('2026-11-15T19:00:00.000Z') });
  try {
    const firstList = await listCatalog(resolveDataPaths(first));
    const secondList = await listCatalog(resolveDataPaths(second));
    assert.equal(secondList[0]?.savedAt, '2026-11-15T19:00:00.000Z');
    assert.notEqual(secondList[0]?.id, firstList[0]?.id);
    assert.deepEqual(await listCatalog(resolveDataPaths(first)), firstList);
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});
