import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(tmpdir(), `parlay-e2e-${process.pid}`);
await mkdir(join(root, 'runs'), { recursive: true });
await writeFile(join(root, 'runs', 'last-run.json'), JSON.stringify({
  savedAt: '2026-11-22T18:00:00.000Z',
  model: 'jev',
  oddsSource: 'books',
  title: 'NFL',
  groups: [[['Harbor FC', 'Sun Nov 22, 1:00 PM', '-150', '60.0%', 'Pass', 'Pass', 'Stored legacy row']]],
}, null, 2));

const env = {
  ...process.env,
  PORT: '8787',
  PARLAY_DATA_ROOT: root,
  PARLAY_DEV_ORIGIN: 'http://127.0.0.1:5173',
  PARLAY_ENGINE: 'fake',
  PARLAY_E2E: '1',
  TYPESAFE_API_KEY: 'synthetic-e2e-key',
  ODDS_CACHE_DIR: join(root, 'odds-cache'),
  ESPN_CACHE_DIR: join(root, 'espn-cache'),
};

const api = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env, stdio: 'inherit' });
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'web/vite.config.ts', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { env, stdio: 'inherit' });

function stop() {
  api.kill('SIGTERM');
  vite.kill('SIGTERM');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
api.on('exit', stop);
vite.on('exit', stop);
