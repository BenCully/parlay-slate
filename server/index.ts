import { fileURLToPath } from 'node:url';
import { offlineMode } from '../core/network.js';
import { assertTailnetBase } from '../decisions/judge.js';
import { createApp } from './app.js';
import { assertExposure } from './exposure.js';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST?.trim() || '127.0.0.1';
const publicHost = process.env.PARLAY_PUBLIC_HOST?.trim() ?? '';
const exposure = assertExposure({ host, publicHost });
if (!exposure.ok) {
  console.error(exposure.message);
  process.exit(1);
}
if (process.env.AUTOJEV_URL?.trim()) {
  try {
    await assertTailnetBase(process.env.AUTOJEV_URL.trim());
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'AUTOJEV_URL was rejected.');
    process.exit(1);
  }
}
const compiled = !import.meta.url.endsWith('.ts');
const webRoot = compiled ? fileURLToPath(new URL('../web', import.meta.url)) : null;
const app = await createApp({
  webRoot,
  cognito: exposure.cognito,
  accountEmails: exposure.accountEmails,
});
await app.listen({ host, port });
const shown = app.server.address();
const actual = shown && typeof shown === 'object' ? shown.port : port;
console.log(`Parlay Slate is at http://${host}:${actual}`);
console.log(`Offline mode: ${offlineMode() ? 'on' : 'off'}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}
