// NFL quarter pace: the worked cases from docs/plans/NFL-QUARTER-PACE-PLAN.md,
// the copy predicates, the ESPN fixture parser, and a board with and without the
// pace hook. No network: the loader is injectable and every read is a fixture.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { selectDecisionModel } from '../decisions/judge.js';
import type { GameBrief, SideBrief } from '../espn/evidence.js';
import {
  collectLinescores,
  easternStamp,
  loadNflPaceTable,
  parseScheduleRows,
  quarterValues,
  readScoreboardGame,
} from '../espn/nfl-quarters.js';
import { resetEvidenceCaches } from '../espn/runtime.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { buildBoard } from '../slate/board/index.js';
import { easternDay, easternRange, oddsStamp } from '../slate/window.js';
import {
  matchupPoints,
  normalCdf,
  PACE_EDGE,
  PACE_Z80,
  type PaceGame,
  type PaceGameRow,
  type PaceMoneylineCall,
  type PaceTable,
  type PaceTotalCall,
  paceMoneylineCall,
  paceTotalCall,
  seasonYearOf,
  shrinkRate,
  slatePaceCost,
  slipPaceCost,
} from '../sports/football/pace.js';
import {
  PACE_TICKET_ASSUMPTION,
  paceMoneylineSentence,
  paceSlipCostSentence,
  paceTicketSentence,
  paceTotalSentence,
} from '../sports/football/pace-copy.js';
import type { BoardSource } from '../sports/types.js';

// ---------- The worked shrinkage cases ----------

// Four history seasons with means 20, 22, 24, 22 and equal games per season,
// built so the pooled within-season variance s2 is exactly 36: each season is
// [m-9, m+3, m+3, m+3], so every season contributes squared deviations of 108
// and s2 = 4 * 108 / (16 - 4) = 36. b2 = 8/3, n0 = 13.5.
const workedHistory = [20, 22, 24, 22].map((m, index) => ({
  season: 2022 + index,
  values: [m - 9, m + 3, m + 3, m + 3],
}));

test('the five worked rows match path, estimate, and confidence', () => {
  const full = shrinkRate(
    workedHistory,
    Array.from({ length: 17 }, () => 22),
  );
  assert.equal(full.path, 'stable');
  assert.ok(Math.abs(full.estimate! - 22) < 1e-9);
  assert.equal(full.confidence, 74);

  const four = shrinkRate(
    workedHistory,
    Array.from({ length: 4 }, () => 22),
  );
  assert.equal(four.path, 'stable');
  assert.ok(Math.abs(four.estimate! - 22) < 1e-9);
  assert.equal(four.confidence, 40);

  const twelve = shrinkRate(
    workedHistory,
    Array.from({ length: 12 }, () => 23),
  );
  assert.equal(twelve.path, 'stable');
  assert.ok(Math.abs(twelve.estimate! - 22.4706) < 0.0001);
  assert.equal(twelve.confidence, 61);

  const fourteen = shrinkRate(
    workedHistory,
    Array.from({ length: 14 }, () => 30),
  );
  assert.equal(fourteen.path, 'shifted');
  // The shifted estimate is the current mean 30, not the shrunk 26.0727.
  assert.ok(Math.abs(fourteen.estimate! - 30) < 1e-9);
  assert.ok(Math.abs((14 / 27.5) * 30 + (13.5 / 27.5) * 22 - 26.0727) < 0.0001);
  assert.ok(Math.abs(fourteen.z!) - 3.5 < 0.01);
  assert.equal(fourteen.confidence, 70);

  const hot = shrinkRate(
    workedHistory,
    Array.from({ length: 4 }, () => 30),
  );
  assert.equal(hot.path, 'unstable');
  // A four-game hot start stays shrunk, at 23.8286, and under the floor.
  assert.ok(Math.abs(hot.estimate! - 23.8286) < 0.0001);
  assert.ok(Math.abs(hot.z!) - 2.34 < 0.01);
  assert.equal(hot.confidence, 3);
  assert.ok(hot.confidence! < 60);
});

