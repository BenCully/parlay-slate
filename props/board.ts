// Player props for one sport. The sport module supplies the markets and the ESPN lookups.
// Lines come from The Odds API event odds (same key as the slate).
// The brief is the player's ESPN game log. No extra account.
import { info } from '../core/progress.js';
import { decisionModel, PROPS_PROMPT_VERSION } from '../decisions/judge.js';
import { type InjuryReading, nameKey } from '../espn/evidence.js';
import type { PlayerRef } from '../espn/players.js';
import { BOOKS, bookLabel } from '../odds/books.js';
import {
  type BookRead,
  buildCoverage,
  isDirectOddsSource,
  type OddsBook,
  type OddsOutcome,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
} from '../odds/cache.js';
import { scrubText } from '../scripts/scrub.js';
import { implied } from '../shared/parlay-math.js';
import { assertPolicyWithinBounds, type GatePolicy, LEGACY_POLICY } from '../shared/risk.js';
import type { DecisionAction, SavedDecision, SavedTeamMark, SourceCoverage } from '../shared/saved-slate.js';
import { formatConfidence } from '../slate/board/index.js';
import { formatGate } from '../slate/gate-copy.js';
import { mapPool } from '../slate/pool.js';
import { actionFromVerdict, decisionRecord } from '../slate/records.js';
import { kickoffCell } from '../slate/window.js';
import { applySampleGate, finishBoard, propMarks } from './decisions.js';
import { nick, teamMarketLines } from './lines.js';
import { claimsFor, coreRow, extraRow } from './rows.js';
import type { Claim, PropCheck, PropProfile, SlateGame } from './types.js';

// The gates live in shared/risk.ts. Do not copy a number here.

async function fetchEvent(eventId: string, profile: PropProfile, cacheOnly: boolean) {
  const url =
    `https://api.the-odds-api.com/v4/sports/${profile.sport}/events/${eventId}/odds` +
    `?regions=us&oddsFormat=american&markets=${profile.markets.join(',')}`;
  const result = await oddsGet(url, undefined, { cacheOnly });
  if (result.skipped) return { skipped: true as const };
  if (!result.body || Array.isArray(result.body)) throw new Error('Odds API returned an unexpected payload.');
  return {
    skipped: false as const,
    body: result.body,
    remaining: result.cached ? null : result.remaining,
    cached: result.cached,
    savedAt: result.savedAt,
    omitted: result.omitted ?? [],
    reads: result.reads ?? [],
    used: oddsRequestSource(url),
  };
}

