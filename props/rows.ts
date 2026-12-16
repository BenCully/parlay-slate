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
import { gateSentence, idFor, lineText, sideLabel, slipText, support, thingFor } from './decisions.js';
import {
  injurySentence,
  kickoffLabel,
  namedTeam,
  nick,
  pickLayeredExtra,
  points,
  postedLines,
  priceText,
  teamMarketLines,
} from './lines.js';
import type {
  Brief,
  Built,
  Claim,
  ExtraOption,
  MarketInfo,
  Posted,
  PropCheck,
  PropProfile,
  QuoteRead,
  SideName,
  SingleRow,
  SlateGame,
  TeamMarket,
  YardRow,
} from './types.js';

// The gates live in shared/risk.ts. Do not copy a number here.

export function claimsFor(row: Built): Claim[] {
  if (row.kind === 'missing') return [];
  if (row.kind === 'single') {
    return [
      {
        id: row.id,
        claim: claimText(row.player.name, row.info, row.side, row.point, row.opponent, row.commence),
        evidence: row.brief.evidence,
      },
    ];
  }
  return [
    {
      id: row.overId,
      claim: claimText(row.player.name, row.info, 'Over', row.point, row.opponent, row.commence),
      evidence: row.overBrief.evidence,
    },
    {
      id: row.underId,
      claim: claimText(row.player.name, row.info, 'Under', row.point, row.opponent, row.commence),
      evidence: row.underBrief.evidence,
    },
  ];
}

function claimText(
  player: string,
  info: MarketInfo,
  side: SideName,
  point: number | null,
  opponent: string,
  commence: string,
) {
  const when = kickoffLabel(commence);
  if (info.yes && (info.market === 'player_anytime_td' || side === 'Yes')) {
    return info.yes.claim(player, opponent, when);
  }
  const word = side === 'Over' ? 'more than' : 'fewer than';
  return `${player} has ${word} ${points(point ?? 0)} ${info.phrase} against ${opponent} on ${when}.`;
}

async function describe(
  player: PlayerRef,
  info: MarketInfo,
  side: 'over' | 'under' | 'yes',
  point: number | null,
  team: string,
  opponent: string,
  home: boolean,
  commence: string,
  profile: PropProfile,
): Promise<Brief> {
  const [stat, injury] = await Promise.all([
    profile.recentStat(player, info.stat, info.phrase, Date.parse(commence)),
    profile.injuryFor(team, player.name, Date.parse(commence)),
  ]);
  const place = home ? 'at home' : 'on the road';
  const when = kickoffLabel(commence);
  const health = injurySentence(player.name, team, injury);
  const line = stat(side, point);
  const blurb = `${health} ${line.text}`;
  return {
    blurb,
    evidence: `${player.name} (${player.pos || 'player'}), ${team}, ${place} against ${opponent}, ${when}. ${blurb}`,
    observedAt: new Date().toISOString(),
    injury,
    sampleGames: line.games,
  };
}

