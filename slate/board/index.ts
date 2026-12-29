// One Games board and its Props board. The sport module supplies the odds key, the window, and the brief.
import { info, problem as reportProblem, rethrowIfStopped } from '../../core/progress.js';
import { DECISION_PROMPT_VERSION, decisionBreakerOpen, decisionModel, rerank } from '../../decisions/judge.js';
import { loadScheduleEvents } from '../../espn/schedule.js';
import { buildCoverage, oddsReplayDay, oddsSource } from '../../odds/cache.js';
import { loadPropBoard } from '../../props/board.js';
import { scrubText } from '../../scripts/scrub.js';
import { assertPolicyWithinBounds, type GatePolicy, LEGACY_POLICY } from '../../shared/risk.js';
import type { SavedBoard, SavedDecision, SavedProps, SavedWeatherGame } from '../../shared/saved-slate.js';
import { type ScheduleSpot, scheduleRecord, scheduleSentence, scheduleSpot } from '../../shared/schedule.js';
import {
  type PaceMoneylineCall,
  type PaceTable,
  paceMoneylineCall,
  paceTotalCall,
  seasonYearOf,
} from '../../sports/football/pace.js';
import { paceMoneylineSentence, paceTotalSentence } from '../../sports/football/pace-copy.js';
import type { BoardSource } from '../../sports/types.js';
import { collectWeather } from '../../weather/run.js';
import { formatGate, formatPercent } from '../gate-copy.js';
import { mapPool } from '../pool.js';
import { timed } from '../timing.js';
import { kickoffCell } from '../window.js';

// The gates live in shared/risk.ts. Do not copy a number here.

import {
  decisionComment,
  decisionLabel,
  gameDecisions,
  type Judgment,
  lineContext,
  moneylineSlip,
  outrightComment,
  points,
  sideLabel,
  signed,
  spreadClaim,
  spreadComment,
  spreadSlip,
  totalRow,
} from './decisions.js';
import { onePerEvent, outrightFavorite } from './favorites.js';
import { atBook, getLegs, kickoffLabel, lastWord, priceText, slateGames, withCache } from './legs.js';
import { buildTickets } from './tickets.js';
import { type Check, shortDecisionError, type VerifyClaim, verifyAll } from './verify.js';

async function propTab(
  pending: ReturnType<typeof loadPropBoard>,
  policy: GatePolicy,
  context: { league: string | null; sportLabel: string; sport: string },
  sentences?: Map<string, string>,
): Promise<SavedProps> {
  try {
    const board = await timed('props-odds', context.sportLabel, () => pending);
    if (sentences?.size) {
      for (const claim of board.claims) {
        const sentence = claim.eventId ? sentences.get(claim.eventId) : undefined;
        if (sentence) claim.evidence = `${claim.evidence} ${sentence}`;
      }
    }
    const verified = board.claims.length
      ? await timed('props-verify', context.sportLabel, () =>
          verifyAll(board.claims, policy, { stage: 'props-verify', league: context.league, sport: context.sport }),
        )
      : { checks: [] };
    if (board.remaining != null) info(`Odds API credits remaining: ${board.remaining}.`, { stage: 'odds' });
    return await board.finish(verified.checks, verified.problem);
  } catch (error) {
    const message = shortDecisionError(error, 'Player props failed.');
    return { title: 'Player props', groups: [], note: message, availability: 'failed' };
  }
}

export type BuiltBoard = SavedBoard & { props: SavedProps; weatherGames?: SavedWeatherGame[] };

export type BoardBuildOptions = {
  includeProps?: boolean;
  league?: string;
  policy?: GatePolicy;
  /** Append a weather sentence to the evidence. Off leaves every string unchanged. */
  weather?: boolean;
  /** Append a schedule sentence to the evidence. Off leaves every string unchanged. */
  schedule?: boolean;
};

export async function buildBoard(
  source: BoardSource,
  day: string | undefined,
  options?: BoardBuildOptions,
): Promise<BuiltBoard> {
  const policy = assertPolicyWithinBounds(options?.policy ?? LEGACY_POLICY);
  return buildBoardInner(
    source,
    day,
    options?.includeProps !== false,
    options?.league ?? null,
    policy,
    options?.weather === true,
    options?.schedule === true,
  );
}