export async function loadPropBoard(games: SlateGame[], profile: PropProfile, policy: GatePolicy = LEGACY_POLICY) {
  policy = assertPolicyWithinBounds(policy);
  const notes: string[] = [];
  let remaining: number | null = null;
  let cachedGames = 0;
  let skipped = 0;
  if (!games.length) {
    return {
      claims: [] as Claim[],
      remaining,
      claimOf: new Map<string, string>(),
      async finish(_checks: Array<PropCheck & { id: string }>, problem?: string) {
        return finishBoard(
          [],
          new Map(),
          problem ? [problem, 'No upcoming games to price.'] : ['No upcoming games to price.'],
          profile,
          new Map(),
          new Map(),
          undefined,
          policy,
        );
      },
    };
  }

  const what = profile.logLabel ? `${profile.logLabel} player props` : 'player props';
  info(`Pulling ${what} for ${games.length} game${games.length === 1 ? '' : 's'}...`, {
    stage: 'props',
  });
  const reads: BookRead[] = [];
  let used: string | null = null;
  const events = await mapPool(games, 3, async (game) => {
    try {
      const result = await fetchEvent(game.eventId, profile, false);
      if (result.skipped) {
        skipped += 1;
        return {
          game,
          books: [] as OddsBook[],
          error: '',
          skipped: true,
          quote: { at: null, state: 'live' as const },
        };
      }
      if (result.cached) cachedGames += 1;
      else if (result.remaining != null) remaining = result.remaining;
      if (result.omitted?.length) notes.push(result.omitted.join(' '));
      reads.push(...result.reads);
      used ??= result.used;
      return {
        game,
        books: result.body.bookmakers,
        error: '',
        skipped: false,
        quote: {
          at: result.savedAt || null,
          state: (result.cached ? 'cached' : 'live') as 'cached' | 'live',
        },
      };
    } catch (error) {
      const message = scrubText(error instanceof Error ? error.message : 'props request failed');
      return {
        game,
        books: [] as OddsBook[],
        error: message,
        skipped: false,
        quote: { at: null, state: 'live' as const },
      };
    }
  });

  const teamNames = [...new Set(games.flatMap((game) => [game.home, game.away]))];
  const shorts = new Map<string, string>();
  if (profile.teamShort) {
    const found = await Promise.all(teamNames.map(async (name) => [name, await profile.teamShort!(name)] as const));
    for (const [name, short] of found) if (short) shorts.set(name, short);
  }
  const label = (name: string) => shorts.get(name) ?? nick(name);
  const rosters = await profile.loadRosters(teamNames);
  const failedRosters = new Set(rosters.failed);
  if (rosters.failed.length) {
    notes.push(`ESPN roster missing for ${rosters.failed.map(nick).join(', ')}.`);
  }

  if (skipped) {
    const left = remaining == null ? '' : ` ${remaining} credits remaining.`;
    const line = `Skipped ${skipped} prop board${skipped === 1 ? '' : 's'}.${left}`;
    info(line, { stage: 'props' });
    notes.push(line);
  }

  const jobs = events.flatMap((event) => {
    if (event.skipped) return [];
    if (event.error) {
      notes.push(`${nick(event.game.away)} at ${nick(event.game.home)}: ${event.error}.`);
      return [];
    }
    const teams = [
      {
        name: event.game.away,
        home: false,
        implied: event.game.awayImplied,
        opponent: event.game.home,
      },
      {
        name: event.game.home,
        home: true,
        implied: event.game.homeImplied,
        opponent: event.game.away,
      },
    ].sort((a, b) => b.implied - a.implied);
    return teams.map((team) => ({
      game: event.game,
      team,
      books: event.books,
      quote: event.quote,
      rosterFailed: failedRosters.has(team.name),
    }));
  });
  const built = await mapPool(jobs, 6, async (job) => {
    const markets = new Map(
      profile.markets.map((market) => {
        return [market, teamMarketLines(job.books, market, job.team.name, rosters.match)] as const;
      }),
    );
    const core = await Promise.all(
      profile.core.map((info) =>
        coreRow(
          job.game,
          job.team,
          info,
          markets.get(info.market) ?? { lines: [], posted: false },
          rosters.match,
          profile,
          label,
          job.quote,
          job.rosterFailed,
        ),
      ),
    );
    const featured = new Set(core.flatMap((row) => (row.kind === 'missing' ? [] : [nameKey(row.player.name)])));
    const extra = await extraRow(
      job.game,
      job.team,
      markets,
      rosters.match,
      featured,
      profile,
      label,
      job.quote,
      job.rosterFailed,
    );
    return [...core, extra];
  });

  const claims = built.flat().flatMap(claimsFor);
  const claimOf = new Map(claims.map((claim) => [claim.id, claim.claim]));
  if (cachedGames) {
    const replay = oddsReplayDay();
    const requests = `prop request${games.length === 1 ? '' : 's'}`;
    info(
      replay
        ? `Odds cache hit for ${cachedGames} of ${games.length} ${requests} saved on ${replay}. Nothing was fetched.`
        : `Odds cache hit for ${cachedGames} of ${games.length} ${requests}.`,
    );
    const source = oddsSource();
    const label = oddsSourceLabel(source);
    notes.push(
      replay
        ? `${cachedGames} of ${games.length} prop boards used odds saved on ${replay}.`
        : isDirectOddsSource(source)
          ? `${cachedGames} of ${games.length} prop boards used cached ${label} prices. npm start -- --fresh reads ${label} again.`
          : `${cachedGames} of ${games.length} prop boards used saved Odds API prices. A run without that source reads the books.`,
    );
  }
  return {
    claims,
    remaining,
    claimOf,
    async finish(checks: Array<PropCheck & { id: string }>, problem?: string) {
      const verdicts = new Map(checks.map((check) => [check.id, check]));
      // One quote time per tab: the latest read across the games (R15).
      const at =
        events
          .map((event) => event.quote.at)
          .reduce(
            (latest, at) => (at != null && (latest == null || Date.parse(at) > Date.parse(latest)) ? at : latest),
            null as string | null,
          ) ?? new Date().toISOString();
      const coverage = reads.length
        ? buildCoverage({ configured: oddsSource(), used: used ?? oddsSource(), reads, at })
        : undefined;
      const quoted = events.filter((event) => !event.skipped && !event.error);
      const maxAt = quoted
        .map((event) => event.quote.at)
        .reduce(
          (latest, at) => (at != null && (latest == null || Date.parse(at) > Date.parse(latest)) ? at : latest),
          null as string | null,
        );
      // No quoted event means no read happened: leave oddsAt/cached absent
      // (unknown) instead of asserting a live read that never occurred.
      const quote =
        quoted.length > 0
          ? { oddsAt: maxAt, cached: quoted.every((event) => event.quote.state === 'cached') }
          : undefined;
      return finishBoard(
        built,
        verdicts,
        problem ? [problem, ...notes] : notes,
        profile,
        shorts,
        claimOf,
        coverage,
        policy,
        quote,
      );
    },
  };
}

export { pickLayeredExtra } from './lines.js';
export type { MarketInfo, PropCheck, PropProfile, SlateGame } from './types.js';
