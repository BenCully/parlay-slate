import type { RunContext, ValidatedRunOptions } from '../core/context.js';
import { setEnv } from '../core/env.js';
import { resolveDataPaths } from '../core/paths.js';
import type { RunNote } from '../core/progress.js';
import { executeSlate } from '../core/run.js';
import { acquireRunLock } from '../scripts/lock.js';
import { scrubError } from '../scripts/scrub.js';
import type { RunActor } from '../shared/saved-slate.js';
import { runFake } from './fake-engine.js';

type Init = {
  type: 'init';
  runId: string;
  dataRoot: string;
  request: ValidatedRunOptions;
  engine: 'real' | 'fake';
  ranBy?: RunActor;
};

let release: (() => Promise<void>) | undefined;
let phase: 'idle' | 'ready' | 'go' = 'idle';
const controller = new AbortController();

function send(message: unknown) {
  process.send?.(message);
}

process.on('disconnect', () => {
  controller.abort();
  const timer = setTimeout(() => {
    void release?.().finally(() => process.exit(1));
  }, 4_000);
  timer.unref();
});

process.on('message', (message: Init | { type: 'go' } | { type: 'cancel' }) => {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'cancel') {
    controller.abort();
    return;
  }
  if (message.type === 'go') {
    phase = 'go';
    return;
  }
  if (message.type !== 'init' || phase !== 'idle') return;
  phase = 'ready';
  void start(message);
});

async function start(message: Init) {
  setEnv('PARLAY_DATA_ROOT', message.dataRoot);
  const paths = resolveDataPaths(message.dataRoot);
  try {
    release = await acquireRunLock(paths.runs);
  } catch {
    send({ type: 'busy' });
    process.exit(0);
  }
  send({ type: 'ready' });
  const started = Date.now();
  while (phase === 'ready') {
    if (!process.connected || Date.now() - started > 20_000) {
      await release();
      process.exit(0);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const context: RunContext = {
    paths,
    runId: message.runId,
    signal: controller.signal,
    onProgress: (note: RunNote) => send({ type: 'progress', note }),
    ...(message.ranBy ? { ranBy: message.ranBy } : {}),
  };
  try {
    const outcome =
      message.engine === 'fake'
        ? await runFake(message.request, context)
        : await executeSlate(message.request, context);
    send({ type: 'finished', status: outcome.status, message: outcome.message });
  } catch (error) {
    send({ type: 'finished', status: 'failed', message: scrubError(error, 'The run failed.') });
  } finally {
    await release?.();
    process.exit(0);
  }
}
