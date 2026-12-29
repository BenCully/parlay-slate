import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readStartArgs, selectDecisionModel } from '../../decisions/judge.js';
import { createEvidence, type GameBrief, NFL_EVIDENCE, type SideBrief } from '../../espn/evidence.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../../odds/cache.js';
import { isSlateArg } from '../../scripts/route.js';
import { gameInjuryList, injuryChangeSentence, injuryDetailLine } from '../../shared/injuries.js';
import { buildBoard } from '../../slate/board/index.js';
import { loadPriorInjuries } from '../../slate/prior-injuries.js';
import { easternDay, easternRange, oddsStamp } from '../../slate/window.js';
import type { BoardSource } from '../../sports/types.js';
import { commandPreview, defaultForm, formFromSettings, settingsFromForm } from '../../ui/tui/commands.js';

const SENTENCE = 'New on the injury report since the earlier run today: Player C is questionable (ankle).';

test('injuries=on is a run option and is not remembered', () => {
  assert.equal(isSlateArg('injuries=on'), true);
  assert.equal(readStartArgs(['injuries=on']).injuries, true);
  assert.equal(readStartArgs(['2026-12-28']).injuries, undefined);
  assert.throws(() => readStartArgs(['injuries=off']), /injuries=on/);
  const form = { ...defaultForm('2026-12-28', 'books'), injuries: true };
  assert.equal(commandPreview(form, 'books'), 'npm run slate -- model=jev injuries=on');
  assert.equal(Object.hasOwn(settingsFromForm(form), 'injuries'), false);
  assert.equal(
    formFromSettings(
      { version: 1, action: 'start', dateMode: 'current', model: 'jev', oddsSource: 'books', fresh: false },
      '2026-12-28',
    ).injuries,
    false,
  );
});

test('a previous list marks new and changed players, and no list omits the flags', () => {
  const home = [
    { name: 'Player A', status: 'Out', comment: null },
    { name: 'Player B', status: 'Doubtful', comment: 'hamstring' },
  ];
  const away = [{ name: 'Player C', status: 'Questionable', comment: 'ankle' }];
  const previous = [
    { name: 'Player A', status: 'Questionable', comment: 'ankle' },
    { name: 'Player B', status: 'Doubtful', comment: 'hamstring' },
  ];
  const diff = gameInjuryList(home, away, previous);
  assert.equal(diff?.find((row) => row.name === 'Player A')?.change, 'changed');
  assert.equal(diff?.find((row) => row.name === 'Player B')?.change, null);
  assert.equal(diff?.find((row) => row.name === 'Player C')?.change, 'new');
  const sentence = injuryChangeSentence(diff ?? []);
  assert.match(sentence ?? '', /Player A is out/);
  assert.match(sentence ?? '', /Player C is questionable \(ankle\)/);
  assert.equal(sentence?.includes('favors'), false);
  assert.equal(sentence?.includes('edge'), false);
  const fresh = gameInjuryList(home, away, undefined);
  assert.ok(fresh?.every((row) => row.change === null));
  assert.equal(injuryChangeSentence(fresh ?? []), null);
  assert.equal(gameInjuryList(null, [], undefined), undefined);
  assert.equal(gameInjuryList(undefined, undefined, undefined), undefined);
  assert.deepEqual(gameInjuryList([], [], []), []);
  assert.equal(injuryDetailLine([]), 'Nobody listed Out, Doubtful, or Questionable.');
});