export async function coreRow(
  game: SlateGame,
  team: { name: string; home: boolean; opponent: string },
  info: MarketInfo,
  market: TeamMarket,
  match: (team: string, player: string) => PlayerRef | null,
  profile: PropProfile,
  label: (name: string) => string,
  quote: QuoteRead,
  rosterFailed: boolean,
): Promise<Built> {
  // Lines already come from the first book whose posted lines match this team
  // (R06); the roster match runs again to pair each line with its player.
  const matched = market.lines.flatMap((line) => {
    const player = match(team.name, line.playerName);
    return player ? [{ line, player }] : [];
  });
  if (!matched.length) {
    // A failed roster read cannot say the book posted nothing (R02). A posted
    // market that matched nobody is a different failure from one nobody
    // posted (R06).
    if (!market.posted) {
      const reason = `No ${info.label.toLowerCase()} line was posted for a ${label(team.name)} player.`;
      return {
        kind: 'missing',
        team: team.name,
        eventId: game.eventId,
        label: info.label,
        reason,
        commence: game.commence,
        quote,
      };
    }
    const reason = rosterFailed
      ? `The ${label(team.name)} roster was unavailable on ESPN, so a posted line could not be matched to a player.`
      : `A ${info.label.toLowerCase()} line was posted, but no posted player matched the ${label(team.name)} roster on ESPN.`;
    return {
      kind: 'missing',
      team: team.name,
      eventId: game.eventId,
      label: info.label,
      reason,
      commence: game.commence,
      quote,
    };
  }
  if (info.yes) {
    const priced = matched
      .flatMap((row) => {
        const yes = row.line.yesPrice;
        const touchdownOver = row.line.overPrice != null && row.line.underPrice == null ? row.line.overPrice : null;
        const price = yes ?? touchdownOver;
        return price == null ? [] : [{ row, price }];
      })
      .sort((a, b) => (implied(b.price) ?? 0) - (implied(a.price) ?? 0));
    const best = priced[0];
    if (!best) {
      const reason =
        info.market === 'player_anytime_td'
          ? `No anytime touchdown price was posted for ${namedTeam(team.name, label, profile)}.`
          : `No ${info.label.toLowerCase()} price was posted for ${namedTeam(team.name, label, profile)}.`;
      return {
        kind: 'missing',
        team: team.name,
        eventId: game.eventId,
        label: info.label,
        reason,
        commence: game.commence,
        quote,
      };
    }
    const price = best.price;
    return {
      kind: 'single',
      eventId: game.eventId,
      team: team.name,
      opponent: team.opponent,
      home: team.home,
      commence: game.commence,
      player: best.row.player,
      info,
      side: 'Yes',
      point: null,
      price,
      implied: implied(price) ?? 0,
      id: idFor(game.eventId, info.market, best.row.player.name, 'yes'),
      extra: false,
      book: best.row.line.book,
      quote,
      brief: await describe(
        best.row.player,
        info,
        'yes',
        null,
        team.name,
        team.opponent,
        team.home,
        game.commence,
        profile,
      ),
    };
  }
  const best = matched
    .filter((row) => row.line.point != null && row.line.overPrice != null && row.line.underPrice != null)
    .sort((a, b) => b.line.point! - a.line.point!)[0];
  if (!best && profile.allowOneSide) {
    const oneSided: { row: (typeof matched)[number]; side: 'Over' | 'Under'; price: number }[] = [];
    for (const row of matched) {
      if (row.line.point == null) continue;
      if (row.line.overPrice != null && row.line.underPrice == null)
        oneSided.push({ row, side: 'Over', price: row.line.overPrice });
      else if (row.line.underPrice != null && row.line.overPrice == null)
        oneSided.push({ row, side: 'Under', price: row.line.underPrice });
    }
    oneSided.sort((a, b) => b.row.line.point! - a.row.line.point! || (implied(b.price) ?? 0) - (implied(a.price) ?? 0));
    const picked = oneSided[0];
    if (picked) {
      const sideWord = picked.side === 'Over' ? 'over' : 'under';
      return {
        kind: 'single',
        eventId: game.eventId,
        team: team.name,
        opponent: team.opponent,
        home: team.home,
        commence: game.commence,
        player: picked.row.player,
        info,
        side: picked.side,
        point: picked.row.line.point,
        price: picked.price,
        implied: implied(picked.price) ?? 0,
        id: idFor(game.eventId, info.market, picked.row.player.name, sideWord),
        extra: false,
        book: picked.row.line.book,
        quote,
        brief: await describe(
          picked.row.player,
          info,
          sideWord,
          picked.row.line.point,
          team.name,
          team.opponent,
          team.home,
          game.commence,
          profile,
        ),
      };
    }
  }
  if (!best)
    return {
      kind: 'missing',
      team: team.name,
      eventId: game.eventId,
      label: info.label,
      reason: `No ${info.label.toLowerCase()} over/under was posted for ${namedTeam(team.name, label, profile)}.`,
      commence: game.commence,
      quote,
    };
  const [overBrief, underBrief] = await Promise.all([
    describe(best.player, info, 'over', best.line.point, team.name, team.opponent, team.home, game.commence, profile),
    describe(best.player, info, 'under', best.line.point, team.name, team.opponent, team.home, game.commence, profile),
  ]);
  return {
    kind: 'yard',
    eventId: game.eventId,
    team: team.name,
    opponent: team.opponent,
    home: team.home,
    commence: game.commence,
    player: best.player,
    info,
    point: best.line.point!,
    overPrice: best.line.overPrice!,
    underPrice: best.line.underPrice!,
    overId: idFor(game.eventId, info.market, best.player.name, 'over'),
    underId: idFor(game.eventId, info.market, best.player.name, 'under'),
    overBrief,
    underBrief,
    book: best.line.book,
    quote,
  };
}

