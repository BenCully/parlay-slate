// The launcher's run mapping and the cancel path (PR 14 callout 3). No
// network: an already-aborted signal ends executeSlate at its first stop
// check, before any sport is walked.
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { RunOutcome } from '../core/run.js';
import { runSlate, slateRunResult } from '../scripts/parlays.js';

const cancelledOutcome = (slate: unknown): RunOutcome => ({
  status: 'cancelled',
  slate: slate as never,
  message: 'The run was cancelled. Completed boards were kept.',
  problems: [],
});
test('a cancelled run is not a saved slate', () => {
  // With boards built or not, the launcher must show the cancel message, so
  // `built` stays false either way.
  assert.deepEqual(slateRunResult(cancelledOutcome({ sports: [] })), {
    built: false,
    close: 'quit',
    message: 'The run was cancelled. Completed boards were kept.',
  });
  assert.deepEqual(slateRunResult(cancelledOutcome(null)), {
    built: false,
    close: 'quit',
    message: 'The run was cancelled. Completed boards were kept.',
  });
  const failed = slateRunResult({
    status: 'failed',
    slate: null,
    message: 'No sport produced a board.',
    problems: [],
  });
  assert.deepEqual(failed, { built: false, close: 'quit', message: 'No sport produced a board.' });
});

test('a cancelled run returns the cancel message and leaves no signal listeners', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-run-`);
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  const previousKey = process.env.TYPESAFE_API_KEY;
  const previousSource = process.env.ODDS_SOURCE;
  process.env.PARLAY_DATA_ROOT = dir;
  process.env.TYPESAFE_API_KEY = 'test-key';
  delete process.env.ODDS_SOURCE;
  const beforeSigint = process.listeners('SIGINT').length;
  const beforeSigterm = process.listeners('SIGTERM').length;
  const controller = new AbortController();
  controller.abort();
  try {
    const result = await runSlate({ signal: controller.signal });
    assert.deepEqual(result, {
      built: false,
      close: 'quit',
      message: 'The run was cancelled. Completed boards were kept.',
    });
    // The run's own signal listeners, including the second-signal exit
    // handlers, are gone before control returns to the launcher.
    assert.equal(process.listeners('SIGINT').length, beforeSigint);
    assert.equal(process.listeners('SIGTERM').length, beforeSigterm);
    // The process lock is released.
    await assert.rejects(stat(join(dir, 'runs', 'slate.lock')));
  } finally {
    // The launcher clears the exit code a cancelled run sets once it is back
    // on the options screen; mirror that so the test process exits cleanly.
    process.exitCode = undefined;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    if (previousKey == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    await rm(dir, { recursive: true, force: true });
  }
});