test('the ESPN report keeps Out, Doubtful, and Questionable, and a failure stays unknown', async () => {
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  const teams = {
    sports: [
      {
        leagues: [
          {
            teams: [
              {
                team: {
                  displayName: 'Kansas City Chiefs',
                  abbreviation: 'KC',
                  id: '1',
                  shortDisplayName: 'Chiefs',
                },
              },
              {
                team: {
                  displayName: 'Buffalo Bills',
                  abbreviation: 'BUF',
                  id: '2',
                  shortDisplayName: 'Bills',
                },
              },
            ],
          },
        ],
      },
    ],
  };
  const player = (name: string, designation: string, type: string, comment?: string) => ({
    athlete: { displayName: name, position: { abbreviation: 'WR' } },
    status: designation,
    details: { type },
    ...(comment ? { shortComment: comment } : {}),
  });
  const report = {
    injuries: [
      {
        displayName: 'Kansas City Chiefs',
        injuries: [
          player('Player A', 'Out', 'Knee'),
          player('Player B', 'Doubtful', 'Hamstring', 'hamstring'),
          player('Player Scratch', 'Out', "Coach's Decision"),
          player('Player IR', 'Injured Reserve', 'Knee'),
          player('Player Active', 'Active', 'Illness'),
        ],
      },
      {
        displayName: 'Buffalo Bills',
        injuries: [player('Player C', 'Questionable', 'Ankle', 'ankle')],
      },
    ],
  };
  let injuriesBody: unknown = report;
  let injuriesStatus = 200;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/schedule')) return new Response(JSON.stringify({ events: [] }));
    if (url.includes('/teams')) return new Response(JSON.stringify(teams));
    if (url.includes('/injuries')) {
      return new Response(JSON.stringify(injuriesBody), { status: injuriesStatus });
    }
    throw new Error(`unexpected ${url}`);
  };
  try {
    const evidence = createEvidence('https://example.test/injury-list', NFL_EVIDENCE);
    const brief = await evidence.getBrief({
      team: 'Kansas City Chiefs',
      opponent: 'Buffalo Bills',
      home: true,
      commence: kickoff,
    });
    assert.deepEqual(brief.pick.listedInjuries, [
      { name: 'Player A', status: 'Out', comment: null },
      { name: 'Player B', status: 'Doubtful', comment: 'hamstring' },
    ]);
    assert.deepEqual(brief.opponent.listedInjuries, [{ name: 'Player C', status: 'Questionable', comment: 'ankle' }]);
    assert.match(brief.text, /Player IR/);
    assert.equal(brief.text.includes('Player Scratch'), false);
    assert.equal(brief.text.includes('Player Active'), false);
    assert.match(brief.pick.injury, /Player A/);

    injuriesBody = { injuries: [] };
    const empty = createEvidence('https://example.test/injury-empty', NFL_EVIDENCE);
    const clean = await empty.getBrief({
      team: 'Kansas City Chiefs',
      opponent: 'Buffalo Bills',
      home: true,
      commence: kickoff,
    });
    assert.deepEqual(clean.pick.listedInjuries, []);
    assert.deepEqual(clean.opponent.listedInjuries, []);
    assert.equal(clean.pick.injury, 'no significant injuries listed');

    injuriesStatus = 500;
    injuriesBody = {};
    const failed = createEvidence('https://example.test/injury-failed', NFL_EVIDENCE);
    const unknown = await failed.getBrief({
      team: 'Kansas City Chiefs',
      opponent: 'Buffalo Bills',
      home: true,
      commence: kickoff,
    });
    assert.equal(unknown.pick.listedInjuries, null);
    assert.equal(unknown.opponent.listedInjuries, null);
    assert.match(unknown.pick.injury, /injury report unavailable/);
    assert.match(unknown.text, /injury status is unknown|injury report is unavailable/i);
    assert.equal(unknown.text.includes('no significant injuries listed'), false);
    assert.equal(unknown.text.includes('nobody listed'), false);
  } finally {
    globalThis.fetch = original;
  }
});

