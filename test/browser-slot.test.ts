import assert from 'node:assert/strict';
import test from 'node:test';
import { withOneBrowser } from '../intelligence/browser-resolver.js';

const quiet = { close: async () => {} };

test('a failed browser close does not stick the share slot shut', async () => {
  await assert.rejects(
    withOneBrowser(
      async () => ({
        close: async () => {
          throw new Error('crashed');
        },
      }),
      async () => 'ran',
    ),
    /crashed/,
  );
  assert.equal(
    await withOneBrowser(
      async () => quiet,
      async () => 'second',
    ),
    'second',
  );
});

test('a failed browser launch does not stick the share slot shut', async () => {
  await assert.rejects(
    withOneBrowser(
      async () => {
        throw new Error('no playwright');
      },
      async () => 'nope',
    ),
    /no playwright/,
  );
  assert.equal(
    await withOneBrowser(
      async () => quiet,
      async () => 'second',
    ),
    'second',
  );
});

test('a third share browser is refused while one runs and one waits', async () => {
  let started = () => {};
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  let releaseOpen: (browser: { close: () => Promise<void> }) => void = () => {};
  const first = withOneBrowser(
    () => {
      started();
      return new Promise<{ close: () => Promise<void> }>((resolve) => {
        releaseOpen = resolve;
      });
    },
    async () => 'first',
  );
  await startedPromise;
  const second = withOneBrowser(
    async () => quiet,
    async () => 'second',
  );
  await assert.rejects(
    withOneBrowser(
      async () => quiet,
      async () => 'third',
    ),
    /already open/,
  );
  releaseOpen(quiet);
  assert.equal(await first, 'first');
  assert.equal(await second, 'second');
});
