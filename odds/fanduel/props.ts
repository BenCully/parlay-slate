// FanDuel's internal sportsbook API, normalized into the shape the boards read from The Odds API.
// Turn it on with ODDS_SOURCE=fanduel. It needs no Odds API key and spends no credits.
// Games come from the content-managed page. Player props come from the facet search for that event.
// Team names resolve to ESPN display names with no prompt. A miss keeps the FanDuel name.
import { linkedTimeout, rethrowIfStopped } from '../../core/progress.js';
import { readEspnCache, writeEspnCache } from '../../espn/cache.js';
import { aliasTarget, clubKey, matchKey, nameKey } from '../../espn/evidence.js';
import { implied } from '../../shared/parlay-math.js';
import { LEGACY_POLICY } from '../../shared/risk.js';
import { oddsStamp } from '../../slate/window.js';
import type { OddsOutcome } from '../cache.js';
import { bookEventId, placeholderEvent } from '../direct.js';
import { americanPrice, fetchJson } from '../http.js';

import {
  attachmentsOf,
  emptyEvent,
  eventShell,
  type FdDetail,
  type FdEvent,
  type FdMarket,
  type FdPrice,
  type FdPropsMarket,
  facetSearch,
  fetchPrices,
  sidesFromName,
} from './parse.js';

export type PropClass =
  { key: string; kind: 'yes' } | { key: string; kind: 'ou' } | { key: string; kind: 'milestone'; point: number };

const YES_PROPS: Record<string, string> = {
  ANY_TIME_TOUCHDOWN_SCORER: 'player_anytime_td',
  ANY_TIME_TOUCHDOWN_SCORER_CFB: 'player_anytime_td',
  ANY_TIME_GOAL_SCORER: 'player_goal_scorer_anytime',
  TO_SCORE: 'player_goal_scorer_anytime',
};

const OU_PROPS: Record<string, string> = {
  PLAYER_TOTAL_SHOTS: 'player_shots_on_goal',
  PLAYER_TOTAL_SAVES: 'player_total_saves',
  PLAYER_TOTAL_POINTS: 'player_points',
  PLAYER_TOTAL_REBOUNDS: 'player_rebounds',
  PLAYER_TOTAL_ASSISTS: 'player_assists',
};

const STAT_KEYS: Record<string, string> = {
  PASSING_YARDS: 'player_pass_yds',
  RECEIVING_YARDS: 'player_reception_yds',
  RUSHING_YARDS: 'player_rush_yds',
  RECEPTIONS: 'player_receptions',
  PASSING_TOUCHDOWNS: 'player_pass_tds',
  PASS_COMPLETIONS: 'player_pass_completions',
  RUSH_ATTEMPTS: 'player_rush_attempts',
  POINTS: 'player_points',
  REBOUNDS: 'player_rebounds',
  ASSISTS: 'player_assists',
  MADE_3_POINT_FIELD_GOALS: 'player_threes',
  BLOCKS: 'player_blocks',
  STEALS: 'player_steals',
};

/** Map a full-game FanDuel market type onto an Odds API prop key. Alternates and period markets are skipped. */
export function classifyProp(marketType: string): PropClass | null {
  if (/ALT|QUARTER|HALF|PERIOD|INNING|DRIVE|LONGEST|\+/.test(marketType)) return null;
  const yes = YES_PROPS[marketType];
  if (yes) return { key: yes, kind: 'yes' };
  const ou = OU_PROPS[marketType];
  if (ou) return { key: ou, kind: 'ou' };
  if (marketType === 'ANYTIME_ASSIST') return { key: 'player_assists', kind: 'milestone', point: 0.5 };
  const onTarget = /^PLAYER_TO_HAVE_(\d+)_OR_MORE_SHOTS_ON_TARGET$/.exec(marketType);
  if (onTarget?.[1]) return { key: 'player_shots_on_target', kind: 'milestone', point: Number(onTarget[1]) - 0.5 };
  const shots = /^PLAYER_TO_HAVE_(\d+)_OR_MORE_SHOTS$/.exec(marketType);
  if (shots?.[1]) return { key: 'player_shots', kind: 'milestone', point: Number(shots[1]) - 0.5 };
  const nba = /^PLAYER_[A-Z]_TOTAL_(POINTS|REBOUNDS|ASSISTS|MADE_3_POINT_FIELD_GOALS|BLOCKS|STEALS)$/.exec(marketType);
  const nbaStat = nba?.[1] ? STAT_KEYS[nba[1]] : undefined;
  if (nbaStat) return { key: nbaStat, kind: 'ou' };
  const nfl =
    /^PLAYER_X_(PASSING_YARDS|RECEIVING_YARDS|RUSHING_YARDS|RECEPTIONS|PASSING_TOUCHDOWNS|PASS_COMPLETIONS|RUSH_ATTEMPTS)_(LOW|MEDIUM|HIGH)$/.exec(
      marketType,
    );
  const nflStat = nfl?.[1] ? STAT_KEYS[nfl[1]] : undefined;
  if (nflStat) return { key: nflStat, kind: 'ou' };
  const college =
    /^PLAYER_(LOW|MEDIUM|HIGH)_(PASSING_YARDS|RUSHING_YARDS|RECEIVING_YARDS|RECEPTIONS|PASSING_TOUCHDOWNS|PASS_COMPLETIONS|RUSH_ATTEMPTS)_CFB$/.exec(
      marketType,
    );
  const collegeStat = college?.[2] ? STAT_KEYS[college[2]] : undefined;
  if (collegeStat) return { key: collegeStat, kind: 'ou' };
  return null;
}

