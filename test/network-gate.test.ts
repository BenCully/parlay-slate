// Phase 1 bypass guard (docs/plans/agent-friendly-repo-plan.md): paid
// endpoints may only be reached through the core/network.ts gate. A paid
// pattern outside the allow-list fails this test; every allow-listed file
// must also show its gate or oddsGet routing.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertNetworkAllowed, OfflineError } from '../core/network.js';

const SRC_DIRS = [
  'core',
  'decisions',
  'espn',
  'intelligence',
  'odds',
  'props',
  'review',
  'scripts',
  'server',
  'shared',
  'slate',
  'sports',
  'ui',
  'web/src',
  'weather',
];
const PATTERNS: Record<string, Record<string, string>> = {
  'api.typesafe': {},
  'the-odds-api.com': {
    'odds/cache.ts': 'cache-identity base URL; live reads delegate to the gated book clients',
    'props/board.ts': 'builds the URL handed to oddsGet',
    'slate/board/legs.ts': 'builds the URL handed to oddsGet',
  },
  'systemOne(': {
    'intelligence/judge.ts': 'inside jevClient, gated before TypeSafeClient construction',
  },
  'new TypeSafeClient': {
    'intelligence/judge.ts': 'inside jevClient, gated immediately before construction',
  },
  'createClient(': {
    'decisions/judge.ts': 'inside jevCall, gated immediately before construction',
  },
  // Curl subprocesses bypass fetch entirely (gate and preload trap), so the
  // two curl callers must gate at their entry points.
  'execFile(': {
    'odds/betmgm.ts': 'curlJson gates before spawning curl (cached session included)',
    'odds/hardrock.ts': 'fetchHardRockSelections gates before any curl',
  },
  'https.request': {
    'intelligence/url-guard.ts': 'guardedRequest gates on the production lookup path',
  },
  captureShareJson: {
    'intelligence/browser-resolver.ts': 'gates at entry before opening a browser',
    'intelligence/resolvers/index.ts': 'default capture delegates to the gated captureShareJson',
  },
  hardrocksportsbook: {
    'odds/hardrock.ts': 'fetchHardRockSelections gates before any curl',
    'shared/share-link.ts': 'host parsing only; fetches gate in url-guard',
  },
};

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(tsx?|mjs)$/.test(entry.name)) out.push(path);
    }
  };
  for (const dir of SRC_DIRS) walk(dir);
  return out.sort();
}

test('paid endpoints appear only in allow-listed, gated files', () => {
  const files = sourceFiles();
  const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
  for (const [pattern, allowed] of Object.entries(PATTERNS)) {
    for (const [file, body] of text) {
      if (!body.includes(pattern)) continue;
      assert.ok(
        file in allowed,
        `${file} contains ${pattern} outside the allow-list. Route it through core/network.ts (see docs/plans/agent-friendly-repo-plan.md Phase 1).`,
      );
    }
    for (const file of Object.keys(allowed)) {
      assert.ok(text.has(file), `allow-listed ${file} for ${pattern} no longer exists`);
    }
  }
  // The routing half of the contract: each construction/fetch point gates,
  // and the URL builders still hand their requests to oddsGet.
  const mustContain: Array<[string, string]> = [
    ['decisions/judge.ts', "assertNetworkAllowed('typesafe')"],
    ['decisions/autojev.ts', "assertNetworkAllowed('autojev')"],
    ['intelligence/judge.ts', "assertNetworkAllowed('typesafe')"],
    ['intelligence/judge.ts', "assertNetworkAllowed('autojev')"],
    ['odds/http.ts', "assertNetworkAllowed('odds')"],
    ['odds/draftkings.ts', "assertNetworkAllowed('odds')"],
    ['odds/betmgm.ts', "assertNetworkAllowed('odds')"],
    ['odds/hardrock.ts', "assertNetworkAllowed('odds')"],
    ['intelligence/url-guard.ts', "assertNetworkAllowed('odds')"],
    ['intelligence/browser-resolver.ts', "assertNetworkAllowed('odds')"],
    ['core/run.ts', 'assertNetworkAllowed('],
    ['server/jobs.ts', "'PARLAY_OFFLINE'"],
    ['espn/evidence.ts', "assertNetworkAllowed('espn')"],
    ['slate/board/legs.ts', 'oddsGet('],
    ['props/board.ts', 'oddsGet('],
  ];
  for (const [file, needle] of mustContain) {
    assert.ok(text.get(file)?.includes(needle), `${file} must contain ${needle}`);
  }
});

test('PARLAY_OFFLINE=1 blocks paid kinds with the documented message; ESPN needs its own flag', () => {
  const previousOffline = process.env.PARLAY_OFFLINE;
  const previousEspn = process.env.PARLAY_OFFLINE_ESPN;
  const previousWeather = process.env.PARLAY_OFFLINE_WEATHER;
  try {
    process.env.PARLAY_OFFLINE = '1';
    delete process.env.PARLAY_OFFLINE_ESPN;
    for (const kind of ['typesafe', 'autojev', 'odds'] as const) {
      assert.throws(
        () => assertNetworkAllowed(kind),
        (error: unknown) =>
          error instanceof OfflineError && error.message === 'Offline: paid calls are disabled (PARLAY_OFFLINE=1).',
      );
    }
    assertNetworkAllowed('espn');
    assertNetworkAllowed('weather');
    process.env.PARLAY_OFFLINE_ESPN = '1';
    assert.throws(() => assertNetworkAllowed('espn'), /PARLAY_OFFLINE_ESPN=1/);
    assertNetworkAllowed('weather');
    process.env.PARLAY_OFFLINE_WEATHER = '1';
    assert.throws(() => assertNetworkAllowed('weather'), /PARLAY_OFFLINE_WEATHER=1/);
    delete process.env.PARLAY_OFFLINE_WEATHER;
    process.env.PARLAY_OFFLINE = '0';
    delete process.env.PARLAY_OFFLINE_ESPN;
    assertNetworkAllowed('typesafe');
  } finally {
    if (previousOffline == null) delete process.env.PARLAY_OFFLINE;
    else process.env.PARLAY_OFFLINE = previousOffline;
    if (previousEspn == null) delete process.env.PARLAY_OFFLINE_ESPN;
    else process.env.PARLAY_OFFLINE_ESPN = previousEspn;
    if (previousWeather == null) delete process.env.PARLAY_OFFLINE_WEATHER;
    else process.env.PARLAY_OFFLINE_WEATHER = previousWeather;
  }
});
