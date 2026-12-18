import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
// PARLAY_E2E_PORT lets a second checkout run e2e beside another dev server.
const port = process.env.PARLAY_E2E_PORT?.trim() || '5173';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // One local API and one fake worker. Parallel browsers trip over the same run.
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${port}` },
  webServer: {
    command: 'node --disable-warning=ExperimentalWarning --import tsx scripts/demo.ts',
    cwd: root,
    url: `http://127.0.0.1:${port}`,
    env: { PARLAY_E2E_PORT: port },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