test('thin history and an empty season price nothing', () => {
  const thin = shrinkRate(
    workedHistory.slice(0, 3),
    Array.from({ length: 4 }, () => 22),
  );
  assert.equal(thin.path, 'thin-history');
  assert.equal(thin.estimate, null);
  assert.equal(thin.confidence, null);
  const noGames = shrinkRate(workedHistory, []);
  assert.equal(noGames.path, 'no-games');
  assert.ok(Math.abs(noGames.estimate! - 22) < 1e-9);
  assert.equal(noGames.confidence, 0);
});

// ---------- The normal cdf ----------

test('the normal cdf matches the standard table', () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-9);
  assert.ok(Math.abs(normalCdf(1.28155156554) - 0.9) < 1e-6);
  assert.ok(Math.abs(normalCdf(-1.28155156554) - 0.1) < 1e-6);
  assert.ok(Math.abs(normalCdf(1.96) - 0.9750021049) < 1e-6);
  assert.ok(Math.abs(normalCdf(0.5) - 0.6914624647) < 1e-6);
  for (const x of [-3, -0.4, 0.7, 2.2]) {
    assert.ok(Math.abs(normalCdf(x) + normalCdf(-x) - 1) < 1e-9);
  }
});

// ---------- The matchup ----------

test('the matchup uses the square root: 24.2 and 19.8, total 44', () => {
  const even = matchupPoints(22, 1.1, 1.1, 0.9, 0.9, null);
  assert.ok(Math.abs(even.home - 24.2) < 1e-9);
  assert.ok(Math.abs(even.away - 19.8) < 1e-9);
  assert.ok(Math.abs(even.home + even.away - 44) < 1e-9);
  // The product of the indexes would make the home side 22 * 1.21 = 26.62.
  assert.notEqual(Math.round(even.home * 100) / 100, 26.62);
  // A measured home edge of 1.2 moves the split and leaves the total.
  const edged = matchupPoints(22, 1.1, 1.1, 0.9, 0.9, 1.2);
  assert.ok(Math.abs(edged.home - 24.8) < 1e-9);
  assert.ok(Math.abs(edged.away - 19.2) < 1e-9);
  assert.ok(Math.abs(edged.home + edged.away - 44) < 1e-9);
});

// ---------- The season table fixture ----------

const UNIT_KICKOFF = '2026-10-15T23:00:00Z';
const UNIT_SEASON = seasonYearOf(UNIT_KICKOFF)!;
const FIT_SEASONS = [UNIT_SEASON - 4, UNIT_SEASON - 3, UNIT_SEASON - 2];
const HOLDOUT_SEASON = UNIT_SEASON - 1;
const UNIT_KICKOFF_MS = Date.parse(UNIT_KICKOFF);

function splitQuarters(points: number): [number, number, number, number] {
  const quarter = Math.floor(points / 4);
  return [quarter, quarter, quarter, points - 3 * quarter];
}

function row(
  season: number,
  date: number,
  home: string,
  away: string,
  homePoints: number,
  awayPoints: number,
): PaceGameRow {
  return {
    season,
    date,
    home,
    away,
    homePoints,
    awayPoints,
    homeQuarters: splitQuarters(homePoints),
    awayQuarters: splitQuarters(awayPoints),
  };
}

const FILLERS = Array.from({ length: 16 }, (_, index) => `F${String(index + 1).padStart(2, '0')}`);

/** Deterministic table. Fit seasons are all 22-22. The held-out season carries
 *  the total spread the sigma fit measures. The current season has HOM scoring
 *  30 and allowing 14, with AWY mirrored. */
