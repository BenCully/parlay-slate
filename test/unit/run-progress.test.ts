import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { resolveDataPaths } from '../../core/paths.js';
import type { RunNote } from '../../core/progress.js';
import { type JobRecord, JobSupervisor } from '../../server/jobs.js';
import { ProgressSchema } from '../../shared/contracts.js';

process.env.QUOTA_LOG ??= '0';

import { type SavedSlate, slatePages, statusLines } from '../../ui/screen.js';

import { progressRun } from './helpers.js';

test('a saved league emits a league-saved note and its checkpoint carries the sport', async () => {
  const { outcome, notes } = await progressRun([]);
  assert.equal(outcome.status, 'succeeded');
  const saved = notes.filter((note) => note.stage === 'league-saved');
  assert.equal(saved.length, 1);
  assert.deepEqual(
    { level: saved[0]?.level, sport: saved[0]?.sport, league: saved[0]?.league },
    { level: 'info', sport: 'Baseball', league: 'MLB' },
  );
  const checkpoints = notes.filter((note) => note.stage === 'checkpoint');
  assert.ok(checkpoints.length >= 2);
  assert.equal(checkpoints[0]?.sport, 'Baseball');
  // The final save after the loop is global and stays untagged.
  assert.equal(checkpoints.at(-1)?.sport, undefined);
});

test('a failed league emits an error problem note with sport and league tags', async () => {
  const { outcome, notes } = await progressRun({ unexpected: true });
  assert.equal(outcome.status, 'failed');
  assert.equal(
    notes.some((note) => note.stage === 'league-saved'),
    false,
  );
  const problems = notes.filter((note) => note.level === 'error' && note.stage === 'league');
  assert.equal(problems.length, 1);
  assert.deepEqual(
    { level: problems[0]?.level, sport: problems[0]?.sport, league: problems[0]?.league },
    { level: 'error', sport: 'Baseball', league: 'MLB' },
  );
  assert.match(problems[0]?.message ?? '', /^MLB: /);
});

test('pushProgress maps the note level onto the progress DTO', async () => {
  const root = await mkdtemp(`${tmpdir()}/parlay-progress-dto-`);
  try {
    const supervisor = new JobSupervisor(resolveDataPaths(root), 'fake');
    const job = {
      id: 'run_0123456789abcdef0123456789abcdef',
      status: 'running',
      sequence: 0,
      revision: 0,
    } as unknown as JobRecord;
    const push = (
      supervisor as unknown as { pushProgress: (job: JobRecord, note: RunNote) => Promise<void> }
    ).pushProgress.bind(supervisor);
    await push(job, {
      level: 'error',
      message: 'MLB failed.',
      stage: 'league',
      sport: 'Baseball',
      league: 'MLB',
    });
    await push(job, {
      level: 'info',
      message: 'Checkpoint saved.',
      stage: 'checkpoint',
      sport: 'Baseball',
    });
    const { events } = await supervisor.eventsAfter(job.id, 0);
    assert.equal(events.length, 2);
    assert.equal(events[0]?.level, 'error');
    assert.equal(events[0]?.league, 'MLB');
    assert.equal(events[1]?.level, 'info');
    assert.equal(events[1]?.sport, 'Baseball');
    assert.equal(events[1]?.revision, 1);
    assert.equal(Value.Check(ProgressSchema, events[0]), true);
    assert.equal(Value.Check(ProgressSchema, events[1]), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a reopened partial save names the status and the leagues with no board (R21)', () => {
  const board = { title: 'NFL', groups: [] as string[][][] };
  const saved: SavedSlate = {
    savedAt: '2026-11-19T02:00:24.234Z',
    schemaVersion: 1,
    status: 'partial',
    model: 'jev',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          { label: 'NFL', short: 'NFL', games: board, props: { title: 'Props', groups: [] } },
          // A league whose board failed is named beside the never-processed ones.
          {
            label: 'NCAA',
            short: 'NCAA',
            games: { title: 'NCAA', groups: [], availability: 'failed' },
            props: { title: 'Props', groups: [], availability: 'failed' },
          },
        ],
      },
    ],
  };
  const text = statusLines(saved, 100).join(' ');
  assert.match(text, /Run status: the run is partial/);
  assert.match(text, /No board in this save: NCAA/);
  assert.match(text, /Premier League/);
  // A league that answered empty is present, not missing.
  assert.equal(text.includes('no board in this save: NFL'), false);
  // A succeeded or pre-version save shows nothing.
  assert.deepEqual(statusLines({ ...saved, status: 'succeeded' }, 100), []);
  assert.deepEqual(statusLines({ ...saved, status: undefined }, 100), []);
  // Every banner line stays inside the width.
  for (const width of [40, 60, 100]) {
    for (const line of statusLines(saved, width)) {
      assert.equal(line.length <= width, true, `${line.length} > ${width}`);
    }
  }
  // The screen renders Games and Props, never the parent page, so the banner
  // has to be on those leaves.
  const football = slatePages(saved).find((page) => page.label === 'Football');
  const nfl = football?.children?.find((page) => page.label === 'NFL');
  const games = nfl?.children?.find((page) => page.label === 'Games');
  const props = nfl?.children?.find((page) => page.label === 'Props');
  assert.equal(football?.render, undefined);
  assert.match(games?.render?.(100).join('\n') ?? '', /Run status: the run is partial/);
  assert.match(games?.render?.(100).join('\n') ?? '', /No board in this save: NCAA/);
  assert.match(props?.render?.(100).join('\n') ?? '', /Run status: the run is partial/);
  const quiet = slatePages({ ...saved, status: 'succeeded' }).find((page) => page.label === 'Football');
  const quietGames = quiet?.children
    ?.find((page) => page.label === 'NFL')
    ?.children?.find((page) => page.label === 'Games');
  assert.equal((quietGames?.render?.(100).join('\n') ?? '').includes('Run status'), false);
});