function weatherRefs(
  legs: Array<{ eventId: string; team: string; opponent: string; home: boolean; commence: string }>,
) {
  const byEvent = new Map<string, { eventId: string; home: string; away: string; commence: string }>();
  for (const leg of legs) {
    if (!leg.eventId || byEvent.has(leg.eventId)) continue;
    byEvent.set(leg.eventId, {
      eventId: leg.eventId,
      home: leg.home ? leg.team : leg.opponent,
      away: leg.home ? leg.opponent : leg.team,
      commence: leg.commence,
    });
  }
  return [...byEvent.values()];
}

function sentenceMap(games: SavedWeatherGame[] | undefined) {
  const sentences = new Map<string, string>();
  for (const game of games ?? []) {
    if (game.sentence) sentences.set(game.eventId, game.sentence);
  }
  return sentences;
}

function withWeather(text: string, sentence: string | undefined) {
  return sentence ? `${text} ${sentence}` : text;
}

function mergeSentences(weather: Map<string, string>, schedule: Map<string, string>) {
  if (!schedule.size) return weather;
  const merged = new Map(weather);
  for (const [id, sentence] of schedule) {
    const prior = merged.get(id);
    merged.set(id, prior ? `${prior} ${sentence}` : sentence);
  }
  return merged;
}

function attachSchedule(decision: SavedDecision, spots: Map<string, ScheduleSpot>) {
  const spot = spots.get(`${decision.eventId}\n${decision.team}`);
  return spot ? { ...decision, schedule: spot } : decision;
}

/** Keep one moneyline per event. The higher implied price stays. Home wins a tie. */