function paceTableFixture(
  currentSeason: number,
  options: { holdoutRounds?: number; dropSeason?: number; dropTeam?: string } = {},
): PaceTable {
  const games: PaceGameRow[] = [];
  const day = (season: number, round: number) => UNIT_KICKOFF_MS - (60 + season * 3 + round) * 86_400_000;
  for (const season of [currentSeason - 4, currentSeason - 3, currentSeason - 2, currentSeason - 1]) {
    if (season === options.dropSeason) continue;
    const isHoldout = season === currentSeason - 1;
    const rounds = isHoldout ? 8 : 4;
    const values: [number, number][] = [
      [20, 22],
      [24, 20],
      [22, 22],
      [18, 26],
      [26, 20],
      [22, 24],
      [21, 22],
      [23, 21],
    ];
    for (let round = 0; round < rounds; round += 1) {
      const [homePoints, awayPoints] = isHoldout ? values[round]! : [22, 22];
      for (let index = 0; index < 8; index += 1) {
        const home = FILLERS[(index + round) % 16]!;
        const away = FILLERS[(index + 8 + round) % 16]!;
        if (options.dropTeam && (home === options.dropTeam || away === options.dropTeam)) continue;
        games.push(row(season, day(season, round), home, away, homePoints, awayPoints));
      }
      // HOM and AWY stay on the record through the held-out season.
      const homHome = round % 2 === 0;
      const [homPoints, awyPoints] = isHoldout ? (homHome ? [21, 23] : [23, 21]) : [22, 22];
      games.push(
        row(season, day(season, round), homHome ? 'HOM' : 'AWY', homHome ? 'AWY' : 'HOM', homPoints, awyPoints),
      );
    }
  }
  // The current season: HOM scores 30 and allows 14, AWY the mirror. The
  // fillers play each other at 22-22 so any two of them price as even.
  for (let round = 0; round < 10; round += 1) {
    const opponent = `F${String(15 + (round % 2)).padStart(2, '0')}`;
    const homHome = round % 2 === 0;
    const awyHome = round % 2 === 1;
    games.push(
      row(
        currentSeason,
        day(currentSeason, round),
        homHome ? 'HOM' : opponent,
        homHome ? opponent : 'HOM',
        homHome ? 30 : 14,
        homHome ? 14 : 30,
      ),
    );
    games.push(
      row(
        currentSeason,
        day(currentSeason, round),
        awyHome ? 'AWY' : opponent,
        awyHome ? opponent : 'AWY',
        awyHome ? 14 : 30,
        awyHome ? 30 : 14,
      ),
    );
    for (let index = 0; index < 7; index += 1) {
      const home = FILLERS[(index + round) % 14]!;
      const away = FILLERS[(index + 7 + round) % 14]!;
      games.push(row(currentSeason, day(currentSeason, round), home, away, 22, 22));
    }
  }
  // A held-out season too short to fit sigma: the pace sentences are omitted.
  // holdoutRounds keeps only the oldest rounds, so the held-out game count
  // drops under the 64-game floor without emptying the shrink history.
  const trimmed =
    options.holdoutRounds == null
      ? games
      : games.filter(
          (game) =>
            game.season !== HOLDOUT_SEASON ||
            game.date < UNIT_KICKOFF_MS - (60 + HOLDOUT_SEASON * 3 + (8 - options.holdoutRounds!)) * 86_400_000,
        );
  return { seasonYear: currentSeason, games: trimmed };
}

