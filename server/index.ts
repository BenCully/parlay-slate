import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST?.trim() || '127.0.0.1';
const compiled = !import.meta.url.endsWith('.ts');
const webRoot = compiled ? fileURLToPath(new URL('../web', import.meta.url)) : null;
const app = await createApp({ webRoot });
await app.listen({ host, port });
const shown = app.server.address();
const actual = shown && typeof shown === 'object' ? shown.port : port;
console.log(`Parlay Slate is at http://${host}:${actual}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}
