import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { RunContext, RunOutcome, ValidatedRunOptions } from '../core/context.js';
import { envValue } from '../core/env.js';
import { writeAtomic } from '../scripts/snapshot.js';
import { savedPropContext } from '../shared/prop-context.js';
import type { GatePolicy } from '../shared/risk.js';
import { resolveRiskPolicy, riskBlockOf } from '../shared/risk.js';
import type { SavedDecision, SavedSlate, SavedWeather } from '../shared/saved-slate.js';

function fakeWeather(): SavedWeather {
  return {
    enabled: true,
    version: 'weather-v1',
    counts: { used: 1, notApplicable: 1, unavailable: 1 },
    games: [
      {
        eventId: 'harbor-event',
        league: 'NFL',
        venueId: '3933',
        venueName: 'Soldier Field',
        coordsSource: 'table',
        status: 'used',
        kind: 'forecast',
        provider: 'open-meteo',
        fetchedAt: '2026-12-23T18:00:00Z',
        timezone: 'America/Chicago',
        values: {
          tempF: 31,
          tempFMin: 31,
          tempFMax: 34,
          windMphMax: 18,
          gustMphMax: 29,
          windDirDeg: 225,
          precipInTotal: 0,
          precipProbMax: 10,
          snowInTotal: 0,
          humidityPct: 60,
          feelsLikeFMin: 22,
          feelsLikeFMax: 24,
          cloudCoverPct: 80,
          conditions: 'Cloudy',
          sunset: '4:23 PM',
          sunsetDuringGame: false,
        },
        sentence:
          'Weather forecast for kickoff at Soldier Field: 31°F, wind 18 mph from the southwest gusting to 29 mph, precipitation chance 10%, no snow expected.',
      },
      {
        eventId: 'dome-event',
        league: 'NFL',
        venueId: '3812',
        venueName: 'Lucas Oil Stadium',
        coordsSource: 'table',
        status: 'not-applicable',
        reason: 'indoor',
        sentence: null,
      },
      {
        eventId: 'miss-event',
        league: 'NFL',
        venueId: null,
        venueName: null,
        coordsSource: null,
        status: 'unavailable',
        reason: 'fetch-failed',
        sentence: 'Weather forecast unavailable for this game.',
      },
    ],
  };
}

function fakeDecision(
  policy: GatePolicy,
  row: Pick<
    SavedDecision,
    'id' | 'eventId' | 'matchup' | 'team' | 'opponent' | 'action' | 'actionLabel' | 'slip' | 'comment'
  >,
): SavedDecision {
  return {
    ...row,
    market: 'moneyline',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-11-22T18:00:00Z',
    book: 'FanDuel',
    americanPrice: -150,
    implied: 0.6,
    relevance: 0.9,
    verdict: 'supported',
    confidence: 0.91,
    eligibility: `Verify supports the win at 0.91, which clears ${policy.verifyMin.toFixed(2)}.`,
    evidenceHash: 'testengine',
    warning: null,
    gates: {
      favoriteMin: policy.minImplied,
      rerankMin: policy.rerankMin,
      topK: policy.rerankTopK,
      verifyMin: policy.verifyMin,
      ticketSizes: [...policy.ticketSizes],
      maxTickets: policy.maxTickets,
      propMinSampleGames: policy.propMinSampleGames,
    },
  };
}