function sampleStd(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

/** The held-out residuals recomputed from the fixture rows, independently of pace.ts. */
function expectedSigmas(table: PaceTable): { total: number; margin: number } {
  const holdout = table.games.filter((game) => game.season === HOLDOUT_SEASON && game.date < UNIT_KICKOFF_MS);
  const totals = holdout.map((game) => game.homePoints + game.awayPoints - 44);
  const margins = holdout.map((game) => game.homePoints - game.awayPoints);
  return { total: sampleStd(totals), margin: sampleStd(margins) };
}

test('a priced total carries the band, the no-push conditioning, and the overpriced call', () => {
  const table = paceTableFixture(UNIT_SEASON);
  const over = paceTotalCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 47.5,
    side: 'Over',
    overPrice: -110,
    underPrice: -110,
  });
  assert.ok(over);
  assert.equal(over.thin, null);
  const game = over.game;
  assert.equal(game.worstPath, 'shifted');
  assert.equal(game.confidence, 63);
  assert.ok(Math.abs(game.totalMean! - 44) < 1e-9);
  assert.ok(Math.abs(game.marginMean! - 16) < 1e-9);
  assert.ok(Math.abs(game.homePoints! - 30) < 1e-9);
  assert.ok(Math.abs(game.awayPoints! - 14) < 1e-9);
  // The shifted multiplier inflates both sigmas by 1.25.
  const sigmas = expectedSigmas(table);
  assert.ok(Math.abs(game.sigmaTotal! - sigmas.total * 1.25) < 1e-9);
  assert.ok(Math.abs(game.sigmaMargin! - sigmas.margin * 1.25) < 1e-9);
  assert.equal(game.sigmaScaled, true);
  // The 80% band is the conditional mean plus and minus 1.28155156554 sigma.
  assert.ok(Math.abs(over.band!.low - (44 - PACE_Z80 * game.sigmaTotal!)) < 1e-9);
  assert.ok(Math.abs(over.band!.high - (44 + PACE_Z80 * game.sigmaTotal!)) < 1e-9);
  // 47.5 sits above the band.
  assert.equal(over.bandPosition, 'above');
  // A half-point line prices 47.5, not 48: over wins on 48 or more.
  const expectedOver = 1 - normalCdf((47.5 - 44) / game.sigmaTotal!);
  assert.ok(Math.abs(over.modelProb! - expectedOver) < 1e-9);
  assert.ok(Math.abs(over.fairProb! - 0.5) < 1e-9);
  // The model is at least 0.03 below the no-vig price, so the over is overpriced.
  assert.equal(over.overpriced, true);

  const under = paceTotalCall(table, {
    ...{},
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 47.5,
    side: 'Under',
    overPrice: -110,
    underPrice: -110,
  });
  assert.ok(under);
  assert.equal(under.overpriced, false);
  assert.ok(Math.abs(under.modelProb! - (1 - expectedOver)) < 1e-9);
});

test('an integer line conditions on no push before it prices a side', () => {
  const table = paceTableFixture(UNIT_SEASON);
  const sigma = expectedSigmas(table).total * 1.25;
  // The mean is 44 and the line is 45, so the raw over and under do not sum to
  // one: the push carries the rest, and conditioning renormalizes the sides.
  const over = paceTotalCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 45,
    side: 'Over',
    overPrice: -110,
    underPrice: -110,
  });
  const rawOver = 1 - normalCdf((45.5 - 44) / sigma);
  const rawUnder = normalCdf((44.5 - 44) / sigma);
  assert.ok(rawOver + rawUnder < 1);
  assert.ok(Math.abs(over!.modelProb! - rawOver / (rawOver + rawUnder)) < 1e-9);
  assert.ok(over!.modelProb! < 0.5);
  const under = paceTotalCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 45,
    side: 'Under',
    overPrice: -110,
    underPrice: -110,
  });
  assert.ok(Math.abs(under!.modelProb! - rawUnder / (rawOver + rawUnder)) < 1e-9);
  assert.ok(Math.abs(over!.modelProb! + under!.modelProb! - 1) < 1e-9);
});

test('the moneyline reads the margin model and calls the price', () => {
  const table = paceTableFixture(UNIT_SEASON);
  const home = paceMoneylineCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    side: 'home',
    american: -300,
    otherAmerican: 240,
  });
  assert.ok(home);
  assert.equal(home.thin, null);
  assert.equal(home.verdict, 'worth-a-look');
  assert.ok(home.modelProb! > 0.99);
  assert.ok(Math.abs(home.fairProb! - 0.718267) < 0.0001);
  assert.ok(home.edge! >= 0.03);
  const away = paceMoneylineCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    side: 'away',
    american: -300,
    otherAmerican: 240,
  });
  assert.ok(away);
  assert.equal(away.verdict, 'expensive');
  assert.ok(away.modelProb! < 0.001);
  // Two even fillers price near half, so the posted price reads close.
  const close = paceMoneylineCall(table, {
    homeAbbr: 'F01',
    awayAbbr: 'F02',
    kickoff: UNIT_KICKOFF,
    side: 'home',
    american: -110,
    otherAmerican: -110,
  });
  assert.ok(close);
  assert.ok(Math.abs(close.modelProb! - 0.5) < 0.05);
  assert.ok(Math.abs(close.edge!) < PACE_EDGE);
  assert.equal(close.verdict, 'close');
});

