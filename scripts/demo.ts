// Offline demo/e2e server (was scripts/e2e-server.ts): seeds saved runs in
// a temp data root and serves them on the fake engine. The playwright
// config spawns this file; `npm run demo` runs it for a person.
// PARLAY_E2E_PORT / PARLAY_E2E_API_PORT override the defaults (5173/8787)
// so a second server can run beside another checkout's dev server.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { envSnapshot, envValue, setEnv } from '../core/env.js';
import { STRUCTURED_ID, structuredSlateFixture } from './demo-fixtures.js';

setEnv('PARLAY_OFFLINE', '1');
const vitePort = envValue('PARLAY_E2E_PORT') || '5173';
const apiPort = envValue('PARLAY_E2E_API_PORT') || '8787';

const root = join(tmpdir(), `parlay-e2e-${process.pid}`);
await mkdir(join(root, 'runs'), { recursive: true });
await writeFile(
  join(root, 'runs', 'last-run.json'),
  JSON.stringify(
    {
      savedAt: '2026-11-22T18:00:00.000Z',
      model: 'jev',
      oddsSource: 'books',
      title: 'NFL',
      groups: [[['Harbor FC', 'Sun Nov 22, 1:00 PM', '-150', '60.0%', 'Pass', 'Pass', 'Stored legacy row']]],
    },
    null,
    2,
  ),
);

const structuredSlate = structuredSlateFixture;
// FLOW-08: one saved-odds record so /saved-odds is populated on the fake
// engine and the odds-replay form prefill is e2e-reachable. The record shape
// and request string mirror a real books save: odds/cache.ts store() writes
// {savedAt, remaining, body, request, source} where request is
// oddsRequestKey()'s sorted path?query (apiKey stripped, commas %2C), and
// slate/board.ts always sends a commence window for an Eastern-day slate.
// The filename is the real cache name for that request:
// oddsCacheName(oddsRequestKey(request).hash, 'books').
// savedAt 2026-11-22T17:45Z is Nov 22 in America/New_York.
await mkdir(join(root, 'odds-cache'), { recursive: true });
await writeFile(
  join(root, 'odds-cache', 'books-b33907fe1ec731da9617.json'),
  `${JSON.stringify(
    {
      savedAt: '2026-11-22T17:45:00.000Z',
      remaining: null,
      body: [
        {
          id: 'e2e-event-1',
          commence_time: '2026-11-22T18:00:00Z',
          home_team: 'Inland Kings',
          away_team: 'Coastal Ravens',
          bookmakers: [
            {
              key: 'fanduel',
              title: 'FanDuel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'Coastal Ravens', price: -150 },
                    { name: 'Inland Kings', price: 130 },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'e2e-event-2',
          commence_time: '2026-11-22T21:30:00Z',
          home_team: 'Harbor FC',
          away_team: 'Gridiron Bears',
          bookmakers: [
            {
              key: 'fanduel',
              title: 'FanDuel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'Gridiron Bears', price: 180 },
                    { name: 'Harbor FC', price: -150 },
                  ],
                },
              ],
            },
          ],
        },
      ],
      request:
        '/v4/sports/americanfootball_nfl/odds?commenceTimeFrom=2026-11-22T05%3A00%3A00Z&commenceTimeTo=2026-11-23T05%3A00%3A00Z&markets=h2h%2Cspreads%2Ctotals&oddsFormat=american&regions=us',
      source: 'books',
    },
    null,
    2,
  )}\n`,
);

await mkdir(join(root, 'runs', 'history', STRUCTURED_ID), { recursive: true });
await writeFile(
  join(root, 'runs', 'history', STRUCTURED_ID, 'slate.json'),
  `${JSON.stringify(structuredSlate, null, 2)}\n`,
);
await writeFile(
  join(root, 'runs', 'history', STRUCTURED_ID, 'manifest.json'),
  `${JSON.stringify(
    {
      runId: STRUCTURED_ID,
      status: 'succeeded',
      options: { mode: 'current', model: 'jev', source: 'books' },
      startedAt: structuredSlate.startedAt,
      savedAt: structuredSlate.savedAt,
    },
    null,
    2,
  )}\n`,
);

const reviewDb = join(root, 'runs', 'review', 'parlay-review.sqlite');
setEnv('PARLAY_REVIEW_DB', reviewDb);
setEnv('PARLAY_DATA_ROOT', root);
const { importAll, openReview } = await import('../review/import.js');
const { overrideLeg } = await import('../review/service.js');
const { resolveDataPaths } = await import('../core/paths.js');
const reviewPaths = resolveDataPaths(root);
const review = openReview(reviewPaths);
if (review) {
  await importAll(reviewPaths, review);
  review.run(`UPDATE predicted_legs SET implied_prob = 0.76, confidence = 0.91 WHERE decision_id = 'e2e-ncaa-take'`);
  const graded = review.all<{ leg_id: string; decision_id: string }>(
    `SELECT leg_id, decision_id FROM predicted_legs WHERE decision_id IN ('e2e-ncaa-take', 'e2e-epl-take')`,
  );
  for (const row of graded) {
    overrideLeg(review, {
      legId: row.leg_id,
      result: row.decision_id === 'e2e-ncaa-take' ? 'loss' : 'win',
      note: 'Seeded final score for the local review screen.',
    });
  }
}

const env = {
  ...envSnapshot(),
  PORT: apiPort,
  PARLAY_DATA_ROOT: root,
  PARLAY_REVIEW_DB: reviewDb,
  PARLAY_DEV_ORIGIN: `http://127.0.0.1:${vitePort}`,
  PARLAY_API_ORIGIN: `http://127.0.0.1:${apiPort}`,
  PARLAY_ENGINE: 'fake',
  PARLAY_FAKE_MS: '4000',
  PARLAY_E2E: '1',
  TYPESAFE_API_KEY: 'synthetic-e2e-key',
  ODDS_CACHE_DIR: join(root, 'odds-cache'),
  ESPN_CACHE_DIR: join(root, 'espn-cache'),
};

const api = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
  env,
  stdio: 'inherit',
});
const vite = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    '--config',
    'web/vite.config.ts',
    '--host',
    '127.0.0.1',
    '--port',
    vitePort,
    '--strictPort',
  ],
  { env, stdio: 'inherit' },
);

function stop() {
  api.kill('SIGTERM');
  vite.kill('SIGTERM');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
api.on('exit', stop);
vite.on('exit', stop);