async function buildBoardInner(
  source: BoardSource,
  day: string | undefined,
  includeProps: boolean,
  league: string | null,
  policy: GatePolicy,
  weather: boolean,
  schedule: boolean,
): Promise<BuiltBoard> {
  const sportLabel = league ?? source.oddsKey;
  const slate = await timed('window', sportLabel, () => source.window(day));
  const outright = source.outright === true;
  const oddsMeta: { cached?: boolean | null } = {};
  const pulled = await timed(
    'odds',
    sportLabel,
    async () => {
      const legs = await getLegs(source.oddsKey, slate.from, slate.to, source.threeWay, outright);
      oddsMeta.cached = legs.cachedAt != null;
      return legs;
    },
    oddsMeta,
  );
  const allLegs = pulled.legs;
  const weatherPromise = weather
    ? collectWeather({
        oddsKey: source.oddsKey,
        league: league ?? source.oddsKey,
        scoreboard: source.scoreboard,
        day,
        games: weatherRefs(allLegs),
      }).catch(() => [] as SavedWeatherGame[])
    : Promise.resolve(undefined);
  const cachedAt = pulled.cachedAt;
  const oddsAt = pulled.oddsAt;
  const coverage = buildCoverage({
    configured: oddsSource(),
    used: pulled.used,
    reads: pulled.reads,
    at: oddsAt || new Date().toISOString(),
  });
  const priced = allLegs.filter((leg) => leg.implied >= policy.minImplied);
  const favoriteOnly = outright ? outrightFavorite(priced) : onePerEvent(priced);
  const legs = favoriteOnly.kept;
  const game = favoriteOnly.games === 1 ? 'game' : 'games';
  const guardSentence =
    favoriteOnly.games > 0
      ? `${favoriteOnly.games} near-even ${game} kept ${favoriteOnly.games === 1 ? 'its' : 'their'} favorite only.`
      : '';
  if (favoriteOnly.games > 0) {
    info(`${favoriteOnly.games} near-even ${game} kept ${favoriteOnly.games === 1 ? 'its' : 'their'} favorite only`, {
      stage: 'odds',
    });
  }
  const propBoard =
    source.profile === null || !includeProps ? null : loadPropBoard(slateGames(allLegs), source.profile, policy);
  propBoard?.catch(() => {});
  // Canonical events, not display phrases (R07): alias spellings count once.
  const games = new Set(legs.map((leg) => leg.eventKey)).size;
  const replay = oddsReplayDay();
  const floorText = formatPercent(policy.minImplied);
  const drivers = `${games} driver${games === 1 ? '' : 's'} priced at ${floorText} or better`;
  const title = outright
    ? replay
      ? `${slate.label}. Odds saved on ${replay}: ${drivers}.`
      : `${slate.label}: ${drivers}.`
    : replay
      ? `${slate.label}. Odds saved on ${replay}: ${games} game${games === 1 ? '' : 's'} with a favorite at ${floorText} or better.`
      : `${slate.label}: ${games} upcoming game${games === 1 ? '' : 's'} with a favorite at ${floorText} or better.`;
  const skippedProps: SavedProps =
    source.profile === null || includeProps
      ? {
          title: outright ? 'Props' : 'Player props',
          groups: [] as string[][][],
          note: source.propsNote,
          availability: 'empty',
        }
      : {
          title: 'Player props',
          groups: [],
          note: 'Props were not requested for this run.',
          availability: 'empty',
        };
  const noteFor = (note?: string) =>
    withCache(
      [note, guardSentence, ...pulled.omitted].filter(Boolean).join(' '),
      cachedAt,
      source.fanduelNote,
      coverage,
    );
  info(title, { stage: 'odds' });
  if (!legs.length) {
    const weatherGames = await weatherPromise;
    const props = propBoard
      ? await propTab(propBoard, policy, { league, sportLabel, sport: source.oddsKey }, sentenceMap(weatherGames))
      : skippedProps;
    info('No qualifying legs.', { stage: 'odds' });
    return {
      title,
      groups: [],
      note: noteFor('No qualifying legs.'),
      props,
      oddsAt,
      availability: 'empty',
      cached: cachedAt != null,
      decisions: [],
      sourceCoverage: coverage,
      ...(weatherGames ? { weatherGames } : {}),
    };
  }

  const schedulePromise = loadScheduleEvents({
    oddsKey: source.oddsKey,
    scoreboard: source.scoreboard,
    kickoffs: legs.map((leg) => leg.commence),
  }).catch((error: unknown) => {
    rethrowIfStopped(error);
    return null;
  });
  const briefs = await timed('briefs', sportLabel, () =>
    mapPool(legs, 6, async (leg) => {
      const brief = await source.getBrief(leg);
      return { leg, brief, observedAt: new Date().toISOString() };
    }),
  );
  const weatherGames = await weatherPromise;
  const scheduleRead = await schedulePromise;
  const sentences = sentenceMap(weatherGames);
  if (sentences.size) {
    for (const row of briefs) {
      const sentence = sentences.get(row.leg.eventId);
      if (sentence) row.brief.text = `${row.brief.text} ${sentence}`;
    }
  }
  const scheduleSentences = new Map<string, string>();
  const scheduleSpots = new Map<string, ScheduleSpot>();
  if (scheduleRead) {
    for (const row of briefs) {
      const homeName = row.leg.home ? row.leg.team : row.leg.opponent;
      const awayName = row.leg.home ? row.leg.opponent : row.leg.team;
      const homeRecord = scheduleRecord(row.leg.home ? row.brief.pick.record : row.brief.opponent.record);
      const awayRecord = scheduleRecord(row.leg.home ? row.brief.opponent.record : row.brief.pick.record);
      const home = scheduleSpot(scheduleRead.events, homeName, row.leg.commence, homeRecord, scheduleRead.covered);
      const away = scheduleSpot(scheduleRead.events, awayName, row.leg.commence, awayRecord, scheduleRead.covered);
      if (home) scheduleSpots.set(`${row.leg.eventId}\n${homeName}`, home);
      if (away) scheduleSpots.set(`${row.leg.eventId}\n${awayName}`, away);
      if (!schedule) continue;
      const sentence = scheduleSentence(home, away);
      if (!sentence) continue;
      row.brief.text = `${row.brief.text} ${sentence}`;
      scheduleSentences.set(row.leg.eventId, sentence);
    }
  }
  const missed = weatherGames?.filter((game) => game.status === 'unavailable').length ?? 0;
  if (missed > 0)
    info(`Weather was on. ${missed} game${missed === 1 ? '' : 's'} had no forecast.`, { stage: 'briefs' });
  // One season table for the whole board, only when the source set the hook.
  // The source owns the call, the way it owns getBrief; a failed read leaves
  // the board without pace instead of failing the board.
  const pacePending = (async (): Promise<PaceTable | null> => {
    if (!source.pace || !allLegs.length) return null;
    try {
      const earliest = allLegs.reduce((first, leg) =>
        Date.parse(leg.commence) < Date.parse(first.commence) ? leg : first,
      );
      const seasonYear = seasonYearOf(earliest.commence);
      if (seasonYear == null) return null;
      return await source.pace(seasonYear);
    } catch {
      return null;
    }
  })();
  const shorts = new Map<string, string>();
  if (source.shortNames) {
    for (const { leg, brief } of briefs) {
      shorts.set(leg.team, brief.pick.short);
      shorts.set(leg.opponent, brief.opponent.short);
      shorts.set(brief.pick.name, brief.pick.short);
      shorts.set(brief.opponent.name, brief.opponent.short);
    }
  }
  const nick = (name: string) => shorts.get(name) ?? lastWord(name);
  let rankProblem = '';
  let ranked: Awaited<ReturnType<typeof rerank>>;
  try {
    ranked = await timed('rerank', sportLabel, () =>
      rerank({
        query: source.query,
        items: briefs.map((row) => ({ id: row.leg.id, text: `${row.leg.pick}. ${row.brief.text}` })),
        topK: policy.rerankTopK,
        minRelevance: policy.rerankMin,
        stage: 'rerank',
        league,
        sport: source.oddsKey,
      }),
    );
    rankProblem = scrubText(ranked.problem ?? '');
  } catch (error) {
    rethrowIfStopped(error);
    rankProblem = shortDecisionError(error, 'The decision check failed.');
    reportProblem(rankProblem, { stage: 'rerank' });
    // When the run breaker is open there is nothing to verify: Games and Props
    // verification both fail fast (R12).
    ranked = { items: [], scored: [], ...(decisionBreakerOpen() ? { stopped: true } : {}) };
  }
  const scoreOf = new Map(ranked.scored.map((item) => [item.id, item.relevance]));
  const rankedIds = new Set(ranked.items.map((item) => item.id));

  // Pace calls for every priced row: one moneyline sentence per side, and one
  // total sentence per side of the game's total. A row without both team
  // marks, or a game the table cannot price, keeps today's comment.
  const paceTable = await pacePending;
  const paceMoney = new Map<string, PaceMoneylineCall>();
  const paceMoneySentences = new Map<string, string>();
  const paceTotalSentences = new Map<string, { Over: string; Under: string }>();
  if (paceTable) {
    const sidesByEvent = new Map<string, { home: number | null; away: number | null }>();
    for (const leg of allLegs) {
      const sides = sidesByEvent.get(leg.eventId) ?? { home: null, away: null };
      if (leg.home) sides.home = leg.price;
      else sides.away = leg.price;
      sidesByEvent.set(leg.eventId, sides);
    }
    for (const { leg, brief } of briefs) {
      const homeAbbr = (leg.home ? brief.pick.mark?.abbr : brief.opponent.mark?.abbr) ?? null;
      const awayAbbr = (leg.home ? brief.opponent.mark?.abbr : brief.pick.mark?.abbr) ?? null;
      if (!homeAbbr || !awayAbbr) continue;
      const sides = sidesByEvent.get(leg.eventId);
      const otherAmerican = (leg.home ? sides?.away : sides?.home) ?? null;
      const moneyCall = paceMoneylineCall(paceTable, {
        homeAbbr,
        awayAbbr,
        kickoff: leg.commence,
        side: leg.home ? 'home' : 'away',
        american: leg.price,
        otherAmerican,
      });
      if (moneyCall) {
        paceMoney.set(leg.id, moneyCall);
        const sentence = otherAmerican == null ? '' : paceMoneylineSentence(moneyCall);
        if (sentence) paceMoneySentences.set(leg.id, sentence);
      }
      if (leg.total) {
        const base = {
          homeAbbr,
          awayAbbr,
          kickoff: leg.commence,
          overPrice: leg.total.overPrice,
          underPrice: leg.total.underPrice,
        };
        const overCall = paceTotalCall(paceTable, { ...base, line: leg.total.point, side: 'Over' });
        const underCall = paceTotalCall(paceTable, {
          ...base,
          line: leg.total.point,
          side: 'Under',
        });
        const sentences = {
          Over: overCall ? paceTotalSentence(overCall) : '',
          Under: underCall ? paceTotalSentence(underCall) : '',
        };
        if (sentences.Over || sentences.Under) paceTotalSentences.set(leg.id, sentences);
      }
    }
  }

  const claims = briefs.flatMap(({ leg, brief }) => {
    const batchKey = leg.eventId;
    const rows: VerifyClaim[] = rankedIds.has(leg.id)
      ? [
          {
            id: leg.id,
            batchKey,
            claim: `${leg.pick} on ${kickoffLabel(leg.commence)}.`,
            evidence: brief.text,
          },
        ]
      : [];
    if (leg.spread) {
      rows.push({
        id: `${leg.id}:spread`,
        batchKey,
        claim: spreadClaim(leg, source.unit),
        evidence: withWeather(lineContext(leg, brief), sentences.get(leg.eventId)),
      });
    }
    if (leg.total) {
      const when = kickoffLabel(leg.commence);
      const lineEvidence = withWeather(lineContext(leg, brief), sentences.get(leg.eventId));
      rows.push(
        {
          id: `${leg.id}:over`,
          batchKey,
          claim: `${leg.game} goes over ${points(leg.total.point)} total ${source.unit} on ${when}.`,
          evidence: lineEvidence,
        },
        {
          id: `${leg.id}:under`,
          batchKey,
          claim: `${leg.game} stays under ${points(leg.total.point)} total ${source.unit} on ${when}.`,
          evidence: lineEvidence,
        },
      );
    }
    return rows;
  });
  const verified =
    claims.length && !ranked.stopped
      ? await timed('verify', sportLabel, () =>
          verifyAll(claims, policy, { stage: 'games-verify', league, sport: source.oddsKey }),
        )
      : { checks: [] as (Check & { id: string })[], problem: undefined as string | undefined };
  const problem = [rankProblem, verified.problem].filter(Boolean).join(' ');
  const verdict = new Map(verified.checks.map((check) => [check.id, check]));
  const ordered = [...briefs].sort((a, b) => b.leg.implied - a.leg.implied);
  const claimOf = new Map(claims.map((row) => [row.id, row.claim]));
  // Provenance shared by every decision on this board (R13). The provider model
  // version, the full probabilities, and the call timing ride on each check.
  const prov = {
    sport: source.oddsKey,
    league: league ?? null,
    provider: decisionModel(),
    promptVersion: DECISION_PROMPT_VERSION,
    gates: {
      favoriteMin: policy.minImplied,
      rerankMin: policy.rerankMin,
      topK: policy.rerankTopK,
      verifyMin: policy.verifyMin,
      ticketSizes: [...policy.ticketSizes],
      maxTickets: policy.maxTickets,
      propMinSampleGames: policy.propMinSampleGames,
    },
    quoteAt: oddsAt || null,
    quoteState: (cachedAt != null ? 'cached' : 'live') as 'cached' | 'live',
    evidenceCutoff: null as string | null,
  };

  const judgmentFor = (id: string): Judgment => {
    const check = verdict.get(id);
    if (!rankedIds.has(id)) {
      const relevance = scoreOf.get(id);
      if (relevance == null) return { kind: 'missed', stage: 'rerank' };
      if (relevance >= policy.rerankMin) return { kind: 'dropped', relevance, reason: 'cap' };
      return { kind: 'dropped', relevance, reason: 'gate' };
    }
    if (!check) return { kind: 'missed', stage: 'verify' };
    return {
      kind: 'checked',
      verdict: check.verdict,
      confidence: check.confidence,
      status: check.status,
    };
  };

  const groups = ordered.map(({ leg, brief }) => {
    const judgment = judgmentFor(leg.id);
    const when = kickoffCell(leg.commence);
    const paceSentence = paceMoneySentences.get(leg.id) ?? null;
    const moneyline = [
      leg.phrase ? `${leg.team} ${leg.phrase}` : leg.team,
      when,
      priceText(leg.price),
      `${(leg.implied * 100).toFixed(1)}%`,
      decisionLabel(judgment, policy),
      moneylineSlip(leg, judgment, nick),
      outright
        ? outrightComment(leg, brief, judgment, policy)
        : decisionComment(leg, brief, judgment, nick, source.shortNames, paceSentence, policy),
    ];
    const spreadCheck = verdict.get(`${leg.id}:spread`);
    const spread = !leg.spread
      ? ['  Spread', when, 'n/a', 'n/a', 'No line', 'Pass', 'No book posted a spread.']
      : !spreadCheck
        ? [
            '  Spread',
            when,
            signed(leg.spread.point),
            priceText(leg.spread.price),
            'No call',
            'Pass',
            `${atBook(`${nick(leg.team)} ${signed(leg.spread.point)} (${priceText(leg.spread.price)})`, leg.spreadBook)} Verify did not return a spread decision.`,
          ]
        : [
            '  Spread',
            when,
            signed(leg.spread.point),
            priceText(leg.spread.price),
            sideLabel(spreadCheck, policy),
            spreadSlip(leg, spreadCheck, nick),
            spreadComment(leg, brief, spreadCheck, nick, policy),
          ];
    if (outright) return [moneyline];
    const overCheck = verdict.get(`${leg.id}:over`);
    const underCheck = verdict.get(`${leg.id}:under`);
    const total = totalRow(
      leg,
      brief,
      overCheck,
      underCheck,
      nick,
      when,
      paceTotalSentences.get(leg.id) ?? null,
      policy,
    );
    return [moneyline, spread, total];
  });

  const gameRows = ordered.map(({ leg, brief, observedAt }) =>
    gameDecisions(
      leg,
      brief,
      judgmentFor(leg.id),
      verdict.get(leg.id),
      verdict.get(`${leg.id}:spread`),
      verdict.get(`${leg.id}:over`),
      verdict.get(`${leg.id}:under`),
      nick,
      outright,
      source.shortNames,
      scoreOf.get(leg.id) ?? null,
      brief.text,
      { ...prov, evidenceObservedAt: observedAt, evidenceCutoff: leg.commence },
      ranked,
      claimOf,
      paceMoneySentences.get(leg.id) ?? null,
      paceTotalSentences.get(leg.id) ?? null,
      policy,
    ),
  );
  const decisions = gameRows.flatMap((row) => row.decisions).map((decision) => attachSchedule(decision, scheduleSpots));
  const derivedDecisions = gameRows
    .flatMap((row) => row.derived)
    .map((decision) => attachSchedule(decision, scheduleSpots));
  const meta = {
    decisions,
    ...(derivedDecisions.length ? { derivedDecisions } : {}),
    cached: cachedAt != null,
    availability: groups.length ? ('ready' as const) : ('empty' as const),
    sourceCoverage: coverage,
  };

  const keep = verified.checks
    .filter((check) => check.status === 'ready' && check.verdict === 'supported')
    .flatMap((check) => {
      const leg = legs.find((item) => item.id === check.id);
      return leg ? [leg] : [];
    });
  const props = propBoard
    ? await propTab(
        propBoard,
        policy,
        { league, sportLabel, sport: source.oddsKey },
        mergeSentences(sentences, scheduleSentences),
      )
    : skippedProps;
  if (keep.length < 2) {
    const names = keep.map((leg) => nick(leg.team));
    const onlyName = names.length === 1 ? (source.shortNames ? names[0] : `the ${names[0]}`) : '';
    const gate = formatGate(policy.verifyMin);
    const only = onlyName ? ` Only ${onlyName} cleared ${gate}.` : '';
    const note = [`No parlay. A ticket needs two legs the brief supports at ${gate} or better.${only}`, problem]
      .filter(Boolean)
      .join(' ');
    return { title, groups, note: noteFor(note), props, oddsAt, ...meta, ...(weatherGames ? { weatherGames } : {}) };
  }

  const { ticketGroups, savedTickets } = buildTickets({ keep, policy, nick, paceMoney, outright, briefs });
  return {
    title,
    groups,
    ticketGroups,
    tickets: savedTickets,
    note: noteFor(problem || undefined),
    props,
    oddsAt,
    ...meta,
    ...(weatherGames ? { weatherGames } : {}),
  };
}

export { implied } from '../../shared/parlay-math.js';
export {
  droppedCall,
  formatConfidence,
  type Judgment,
  moneylineSlip,
  spreadSlip,
  totalSlip,
} from './decisions.js';
export { cacheSentence, toDecimal } from './legs.js';
export { groupClaimsByBatch, VERIFY_WORKERS } from './verify.js';