test('thin history, an empty season, and a short holdout omit the price', () => {
  const base = {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 47.5,
    side: 'Over',
    overPrice: -110,
    underPrice: -110,
  } as const;
  // AWY is missing the 2023 season: the price is omitted and the path names it.
  const thinTable = paceTableFixture(UNIT_SEASON, { dropSeason: UNIT_SEASON - 3, dropTeam: 'AWY' });
  const thin = paceTotalCall(thinTable, base);
  assert.ok(thin);
  assert.equal(thin.thin, 'thin-history');
  assert.equal(thin.game.worstPath, 'thin-history');
  // A thin-history side carries no number, and the other teams' percent must
  // not stand in for it: the sentence is only the thin note.
  assert.equal(thin.game.confidence, null);
  assert.equal(paceTotalSentence(thin), 'Too thin to price the total.');
  assert.equal(thin.band, null);
  const thinMoneyline = paceMoneylineCall(thinTable, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    side: 'home',
    american: -300,
    otherAmerican: 240,
  });
  assert.ok(thinMoneyline);
  assert.equal(thinMoneyline.game.confidence, null);
  assert.equal(paceMoneylineSentence(thinMoneyline), 'Too thin to price the moneyline.');

  // No current-season games anywhere: no-games, confidence 0, and the estimate
  // falls back to the pooled history mean, computed here from the fixture rows.
  const empty = paceTableFixture(UNIT_SEASON);
  empty.games = empty.games.filter((game) => game.season !== UNIT_SEASON);
  const noGames = paceTotalCall(empty, base);
  assert.ok(noGames);
  assert.equal(noGames.thin, 'no-games');
  assert.equal(noGames.game.worstPath, 'no-games');
  assert.equal(noGames.game.confidence, 0);
  const historyValues = (abbr: string, key: 'scored' | 'allowed') =>
    empty.games
      .filter((game) => game.season !== UNIT_SEASON && (game.home === abbr || game.away === abbr))
      .map((game) => {
        const own = game.home === abbr;
        if (key === 'scored') return own ? game.homePoints : game.awayPoints;
        return own ? game.awayPoints : game.homePoints;
      });
  const pooled = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(Math.abs(noGames.game.home.scored.estimate! - pooled(historyValues('HOM', 'scored'))) < 1e-9);
  assert.ok(Math.abs(noGames.game.away.scored.estimate! - pooled(historyValues('AWY', 'scored'))) < 1e-9);

  // Fewer than 64 held-out games: no guessed standard deviation.
  const shortTable = paceTableFixture(UNIT_SEASON, { holdoutRounds: 5 });
  const short = paceTotalCall(shortTable, base);
  assert.ok(short);
  assert.equal(short.thin, 'no-holdout');
  assert.equal(short.game.sigmaTotal, null);
  assert.equal(short.band, null);

  // No table at all prices nothing.
  assert.equal(paceTotalCall(null, base), null);
});

