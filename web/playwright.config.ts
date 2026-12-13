import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // One local API and one fake worker. Parallel browsers trip over the same run.
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5173' },
  webServer: {
    command: 'node --disable-warning=ExperimentalWarning --import tsx scripts/e2e-server.ts',
    cwd: root,
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
