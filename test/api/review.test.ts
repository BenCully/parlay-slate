import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { resolveDataPaths } from '../../core/paths.js';
import { refreshRun } from '../../review/analytics/facts.js';
import { openReview } from '../../review/import.js';
import { createApp } from '../../server/app.js';
import {
  FetchOutcomesResultSchema,
  ImportReportSchema,
  LegOutcomeSchema,
  LessonSchema,
  NotesSchema,
  PlaybookSchema,
  PostmortemDtoSchema,
  ReviewRunListSchema,
  ReviewRunSchema,
  WhatIfDtoSchema,
} from '../../shared/review-contracts.js';

const FIXTURE = join(process.cwd(), 'test', 'fixtures', 'review', 'structured.json');

async function listen() {
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-api-'));
  await mkdir(join(root, 'runs', 'history', 'run_11111111111111111111111111111111'), {
    recursive: true,
  });
  await writeFile(
    join(root, 'runs', 'history', 'run_11111111111111111111111111111111', 'slate.json'),
    await readFile(FIXTURE),
  );
  const app = await createApp({ dataRoot: root, engine: 'fake' });
  const db = openReview(resolveDataPaths(root));
  assert.ok(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    db,
    async close() {
      await app.close();
      if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
      else process.env.PARLAY_REVIEW_DB = previous;
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function session(base: string) {
  const response = await fetch(`${base}/api/v1/bootstrap`, {
    headers: { host: new URL(base).host },
  });
  const body = (await response.json()) as { csrfToken: string; actions: string[] };
  return {
    token: body.csrfToken,
    cookie: (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '',
    actions: body.actions,
  };
}

function send(base: string, opened: { token: string; cookie: string }, method: string, path: string, body?: unknown) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      host: new URL(base).host,
      origin: base,
      accept: 'application/json',
      'content-type': 'application/json',
      'x-csrf-token': opened.token,
      cookie: opened.cookie,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test('review routes grade, note, critique, and export without secrets', async () => {
  const server = await listen();
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith(server.base)) return original(input, init);
    calls.push(url);
    throw new Error('external fetch');
  };
  try {
    const opened = await session(server.base);
    assert.ok(opened.actions.includes('review'));
    assert.ok(opened.actions.includes('analytics'));
    const imported = await send(server.base, opened, 'POST', '/api/v1/review/import', {});
    assert.equal(imported.status, 200);
    const importBody = await imported.json();
    assert.equal(Value.Check(ImportReportSchema, importBody), true);
    const runs = await original(`${server.base}/api/v1/review/runs`, {
      headers: { host: new URL(server.base).host },
    });
    assert.equal(runs.status, 200);
    const runList = (await runs.json()) as {
      runs: { runId: string; riskLevel?: number | null; policyVersion?: string | null }[];
    };
    assert.equal(Value.Check(ReviewRunListSchema, runList), true);
    assert.equal(runList.runs[0]?.riskLevel, null);
    assert.equal(runList.runs[0]?.policyVersion, null);
    const runId = runList.runs[0]?.runId ?? '';
    assert.match(runId, /^run_/);
    const detail = await original(`${server.base}/api/v1/review/runs/${runId}`, {
      headers: { host: new URL(server.base).host },
    });
    assert.equal(detail.status, 200);
    const runBody = (await detail.json()) as {
      legs: { action: string; legId: string }[];
      run: { gates: { risk?: number | null; policyVersion?: string | null } };
    };
    assert.equal(
      Value.Check(ReviewRunSchema, runBody),
      true,
      JSON.stringify([...Value.Errors(ReviewRunSchema, runBody)].slice(0, 3)).slice(0, 800),
    );
    assert.equal(runBody.run.gates.risk, null);
    assert.equal(runBody.run.gates.policyVersion, null);
    const leg = runBody.legs.find((row) => row.action === 'take');
    assert.ok(leg);
    const legId = leg.legId;
    const fetched = await send(server.base, opened, 'POST', `/api/v1/review/runs/${runId}/fetch-outcomes`, {});
    assert.equal(fetched.status, 200);
    assert.equal(Value.Check(FetchOutcomesResultSchema, await fetched.json()), true);
    const limited = await send(server.base, opened, 'POST', `/api/v1/review/runs/${runId}/fetch-outcomes`, {});
    assert.equal(limited.status, 429);
    assert.equal(((await limited.json()) as { code: string }).code, 'RATE_LIMITED');
    const pending = await send(server.base, opened, 'POST', '/api/v1/review/fetch-pending', {
      sinceDays: 7,
    });
    assert.equal(pending.status, 200);
    const missingNote = await send(server.base, opened, 'PUT', `/api/v1/review/legs/${legId}/outcome`, {
      result: 'win',
      note: ' ',
    });
    assert.equal(missingNote.status, 400);
    assert.equal(((await missingNote.json()) as { code: string }).code, 'NOTE_REQUIRED');
    const saved = await send(server.base, opened, 'PUT', `/api/v1/review/legs/${legId}/outcome`, {
      result: 'loss',
      note: 'Box score says otherwise.',
    });
    assert.equal(saved.status, 200);
    const outcome = (await saved.json()) as { result: string };
    assert.equal(Value.Check(LegOutcomeSchema, outcome), true);
    assert.equal(outcome.result, 'loss');
    const history = server.db.get<{ actor: string }>(
      'SELECT actor FROM leg_outcome_history WHERE leg_id = ? ORDER BY id DESC LIMIT 1',
      [legId],
    );
    assert.equal(history?.actor, 'local');
    const cleared = await send(server.base, opened, 'DELETE', `/api/v1/review/legs/${legId}/outcome`, {});
    assert.equal(cleared.status, 200, await cleared.clone().text());
    assert.equal(((await cleared.json()) as { source: string }).source, 'auto_api');
    server.db.run(
      `INSERT INTO espn_events (
        espn_event_id, odds_key, scoreboard_day, start_at, state, status_name, completed, fetched_at
      ) VALUES ('401772990', 'americanfootball_nfl', '20261207', '2026-12-07T18:00:00Z', 'post', 'Final', 1, '2026-12-07T23:00:00Z')`,
    );
    const matched = await send(server.base, opened, 'POST', `/api/v1/review/legs/${legId}/match`, {
      espnEventId: '401772990',
    });
    assert.equal(matched.status, 200);
    const jev = await send(server.base, opened, 'POST', `/api/v1/review/runs/${runId}/postmortem`, {
      provider: 'jev',
    });
    assert.equal(jev.status, 400);
    assert.equal(((await jev.json()) as { code: string }).code, 'PROVIDER_NOT_CONFIGURED');
    assert.equal(calls.length, 0);
    const critique = await send(server.base, opened, 'POST', `/api/v1/review/runs/${runId}/postmortem`, {
      provider: 'template',
    });
    assert.equal(critique.status, 200);
    const post = (await critique.json()) as { postmortemId: string };
    assert.equal(Value.Check(PostmortemDtoSchema, post), true);
    const rated = await send(server.base, opened, 'PATCH', `/api/v1/review/postmortems/${post.postmortemId}`, {
      humanNotes: 'Checked the tags.',
      humanRating: 4,
    });
    assert.equal(rated.status, 200);
    const notes = await send(server.base, opened, 'PUT', `/api/v1/review/runs/${runId}/notes`, {
      notes: 'Look at the favorite prices.',
    });
    assert.equal(notes.status, 200);
    assert.equal(Value.Check(NotesSchema, await notes.json()), true);
    const created = await send(server.base, opened, 'POST', '/api/v1/review/lessons', {
      title: 'Skip the heavy favorites',
      body: 'The price already said it.',
      category: 'calibration',
      targetArea: 'gates',
      scope: { league: 'Synthetic' },
    });
    assert.equal(created.status, 200);
    const lesson = (await created.json()) as { validatable: boolean; lessonId: string };
    assert.equal(Value.Check(LessonSchema, lesson), true);
    assert.equal(lesson.validatable, false);
    const renamed = await send(server.base, opened, 'PATCH', `/api/v1/review/lessons/${lesson.lessonId}`, {
      title: 'Skip heavy favorites',
    });
    assert.equal(renamed.status, 200);
    const hypothetical = await send(server.base, opened, 'POST', '/api/v1/review/whatif', {
      rule: { type: 'min-confidence', min: 0.9 },
    });
    assert.equal(hypothetical.status, 200);
    assert.equal(Value.Check(WhatIfDtoSchema, await hypothetical.json()), true);
    const badWhatIf = await send(server.base, opened, 'POST', '/api/v1/review/whatif', {
      rule: { type: 'min-confidence', min: 1.5 },
    });
    assert.equal(badWhatIf.status, 400);
    const badWhatIfBody = (await badWhatIf.json()) as { code: string; message: string };
    assert.equal(badWhatIfBody.code, 'INVALID_OPTIONS');
    assert.match(badWhatIfBody.message, /rule\/min/);
    const inverted = await original(`${server.base}/api/v1/review/runs?from=2026-12-10&to=2026-12-01`, {
      headers: { host: new URL(server.base).host },
    });
    assert.equal(inverted.status, 400);
    assert.equal(((await inverted.json()) as { message: string }).message, 'From must be on or before To.');
    for (let index = 0; index < 25; index += 1) {
      const id = `leg_${index.toString(16).padStart(24, 'a')}`;
      server.db.run(
        `INSERT INTO predicted_legs (
          leg_id, run_id, decision_id, board_kind, sport, league, event_id, kickoff, matchup, team, opponent,
          market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, american_price, implied_prob
        ) VALUES (?, ?, ?, 'games', 'Football', 'Synthetic', 'e', ?, 'm', 'Home', 'Away', 'moneyline', 'Home', 'take', 'ge90', 'Take', '', '', 1, -110, 0.52)`,
        [
          id,
          runId,
          `synthetic-${index}`,
          index === 0 ? '2026-05-01T18:00:00Z' : index === 24 ? '2026-07-01T18:00:00Z' : '2026-06-15T18:00:00Z',
        ],
      );
      server.db.run(
        `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at) VALUES (?, 'loss', 'auto_api', 'loss', 'grade-v1', '2026-06-02T00:00:00Z')`,
        [id],
      );
    }
    refreshRun(server.db, runId);
    const validated = await send(server.base, opened, 'POST', `/api/v1/review/lessons/${lesson.lessonId}/validate`, {
      holdoutDate: '2026-06-01',
    });
    assert.equal(validated.status, 200, await validated.clone().text());
    const playbook = await original(`${server.base}/api/v1/review/playbook`, {
      headers: { host: new URL(server.base).host },
    });
    assert.equal(playbook.status, 200);
    const book = (await playbook.json()) as { lessons: { title: string }[] };
    assert.equal(Value.Check(PlaybookSchema, book), true);
    assert.equal(
      book.lessons.some((row: { title: string }) => row.title === 'Skip heavy favorites'),
      true,
    );
    const csv = await original(`${server.base}/api/v1/review/export.csv`, {
      headers: { host: new URL(server.base).host },
    });
    const sheet = await csv.text();
    assert.equal(csv.status, 200);
    assert.doesNotMatch(sheet, /apiKey=/);
    assert.doesNotMatch(sheet, /https?:\/\//);
    const dumped = JSON.stringify({ importBody, runList, runBody, outcome, post, book });
    assert.doesNotMatch(dumped, /apiKey=/);
    assert.doesNotMatch(dumped, /https?:\/\/\S*(?:apiKey|key=)/);
    const forged = await fetch(`${server.base}/api/v1/review/import`, {
      method: 'POST',
      headers: {
        host: new URL(server.base).host,
        origin: server.base,
        'content-type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(forged.status, 403);
  } finally {
    globalThis.fetch = original;
    await server.close();
  }
});

test('a signed-in email is the override history actor', async () => {
  const previousDomain = process.env.PARLAY_COGNITO_TEST_DOMAIN;
  process.env.PARLAY_COGNITO_TEST_DOMAIN = '1';
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-actor-'));
  await mkdir(join(root, 'runs', 'history', 'run_11111111111111111111111111111111'), {
    recursive: true,
  });
  await writeFile(
    join(root, 'runs', 'history', 'run_11111111111111111111111111111111', 'slate.json'),
    await readFile(FIXTURE),
  );
  const email = 'ben@example.com';
  const app = await createApp({
    dataRoot: root,
    engine: 'fake',
    publicHost: 'parlay.bencully.com',
    accountEmail: email,
    cognito: {
      domain: 'https://auth.example.test',
      clientId: 'client',
      clientSecret: 'secret',
      redirectUri: 'https://parlay.bencully.com/auth/callback',
    },
    verifyIdToken: async (_token, expected) => (expected.nonce ? { email } : null),
  });
  const db = openReview(resolveDataPaths(root));
  assert.ok(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  const host = 'parlay.bencully.com';
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith(base) || url.startsWith('https://auth.example.test/oauth2/token')) {
      if (url.startsWith('https://auth.example.test/oauth2/token')) {
        return new Response(JSON.stringify({ id_token: 'header.payload.sig' }), { status: 200 });
      }
      return original(input, init);
    }
    throw new Error('external fetch');
  };
  try {
    const login = await fetch(`${base}/auth/login`, { headers: { host }, redirect: 'manual' });
    const cookies = login.headers.getSetCookie?.() ?? [];
    const jar = cookies
      .map((line) => line.split(';')[0] ?? '')
      .filter(Boolean)
      .join('; ');
    const nonce = /ps_oauth_nonce=([^;]+)/.exec(jar)?.[1] ?? '';
    const state = /ps_oauth_state=([^;]+)/.exec(jar)?.[1] ?? '';
    assert.ok(nonce);
    const callback = await fetch(`${base}/auth/callback?code=abc&state=${state}`, {
      headers: { host, cookie: jar },
      redirect: 'manual',
    });
    assert.equal(callback.status, 302);
    const session = (callback.headers.getSetCookie?.() ?? [])
      .map((line) => line.split(';')[0] ?? '')
      .find((line) => line.startsWith('__Host-ps_session='));
    assert.ok(session);
    const boot = await fetch(`${base}/api/v1/bootstrap`, { headers: { host, cookie: session } });
    const opened = (await boot.json()) as { csrfToken: string };
    assert.equal(boot.status, 200);
    const imported = await fetch(`${base}/api/v1/review/import`, {
      method: 'POST',
      headers: {
        host,
        origin: 'https://parlay.bencully.com',
        cookie: session,
        'content-type': 'application/json',
        'x-csrf-token': opened.csrfToken,
      },
      body: '{}',
    });
    assert.equal(imported.status, 200);
    const runs = await fetch(`${base}/api/v1/review/runs`, { headers: { host, cookie: session } });
    const runId = ((await runs.json()) as { runs: { runId: string }[] }).runs[0]?.runId ?? '';
    const detail = await fetch(`${base}/api/v1/review/runs/${runId}`, {
      headers: { host, cookie: session },
    });
    const legId =
      ((await detail.json()) as { legs: { legId: string; action: string }[] }).legs.find((leg) => leg.action === 'take')
        ?.legId ?? '';
    const saved = await fetch(`${base}/api/v1/review/legs/${legId}/outcome`, {
      method: 'PUT',
      headers: {
        host,
        origin: 'https://parlay.bencully.com',
        cookie: session,
        'content-type': 'application/json',
        'x-csrf-token': opened.csrfToken,
      },
      body: JSON.stringify({ result: 'loss', note: 'Signed in correction.' }),
    });
    assert.equal(saved.status, 200, await saved.clone().text());
    const actor = db.get<{ actor: string }>(
      'SELECT actor FROM leg_outcome_history WHERE leg_id = ? ORDER BY id DESC LIMIT 1',
      [legId],
    );
    assert.equal(actor?.actor, email);
  } finally {
    globalThis.fetch = original;
    await app.close();
    if (previousDomain == null) delete process.env.PARLAY_COGNITO_TEST_DOMAIN;
    else process.env.PARLAY_COGNITO_TEST_DOMAIN = previousDomain;
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test('review routes are unavailable when the database is off', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = '0';
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-off-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const app = await createApp({ dataRoot: root, engine: 'fake' });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  try {
    const response = await fetch(`${base}/api/v1/review/runs`, {
      headers: { host: new URL(base).host },
    });
    assert.equal(response.status, 503);
    assert.equal(((await response.json()) as { code: string }).code, 'REVIEW_UNAVAILABLE');
    const analytics = await fetch(`${base}/api/v1/analytics/overview`, {
      headers: { host: new URL(base).host },
    });
    assert.equal(analytics.status, 503);
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});