test('game state banks the points and splits the projected final points', () => {
  const table = paceTableFixture(UNIT_SEASON);
  const state = { quarter: 3, secondsLeft: 450, homePoints: 24, awayPoints: 20 };
  const call = paceTotalCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 47.5,
    side: 'Over',
    overPrice: -110,
    underPrice: -110,
    state,
    applyState: true,
  });
  assert.ok(call);
  assert.equal(call.stateApplied, true);
  assert.equal(call.stateNote, null);
  // League shares are [10, 10, 10, 14] / 44, so the remaining share is
  // (10/44) * 0.5 + 14/44 = 19/44. Each team's projected points are split by
  // that team's own shrunk shares.
  const homThird = (10 * (7 / 30) + 8 * (10 / 44)) / 18;
  const homFourth = (10 * (9 / 30) + 8 * (14 / 44)) / 18;
  const awyThird = (10 * (3 / 14) + 8 * (10 / 44)) / 18;
  const awyFourth = (10 * (5 / 14) + 8 * (14 / 44)) / 18;
  const remaining = 30 * (homThird * 0.5 + homFourth) + 14 * (awyThird * 0.5 + awyFourth);
  assert.ok(Math.abs(call.totalMean! - (44 + remaining)) < 1e-6);
  assert.ok(Math.abs(call.totalMean! - 63) < 0.001);
  const remainingShare = (10 / 44) * 0.5 + 14 / 44;
  const sigma = expectedSigmas(table).total * 1.25 * Math.sqrt(remainingShare);
  assert.ok(Math.abs(call.sigma! - sigma) < 1e-9);
  assert.ok(Math.abs(call.band!.low - (call.totalMean! - PACE_Z80 * call.sigma!)) < 1e-9);
  // Overtime and a missing clock keep the pregame band and add the note.
  const overtime = paceTotalCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 47.5,
    side: 'Over',
    overPrice: -110,
    underPrice: -110,
    state: { ...state, quarter: 5 },
    applyState: true,
  });
  assert.ok(overtime);
  assert.equal(overtime.stateApplied, false);
  assert.equal(overtime.stateNote, 'Game state was not applied.');
  assert.ok(Math.abs(overtime.totalMean! - 44) < 1e-9);
  const noClock = paceTotalCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 47.5,
    side: 'Over',
    overPrice: -110,
    underPrice: -110,
    state: { ...state, secondsLeft: -1 },
    applyState: true,
  });
  assert.ok(noClock);
  assert.equal(noClock.stateApplied, false);
});

test('a clean quarter break prefers the held-out remaining sigma', () => {
  const table = paceTableFixture(UNIT_SEASON);
  const state = { quarter: 3, secondsLeft: 0, homePoints: 30, awayPoints: 21 };
  const call = paceTotalCall(table, {
    homeAbbr: 'HOM',
    awayAbbr: 'AWY',
    kickoff: UNIT_KICKOFF,
    line: 47.5,
    side: 'Over',
    overPrice: -110,
    underPrice: -110,
    state,
    applyState: true,
  });
  assert.ok(call);
  assert.equal(call.stateApplied, true);
  // The measured residuals: actual fourth-quarter points against the 44 * 14/44
  // the shares would have predicted, times the shifted multiplier.
  const residuals = table.games
    .filter((game) => game.season === HOLDOUT_SEASON && game.date < UNIT_KICKOFF_MS)
    .map((game) => game.homeQuarters[3]! + game.awayQuarters[3]! - 14);
  const measured = sampleStd(residuals) * 1.25;
  assert.ok(Math.abs(call.sigma! - measured) < 1e-9);
  const shareScaled = expectedSigmas(table).total * 1.25 * Math.sqrt(14 / 44);
  assert.notEqual(Math.round(call.sigma! * 1e6), Math.round(shareScaled * 1e6));
  assert.ok(Math.abs(call.totalMean! - 65) < 0.001);
});

// ---------- Copy ----------

function paceGame(confidence: number | null, worstPath: PaceGame['worstPath'], playoff = false): PaceGame {
  const rates = {
    scored: { path: worstPath, estimate: 22, confidence, z: 0 },
    allowed: { path: worstPath, estimate: 22, confidence, z: 0 },
    off: 1,
    def: 1,
    shares: null,
  };
  return {
    seasonYear: 2026,
    playoff,
    mu: 22,
    homeEdge: 0,
    shares: null,
    home: rates,
    away: rates,
    homePoints: 22,
    awayPoints: 22,
    totalMean: 44,
    marginMean: 0,
    sigmaTotal: 1,
    sigmaMargin: 1,
    sigmaScaled: false,
    holdoutGames: 72,
    confidence,
    worstPath,
  };
}