export type PropRunner = {
  runnerName: string;
  handicap?: number | null;
  resultType?: string | null;
  odds?: unknown;
  runnerStatus?: string | null;
};

export type PropOutcome = {
  name: string;
  description: string;
  price: number;
  point: number | null;
};

function ouSide(runner: PropRunner): 'Over' | 'Under' | null {
  const type = runner.resultType?.toUpperCase();
  if (type === 'OVER' || type === 'UNDER') return type === 'OVER' ? 'Over' : 'Under';
  const match = /(?:\s+-\s+|\s+)(Over|Under)$/i.exec(runner.runnerName.trim());
  if (!match) return null;
  return match[1]!.toLowerCase() === 'over' ? 'Over' : 'Under';
}

function playerFromOu(name: string) {
  return name
    .trim()
    .replace(/(?:\s+-\s+|\s+)(Over|Under)$/i, '')
    .trim();
}

function linePoint(handicap: number | null | undefined) {
  const point = Number(handicap);
  if (!Number.isFinite(point) || point === 0) return null;
  return point;
}

/** One FanDuel market as Odds API outcomes. The props board picks the line from these. */
export function propOutcomes(classified: PropClass, runners: PropRunner[]): PropOutcome[] {
  const rows: PropOutcome[] = [];
  for (const runner of runners) {
    if (runner.runnerStatus && runner.runnerStatus !== 'ACTIVE') continue;
    const price = americanPrice(runner.odds);
    if (price == null) continue;
    const name = runner.runnerName.trim();
    if (!name || name.toLowerCase() === 'no') continue;
    if (classified.kind === 'yes') {
      rows.push({ name: 'Yes', description: name, price, point: null });
      continue;
    }
    if (classified.kind === 'milestone') {
      rows.push({ name: 'Over', description: name, price, point: classified.point });
      continue;
    }
    const side = ouSide(runner);
    const point = linePoint(runner.handicap);
    const player = playerFromOu(name);
    if (!side || point == null || !player) continue;
    rows.push({ name: side, description: player, price, point });
  }
  return rows;
}

async function loadEvent(eventId: string): Promise<FdEvent | null> {
  const found = await facetSearch({ eventIds: [Number(eventId)], maxResults: 0, attachments: ['EVENT'] }, [
    { type: 'EVENT' },
  ]);
  const { events } = attachmentsOf(found);
  return events[eventId] ?? events[Number(eventId)] ?? Object.values(events)[0] ?? null;
}

/** One event's player props, in the shape `/events/{id}/odds` returns. */
export async function fanduelProps(eventId: string, wanted: Set<string>) {
  const event = await loadEvent(eventId);
  if (!wanted.size) return emptyEvent(eventId, event);
  const listed = await facetSearch({ eventIds: [Number(eventId)], maxResults: 0 }, [{ type: 'MARKET_TYPE' }]);
  const types: string[] = [];
  const facets = (listed as { facets?: unknown }).facets;
  if (Array.isArray(facets)) {
    for (const facet of facets) {
      const row = facet as { type?: unknown; values?: unknown };
      if (row.type !== 'MARKET_TYPE' || !Array.isArray(row.values)) continue;
      for (const value of row.values) {
        const item = value as { value?: unknown } | null;
        if (item?.value) types.push(String(item.value));
      }
    }
  }
  const selected = types.filter((type) => {
    const classified = classifyProp(type);
    return classified != null && wanted.has(classified.key);
  });
  if (!selected.length) return emptyEvent(eventId, event);

  const found = await facetSearch({ eventIds: [Number(eventId)], marketTypeCodes: selected, attachments: ['MARKET'] }, [
    { type: 'MARKET' },
  ]);
  const { markets } = attachmentsOf(found);
  const eventMarkets = Object.values(markets).filter((market) => String(market.eventId) === String(eventId));
  const open = eventMarkets.filter((market) => market.marketStatus == null || market.marketStatus === 'OPEN');
  const prices = await fetchPrices(open.map((market) => String(market.marketId)));
  const grouped = new Map<string, PropOutcome[]>();
  for (const market of open) {
    const classified = classifyProp(String(market.marketType ?? ''));
    if (!classified || !wanted.has(classified.key)) continue;
    const price = prices.get(String(market.marketId));
    const bySelection = new Map<string, FdDetail>();
    for (const detail of price?.runnerDetails ?? []) bySelection.set(String(detail.selectionId), detail);
    const runners: PropRunner[] = (market.runners ?? []).map((runner) => {
      const detail = bySelection.get(String(runner.selectionId));
      return {
        runnerName: String(runner.runnerName ?? ''),
        handicap: linePoint(detail?.handicap) ?? linePoint(runner.handicap),
        resultType: runner.result?.type ?? null,
        odds: detail?.winRunnerOdds?.americanDisplayOdds?.americanOdds ?? null,
        runnerStatus: detail?.runnerStatus ?? runner.runnerStatus ?? null,
      };
    });
    const rows = propOutcomes(classified, runners);
    if (!rows.length) continue;
    const list = grouped.get(classified.key) ?? [];
    list.push(...rows);
    grouped.set(classified.key, list);
  }
  const now = new Date().toISOString();
  return eventShell(
    eventId,
    event,
    [...grouped.entries()].map(([key, outcomes]) => ({ key, last_update: now, outcomes })),
  );
}