test('the previous save for the same Eastern day and league supplies the list', async () => {
  const root = await mkdtemp(`${tmpdir()}/parlay-injuries-`);
  const history = join(root, 'history');
  const writeSave = async (runId: string, savedAt: string, day: string, decisions: unknown) => {
    const dir = join(history, runId);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'manifest.json'), JSON.stringify({ options: { mode: 'day', day }, startedAt: savedAt }));
    await writeFile(
      join(dir, 'slate.json'),
      JSON.stringify({
        runId,
        savedAt,
        sports: [
          {
            label: 'Football',
            leagues: [
              { label: 'NFL', games: { title: 'NFL', groups: [], decisions } },
              {
                label: 'NBA',
                games: {
                  title: 'NBA',
                  groups: [],
                  decisions: [
                    {
                      eventId: 'nba-1',
                      injuries: [{ name: 'Other', status: 'Out', comment: null, change: null }],
                    },
                  ],
                },
              },
            ],
          },
        ],
      }),
    );
  };
  try {
    await writeSave('run_older', '2026-12-28T15:00:00.000Z', '2026-12-28', [
      {
        eventId: 'game-1',
        injuries: [{ name: 'Player A', status: 'Questionable', comment: 'ankle', change: null }],
      },
    ]);
    await writeSave('run_newer', '2026-12-28T18:00:00.000Z', '2026-12-28', [
      {
        eventId: 'game-1',
        injuries: [{ name: 'Player A', status: 'Out', comment: null, change: 'changed' }],
      },
    ]);
    await writeSave('run_otherday', '2026-12-28T20:00:00.000Z', '2026-12-27', [
      {
        eventId: 'game-1',
        injuries: [{ name: 'Player A', status: 'Doubtful', comment: null, change: null }],
      },
    ]);
    const index = await loadPriorInjuries(history, join(root, 'last-run.json'), '2026-12-28', 'run_current');
    assert.equal(index.get('Football/NFL')?.get('game-1')?.[0]?.status, 'Out');
    assert.equal(index.get('Football/NBA')?.get('nba-1')?.[0]?.name, 'Other');
    const skipped = await loadPriorInjuries(history, join(root, 'last-run.json'), '2026-12-28', 'run_newer');
    assert.equal(skipped.get('Football/NFL')?.get('game-1')?.[0]?.status, 'Questionable');

    const bare = await mkdtemp(`${tmpdir()}/parlay-injuries-bare-`);
    const bareHistory = join(bare, 'history');
    const dir = join(bareHistory, 'run_plain');
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({ options: { mode: 'day', day: '2026-12-28' }, startedAt: '2026-12-28T12:00:00.000Z' }),
    );
    await writeFile(
      join(dir, 'slate.json'),
      JSON.stringify({
        runId: 'run_plain',
        savedAt: '2026-12-28T12:00:00.000Z',
        sports: [
          {
            label: 'Football',
            leagues: [{ label: 'NFL', games: { title: 'NFL', groups: [], decisions: [{ eventId: 'game-1' }] } }],
          },
        ],
      }),
    );
    const plain = await loadPriorInjuries(bareHistory, join(bare, 'last-run.json'), '2026-12-28', '');
    assert.equal(plain.has('Football/NFL'), false);
    await rm(bare, { recursive: true, force: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('hockey and basketball NCAA Men keep separate prior lists', async () => {
  const root = await mkdtemp(`${tmpdir()}/parlay-injuries-ncaa-`);
  const history = join(root, 'history');
  const writeSave = async (runId: string, savedAt: string, sports: unknown) => {
    const dir = join(history, runId);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({ options: { mode: 'day', day: '2026-12-28' }, startedAt: savedAt }),
    );
    await writeFile(join(dir, 'slate.json'), JSON.stringify({ runId, savedAt, sports }));
  };
  const hockey = (status: string) => ({
    label: 'Hockey',
    leagues: [
      {
        label: 'NCAA Men',
        games: {
          title: 'NCAA Men',
          groups: [],
          decisions: [
            {
              eventId: 'hockey-1',
              injuries: [{ name: 'Skater', status, comment: null, change: null, team: 'Maine' }],
            },
          ],
        },
      },
    ],
  });
  const basketball = {
    label: 'Basketball',
    leagues: [
      {
        label: 'NCAA Men',
        games: {
          title: 'NCAA Men',
          groups: [],
          decisions: [
            {
              eventId: 'cbb-1',
              injuries: [{ name: 'Guard', status: 'Questionable', comment: 'ankle', change: null, team: 'Duke' }],
            },
          ],
        },
      },
    ],
  };
  try {
    await writeSave('run_both', '2026-12-28T16:00:00.000Z', [hockey('Out'), basketball]);
    const index = await loadPriorInjuries(history, join(root, 'last-run.json'), '2026-12-28', 'run_current');
    assert.equal(index.has('NCAA Men'), false);
    assert.equal(index.get('Hockey/NCAA Men')?.get('hockey-1')?.[0]?.status, 'Out');
    assert.equal(index.get('Basketball/NCAA Men')?.get('cbb-1')?.[0]?.name, 'Guard');
    const flagged = gameInjuryList(
      [
        { name: 'Guard', status: 'Out', comment: null },
        { name: 'Freshman', status: 'Out', comment: null },
      ],
      [],
      index.get('Basketball/NCAA Men')?.get('cbb-1'),
      { pick: 'Duke', opponent: 'North Carolina' },
    );
    assert.equal(flagged?.find((row) => row.name === 'Guard')?.change, 'changed');
    assert.equal(flagged?.find((row) => row.name === 'Freshman')?.change, 'new');

    await writeSave('run_hockey_later', '2026-12-28T20:00:00.000Z', [hockey('Doubtful')]);
    const later = await loadPriorInjuries(history, join(root, 'last-run.json'), '2026-12-28', 'run_current');
    assert.equal(later.get('Hockey/NCAA Men')?.get('hockey-1')?.[0]?.status, 'Doubtful');
    assert.equal(later.get('Basketball/NCAA Men')?.get('cbb-1')?.[0]?.status, 'Questionable');
    assert.equal(later.get('Basketball/NCAA Men')?.has('hockey-1'), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the same name on both teams stays two players, and a generational suffix stays distinct', () => {
  const rows = gameInjuryList(
    [{ name: 'Josh Allen', status: 'Out', comment: null }],
    [{ name: 'Josh Allen', status: 'Out', comment: null }],
    [{ name: 'Josh Allen', status: 'Out', comment: null, team: 'Bills' }],
    { pick: 'Jaguars', opponent: 'Bills' },
  );
  assert.equal(rows?.length, 2);
  assert.equal(rows?.find((row) => row.team === 'Jaguars')?.change, 'new');
  assert.equal(rows?.find((row) => row.team === 'Jaguars')?.status, 'Out');
  assert.equal(rows?.find((row) => row.team === 'Bills')?.change, null);

  const kept = gameInjuryList(
    [{ name: 'Josh Allen', status: 'Questionable', comment: 'ankle' }],
    [{ name: 'Josh Allen', status: 'Out', comment: null }],
    undefined,
    { pick: 'Jaguars', opponent: 'Bills' },
  );
  assert.equal(kept?.length, 2);
  assert.equal(kept?.find((row) => row.team === 'Jaguars')?.status, 'Questionable');
  assert.equal(kept?.find((row) => row.team === 'Bills')?.status, 'Out');

  const suffix = gameInjuryList(
    [
      { name: 'Brian Thomas', status: 'Out', comment: null },
      { name: 'Brian Thomas Jr.', status: 'Questionable', comment: 'hamstring' },
    ],
    [],
    [{ name: 'Brian Thomas Jr.', status: 'Questionable', comment: 'hamstring', team: 'Jaguars' }],
    { pick: 'Jaguars', opponent: 'Texans' },
  );
  assert.equal(suffix?.length, 2);
  assert.equal(suffix?.find((row) => row.name === 'Brian Thomas')?.change, 'new');
  assert.equal(suffix?.find((row) => row.name === 'Brian Thomas')?.status, 'Out');
  assert.equal(suffix?.find((row) => row.name === 'Brian Thomas Jr.')?.change, null);
  assert.equal(suffix?.find((row) => row.name === 'Brian Thomas Jr.')?.status, 'Questionable');

  const punctuated = gameInjuryList(
    [{ name: 'Brian Thomas Jr', status: 'Out', comment: null }],
    [],
    [{ name: 'Brian Thomas Jr.', status: 'Questionable', comment: null, team: 'Jaguars' }],
    { pick: 'Jaguars', opponent: 'Texans' },
  );
  assert.equal(punctuated?.length, 1);
  assert.equal(punctuated?.[0]?.change, 'changed');
});

test('the injury list is saved either way, and the sentence is appended only when injuries=on', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-injury-board-`);
  const previous = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    url: process.env.AUTOJEV_URL,
    key: process.env.AUTOJEV_API_KEY,
    root: process.env.PARLAY_DATA_ROOT,
    fetch: globalThis.fetch,
  };
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'americanfootball_nfl';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  process.env.PARLAY_DATA_ROOT = dir;
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const key = oddsRequestKey(url);
  await writeFile(
    join(dir, `${key.hash}.json`),
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      source: 'the-odds-api',
      body: [
        {
          id: 'inj-game',
          commence_time: commence,
          home_team: 'Home Side',
          away_team: 'Away Side',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'Home Side', price: -200 },
                    { name: 'Away Side', price: 170 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      return Response.json({ answers: { answer: { noul: 0.95 } } });
    }
    return Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
        },
      },
    });
  };
  const prior = new Map([
    [
      'inj-game',
      [
        { name: 'Player A', status: 'Out', comment: null, change: null, team: 'Home Side' },
        { name: 'Player B', status: 'Doubtful', comment: 'hamstring', change: null, team: 'Home Side' },
      ],
    ],
  ]);
  let shape: 'listed' | 'failed' = 'listed';
  let latest: GameBrief | undefined;
  const side = (name: string, failed: boolean): SideBrief => ({
    name,
    short: name,
    record: '1-0',
    rest: 'off a bye',
    injury: failed ? 'injury report unavailable (timeout)' : 'no significant injuries listed',
    listedInjuries: failed
      ? null
      : name === 'Home Side'
        ? [
            { name: 'Player A', status: 'Out', comment: null },
            { name: 'Player B', status: 'Doubtful', comment: 'hamstring' },
          ]
        : [{ name: 'Player C', status: 'Questionable', comment: 'ankle' }],
    margin: null,
    scored: null,
    allowed: null,
  });
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which team wins?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL test' }),
    getBrief: async (leg) => {
      const failed = shape === 'failed';
      const brief: GameBrief = {
        text: failed ? 'The injury report is unavailable (timeout).' : 'Base evidence.',
        pick: side(leg.team, failed),
        opponent: side(leg.opponent, failed),
      };
      latest = brief;
      return brief;
    },
    profile: null,
    propsNote: 'No props in this test.',
  };
  const run = (injuries: boolean | undefined, previous: typeof prior | null) =>
    buildBoard(source, undefined, {
      includeProps: false,
      ...(injuries === undefined ? {} : { injuries }),
      priorInjuries: previous,
    });
  try {
    const omitted = await run(undefined, prior);
    const omittedText = latest?.text ?? '';
    const omittedRow = omitted.decisions?.find((row) => row.market === 'moneyline');
    assert.equal(omittedText, 'Base evidence.');
    assert.equal(omittedRow?.injuries?.find((row) => row.name === 'Player C')?.change, 'new');
    assert.equal(omittedRow?.injuries?.find((row) => row.name === 'Player A')?.team, 'Home Side');
    assert.equal(omittedRow?.injuries?.find((row) => row.name === 'Player C')?.team, 'Away Side');
    const off = await run(false, prior);
    const offText = latest?.text ?? '';
    const offRow = off.decisions?.find((row) => row.market === 'moneyline');
    assert.equal(offText, omittedText);
    assert.equal(offRow?.evidenceHash, omittedRow?.evidenceHash);
    assert.deepEqual(offRow?.injuries, omittedRow?.injuries);

    const on = await run(true, prior);
    const onText = latest?.text ?? '';
    const onRow = on.decisions?.find((row) => row.market === 'moneyline');
    assert.equal(onText, `Base evidence. ${SENTENCE}`);
    assert.notEqual(onRow?.evidenceHash, omittedRow?.evidenceHash);
    assert.deepEqual(onRow?.injuries, omittedRow?.injuries);
    assert.equal(
      on.decisions?.filter((row) => row.eventId === 'inj-game').every((row) => row.injuries),
      true,
    );

    const noPrior = await run(true, null);
    assert.equal(latest?.text ?? '', 'Base evidence.');
    assert.ok(
      noPrior.decisions?.find((row) => row.market === 'moneyline')?.injuries?.every((row) => row.change === null),
    );

    shape = 'failed';
    const broken = await run(true, prior);
    const brokenText = latest?.text ?? '';
    const brokenRow = broken.decisions?.find((row) => row.market === 'moneyline');
    assert.ok(brokenRow);
    assert.equal(brokenText, 'The injury report is unavailable (timeout).');
    assert.equal('injuries' in brokenRow, false);
    assert.match(brokenRow.warning ?? '', /Injury status unknown/);
    assert.equal(brokenText.includes('no significant injuries'), false);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = previous.fetch;
    if (previous.dir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previous.dir;
    if (previous.cache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previous.cache;
    if (previous.source == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previous.source;
    if (previous.url == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previous.url;
    if (previous.key == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previous.key;
    if (previous.root == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previous.root;
    await rm(dir, { recursive: true, force: true });
  }
});