test('the total sentence matches the documented shape', () => {
  const overpriced: PaceTotalCall = {
    kind: 'total',
    game: paceGame(74, 'stable'),
    line: 47.5,
    side: 'Over',
    totalMean: 48,
    sigma: 3.74,
    band: { low: 43.2, high: 52.8 },
    bandPosition: 'inside',
    modelProb: 0.46,
    fairProb: 0.54,
    overpriced: true,
    thin: null,
    stateApplied: false,
    stateNote: null,
    halfPoint: true,
  };
  assert.equal(
    paceTotalSentence(overpriced),
    'Pace 74% stable. 80% band 43.2–52.8. Posted 47.5 is inside. Over is overpriced: model 46%, no-vig price 54%.',
  );
  const thin: PaceTotalCall = {
    ...overpriced,
    game: paceGame(40, 'stable'),
    overpriced: false,
    thin: 'confidence',
  };
  assert.equal(paceTotalSentence(thin), 'Pace 40% stable. Too thin to price the total.');
  const shifted = paceTotalSentence({ ...overpriced, game: paceGame(70, 'shifted') });
  assert.match(shifted, /^Pace 70% shifted\. This season is outside the prior four, so the price uses this season\./);
  const above = paceTotalSentence({ ...overpriced, bandPosition: 'above' });
  assert.match(above, /Posted 47\.5 is above\./);
  const below = paceTotalSentence({ ...overpriced, bandPosition: 'below' });
  assert.match(below, /Posted 47\.5 is below\./);
  const noPrice = paceTotalSentence({ ...overpriced, fairProb: null, overpriced: false });
  assert.equal(noPrice, 'Pace 74% stable. 80% band 43.2–52.8. Posted 47.5 is inside.');
  const playoff = paceTotalSentence({ ...overpriced, game: paceGame(74, 'stable', true) });
  assert.match(playoff, / Regular-season rate on a playoff game\.$/);
  const notApplied = paceTotalSentence({ ...overpriced, stateNote: 'Game state was not applied.' });
  assert.match(notApplied, /Game state was not applied\.$/);
  // No pregame band and no state: the sentence is omitted.
  const noBand = paceTotalSentence({
    ...overpriced,
    band: null,
    bandPosition: null,
    stateNote: 'Game state was not applied.',
  });
  assert.equal(noBand, '');
});

test('the moneyline sentence matches the documented shape', () => {
  const worth: PaceMoneylineCall = {
    kind: 'moneyline',
    game: paceGame(70, 'shifted'),
    modelProb: 0.62,
    fairProb: 0.55,
    edge: 0.07,
    thin: null,
    verdict: 'worth-a-look',
  };
  assert.equal(
    paceMoneylineSentence(worth),
    'Pace 70% shifted. This season is outside the prior four, so the price uses this season. Win model 62% against no-vig 55%. The price is worth a look.',
  );
  const thin: PaceMoneylineCall = {
    ...worth,
    game: paceGame(3, 'unstable'),
    thin: 'confidence',
    verdict: null,
  };
  assert.equal(paceMoneylineSentence(thin), 'Pace 3% unstable. Too thin to price the moneyline.');
  const expensive = paceMoneylineSentence({
    ...worth,
    game: paceGame(74, 'stable'),
    modelProb: 0.4,
    fairProb: 0.55,
    edge: -0.15,
    verdict: 'expensive',
  });
  assert.match(expensive, /The moneyline is expensive\.$/);
  const close = paceMoneylineSentence({
    ...worth,
    game: paceGame(74, 'stable'),
    modelProb: 0.54,
    fairProb: 0.55,
    edge: -0.01,
    verdict: 'close',
  });
  assert.match(close, /The moneyline is close to the pace price\.$/);
});

test('pace never prints the verify words', () => {
  const sentences = [
    paceTotalSentence({
      kind: 'total',
      game: paceGame(74, 'stable'),
      line: 47.5,
      side: 'Over',
      totalMean: 48,
      sigma: 3.74,
      band: { low: 43.2, high: 52.8 },
      bandPosition: 'inside',
      modelProb: 0.46,
      fairProb: 0.54,
      overpriced: true,
      thin: null,
      stateApplied: false,
      stateNote: null,
      halfPoint: true,
    }),
    paceTotalSentence({
      kind: 'total',
      game: paceGame(0, 'no-games'),
      line: 44,
      side: 'Under',
      totalMean: 44,
      sigma: 1,
      band: null,
      bandPosition: null,
      modelProb: null,
      fairProb: null,
      overpriced: false,
      thin: 'no-games',
      stateApplied: false,
      stateNote: null,
      halfPoint: false,
    }),
    paceMoneylineSentence({
      kind: 'moneyline',
      game: paceGame(70, 'shifted'),
      modelProb: 0.62,
      fairProb: 0.55,
      edge: 0.07,
      thin: null,
      verdict: 'worth-a-look',
    }),
    paceTicketSentence('stacks'),
    paceTicketSentence('expensive'),
    paceSlipCostSentence('optimal', 3.1, 3.03),
    paceSlipCostSentence('close', 3.1, 3.03),
    paceSlipCostSentence('singles-better', 3.1, 3.03),
  ];
  for (const sentence of sentences) {
    for (const word of ['Take', 'Ready', 'Lean', 'Pass']) {
      assert.equal(sentence.includes(word), false, `"${sentence}" prints ${word}`);
    }
  }
});