export async function extraRow(
  game: SlateGame,
  team: { name: string; home: boolean; opponent: string },
  markets: Map<string, TeamMarket>,
  match: (team: string, player: string) => PlayerRef | null,
  featured: Set<string>,
  profile: PropProfile,
  label: (name: string) => string,
  quote: QuoteRead,
  rosterFailed: boolean,
): Promise<Built> {
  const options: ExtraOption[] = [];
  for (const info of profile.extra) {
    for (const posted of markets.get(info.market)?.lines ?? []) {
      const ref = match(team.name, posted.playerName);
      if (!ref) continue;
      if (info.yes) {
        if (posted.yesPrice == null) continue;
        options.push({
          implied: implied(posted.yesPrice) ?? 0,
          market: info.market,
          player: ref.name,
          info,
          posted,
          ref,
          side: 'Yes',
          price: posted.yesPrice,
        });
        continue;
      }
      if (posted.point == null) continue;
      const sides: { side: 'Over' | 'Under'; price: number | null }[] = [
        { side: 'Over', price: posted.overPrice },
        { side: 'Under', price: posted.underPrice },
      ];
      for (const side of sides) {
        if (side.price == null) continue;
        options.push({
          implied: implied(side.price) ?? 0,
          market: info.market,
          player: ref.name,
          info,
          posted,
          ref,
          side: side.side,
          price: side.price,
        });
      }
    }
  }
  const real = options.filter((option) => profile.realExtra(option));
  const featuredReal = real.filter((option) => profile.featureExtra(option, featured));
  const tiers = profile.extraFallback ? [featuredReal, real, options] : [featuredReal];
  const picked = pickLayeredExtra(team.name, tiers);
  if (!picked) {
    const reason = rosterFailed
      ? `The ${label(team.name)} roster was unavailable on ESPN, so no extra could be matched.`
      : `No featured player had a usable extra for ${namedTeam(team.name, label, profile)}.`;
    return {
      kind: 'missing',
      team: team.name,
      eventId: game.eventId,
      label: 'Extra',
      reason,
      commence: game.commence,
      quote,
    };
  }
  const sideWord = picked.side === 'Over' ? 'over' : picked.side === 'Under' ? 'under' : 'yes';
  return {
    kind: 'single',
    eventId: game.eventId,
    team: team.name,
    opponent: team.opponent,
    home: team.home,
    commence: game.commence,
    player: picked.ref,
    info: picked.info,
    side: picked.side,
    point: picked.posted.point,
    price: picked.price,
    implied: picked.implied,
    id: idFor(game.eventId, picked.market, picked.ref.name, sideWord),
    extra: true,
    book: picked.posted.book,
    quote,
    brief: await describe(
      picked.ref,
      picked.info,
      sideWord,
      picked.posted.point,
      team.name,
      team.opponent,
      team.home,
      game.commence,
      profile,
    ),
  };
}