/** Test seam. The server ignores PARLAY_ENGINE=fake unless the process is a test. It does not call a book or a model. */
export async function runFake(options: ValidatedRunOptions, context: RunContext): Promise<RunOutcome> {
  context.onProgress?.({
    level: 'info',
    message: 'Test engine started.',
    stage: 'running',
    sport: 'Football',
    league: 'NFL',
    completed: 0,
    total: 1,
  });
  // PARLAY_FAKE_MS stretches the window so an end-to-end test can press Cancel inside it.
  const raw = Number(envValue('PARLAY_FAKE_MS'));
  const delay = Number.isFinite(raw) && raw > 0 ? raw : 200;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, delay);
    context.signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
  if (context.signal.aborted) {
    context.onProgress?.({ level: 'info', message: 'Test engine cancelled.', stage: 'cancelled' });
    return { status: 'cancelled', slate: null, message: 'The run was cancelled.', problems: [] };
  }
  const policy = resolveRiskPolicy(options.risk);
  const riskBlock = riskBlockOf(policy);
  const propContext = savedPropContext(options.propContext, false);
  const saved: SavedSlate = {
    schemaVersion: 1,
    runId: context.runId,
    status: 'succeeded',
    startedAt: new Date().toISOString(),
    savedAt: new Date().toISOString(),
    model: options.model,
    risk: riskBlock,
    oddsSource: options.source,
    ...(context.ranBy ? { ranBy: context.ranBy } : {}),
    ...(options.oddsDay ? { oddsDay: options.oddsDay } : {}),
    ...(options.weather ? { weather: fakeWeather() } : {}),
    ...(propContext ? { propContext } : {}),
    title: 'Test engine slate',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            short: 'NFL',
            games: {
              title: 'Test engine slate',
              groups: [
                [
                  [
                    'Harbor FC',
                    'Sat Nov 22, 1:00 PM',
                    '-150',
                    '60.0%',
                    'Ready 0.91',
                    'Take Harbor FC -150',
                    'Test engine. Not a book price.',
                  ],
                ],
              ],
              availability: 'ready',
              decisions: [
                fakeDecision(policy, {
                  id: 'harbor:moneyline',
                  eventId: 'harbor-event',
                  matchup: 'Harbor FC vs Inland',
                  team: 'Harbor FC',
                  opponent: 'Inland',
                  action: 'take',
                  actionLabel: 'Ready 0.91',
                  slip: 'Take Harbor FC -150',
                  comment: 'Test engine. Verification confidence is not a win probability.',
                }),
                fakeDecision(policy, {
                  id: 'dome:moneyline',
                  eventId: 'dome-event',
                  matchup: 'Dome FC vs Roof',
                  team: 'Dome FC',
                  opponent: 'Roof',
                  action: 'pass',
                  actionLabel: 'Pass',
                  slip: 'Pass Dome FC',
                  comment: 'Test engine. Indoor venue.',
                }),
                fakeDecision(policy, {
                  id: 'miss:moneyline',
                  eventId: 'miss-event',
                  matchup: 'Ghost FC vs Missing',
                  team: 'Ghost FC',
                  opponent: 'Missing',
                  action: 'pass',
                  actionLabel: 'Pass',
                  slip: 'Pass Ghost FC',
                  comment: 'Test engine. Forecast missing.',
                }),
              ],
            },
            props: {
              title: 'Player props',
              groups: [],
              note: 'Props were not requested for this test engine.',
              availability: 'empty',
            },
          },
        ],
      },
    ],
  };
  const body = `${JSON.stringify(saved, null, 2)}\n`;
  await mkdir(dirname(context.paths.lastRun), { recursive: true });
  await mkdir(`${context.paths.history}/${context.runId}`, { recursive: true });
  await writeAtomic(context.paths.lastRun, body);
  await writeAtomic(`${context.paths.history}/${context.runId}/slate.json`, body);
  await writeAtomic(
    `${context.paths.history}/${context.runId}/manifest.json`,
    `${JSON.stringify(
      {
        runId: context.runId,
        status: 'succeeded',
        options,
        risk: riskBlock,
        startedAt: saved.startedAt,
        savedAt: saved.savedAt,
      },
      null,
      2,
    )}\n`,
  );
  context.onProgress?.({
    level: 'info',
    message: 'Test engine finished.',
    stage: 'finished',
    completed: 1,
    total: 1,
  });
  return { status: 'succeeded', slate: saved, message: '', problems: [] };
}