test('the ticket and slip cost sentences match the documented shape', () => {
  assert.equal(
    paceTicketSentence('stacks'),
    'Pace does not see a separate parlay price. Each leg clears the pace edge, and combining them stacks each price.',
  );
  assert.equal(
    paceTicketSentence('expensive'),
    'Pace parlay is not optimal for cost: one leg is expensive, and a parlay multiplies that price.',
  );
  assert.equal(
    paceSlipCostSentence('optimal', 3.1, 3.03),
    'Pace parlay is optimal for cost: posted +210 against a no-vig leg product of +203.',
  );
  assert.equal(
    paceSlipCostSentence('expensive', 3.1, 3.03),
    'Pace parlay is not optimal for cost: one leg is expensive, and a parlay multiplies that price.',
  );
  assert.equal(
    paceSlipCostSentence('singles-better', 3.1, 3.03),
    'Pace parlay is not optimal for cost: the singles product pays more than the posted parlay.',
  );
  assert.equal(paceSlipCostSentence('close', 3.1, 3.03), 'Pace parlay is close on cost.');
});

// ---------- Parlay cost predicates ----------

const costLeg = (edge: number | null, confidence: number | null = 74) => ({ edge, confidence });

test('a slate ticket never reads optimal for cost', () => {
  assert.equal(slatePaceCost([costLeg(0.05), costLeg(0.04)]), 'stacks');
  assert.equal(slatePaceCost([costLeg(0.05), costLeg(-0.05)]), 'expensive');
  assert.equal(slatePaceCost([costLeg(0.05), costLeg(0.0)]), null);
  assert.equal(slatePaceCost([costLeg(0.05, 59)]), null);
  assert.equal(slatePaceCost([costLeg(null)]), null);
  assert.equal(slatePaceCost([]), null);
});

test('a pasted slip with a real parlay price compares the three products', () => {
  const leg = (edge: number | null, fair = 0.5) => ({
    edge,
    confidence: 74,
    american: -110,
    fairWinProb: fair,
  });
  // Two -110 legs: raw product 1.9091 * 1.9091 = 3.6446, no-vig product 4.0.
  const two = [leg(0.05), leg(0.05)];
  // Posted 3.5 is below the raw singles product by more than 0.01.
  assert.equal(slipPaceCost(two, 3.5), 'singles-better');
  // Posted 4.05 clears the no-vig product with edges and confidence.
  assert.equal(slipPaceCost(two, 4.05), 'optimal');
  // Posted 4.0 ties: posted + 0.01 reaches the no-vig product.
  assert.equal(slipPaceCost(two, 4.0), 'optimal');
  // Inside the tie window but short of the no-vig product, with cleared edges.
  assert.equal(slipPaceCost(two, 3.95), 'close');
  // An expensive leg beats everything else.
  assert.equal(slipPaceCost([leg(-0.05), leg(0.05)], 4.05), 'expensive');
  // Missing edges never read optimal.
  assert.equal(slipPaceCost([leg(null), leg(0.05)], 4.05), 'close');
  // A confidence under the floor never reads optimal.
  assert.equal(
    slipPaceCost([{ edge: 0.05, confidence: 40, american: -110, fairWinProb: 0.5 }, leg(0.05)], 4.05),
    'close',
  );
  assert.equal(slipPaceCost([], 3.5), null);
});

// ---------- ESPN fixture parser ----------
