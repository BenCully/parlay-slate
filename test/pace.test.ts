// NFL quarter pace: the worked cases from docs/plans/NFL-QUARTER-PACE-PLAN.md,
// the copy predicates, the ESPN fixture parser, and a board with and without the
// pace hook. No network: the loader is injectable and every read is a fixture.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { selectDecisionModel } from '../decisions/judge.js';
import {
  collectLinescores,
  easternStamp,
  loadNflPaceTable,
  parseScheduleRows,
  quarterValues,
  readScoreboardGame,
} from '../espn/nfl-quarters.js';
import { resetEvidenceCaches } from '../espn/runtime.js';
import type { GameBrief, SideBrief } from '../espn/evidence.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { buildBoard } from '../slate/board.js';
import { easternDay, easternRange, oddsStamp } from '../slate/window.js';
import {
  PACE_EDGE,
  PACE_Z80,
  matchupPoints,
  normalCdf,
  paceMoneylineCall,
  paceTotalCall,
  seasonYearOf,
  shrinkRate,
  slatePaceCost,
  slipPaceCost,
  type PaceGame,
  type PaceGameRow,
  type PaceMoneylineCall,
  type PaceTable,
  type PaceTotalCall,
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

const scheduleBody = {
  events: [
    {
      date: '2025-09-08T23:15:00Z',
      seasonType: { type: 2 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            {
              homeAway: 'home',
              team: { abbreviation: 'kc' },
              score: { value: 27 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 7 }, { value: 6 }],
            },
            {
              homeAway: 'away',
              team: { abbreviation: 'lv' },
              score: { value: 31 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 10 }, { value: 7 }],
            },
          ],
        },
      ],
    },
    {
      // Preseason is dropped.
      date: '2025-08-09T23:15:00Z',
      seasonType: { type: 1 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            {
              homeAway: 'home',
              team: { abbreviation: 'KC' },
              score: { value: 14 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 0 }, { value: 0 }],
            },
            {
              homeAway: 'away',
              team: { abbreviation: 'SEA' },
              score: { value: 21 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 7 }, { value: 0 }],
            },
          ],
        },
      ],
    },
    {
      // The playoffs are not part of the rate.
      date: '2026-01-11T23:15:00Z',
      seasonType: { type: 3 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            {
              homeAway: 'home',
              team: { abbreviation: 'KC' },
              score: { value: 27 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 7 }, { value: 6 }],
            },
            {
              homeAway: 'away',
              team: { abbreviation: 'BUF' },
              score: { value: 24 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 7 }, { value: 3 }],
            },
          ],
        },
      ],
    },
    {
      // Not completed yet.
      date: '2025-09-14T23:15:00Z',
      seasonType: { type: 2 },
      competitions: [
        {
          status: { type: { completed: false } },
          competitors: [
            { homeAway: 'home', team: { abbreviation: 'KC' }, score: { value: 0 }, linescores: [] },
            {
              homeAway: 'away',
              team: { abbreviation: 'DEN' },
              score: { value: 0 },
              linescores: [],
            },
          ],
        },
      ],
    },
    {
      // Overtime: the final carries the extra points, the four quarters do not.
      date: '2025-09-21T23:15:00Z',
      seasonType: { type: 2 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            {
              homeAway: 'home',
              team: { abbreviation: 'DAL' },
              score: { value: 34 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 7 }, { value: 7 }, { value: 6 }],
            },
            {
              homeAway: 'away',
              team: { abbreviation: 'NYG' },
              score: { value: 28 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 7 }, { value: 7 }, { value: 0 }],
            },
          ],
        },
      ],
    },
    {
      // No linescores on the schedule payload: held for the scoreboard fallback.
      date: '2025-09-28T23:15:00Z',
      seasonType: { type: 2 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            { homeAway: 'home', team: { abbreviation: 'GB' }, score: { value: 24 } },
            { homeAway: 'away', team: { abbreviation: 'CHI' }, score: { value: 17 } },
          ],
        },
      ],
    },
    {
      // Only three quarter entries: still pending.
      date: '2025-10-02T23:15:00Z',
      seasonType: { type: 2 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            {
              homeAway: 'home',
              team: { abbreviation: 'SF' },
              score: { value: 24 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 10 }],
            },
            {
              homeAway: 'away',
              team: { abbreviation: 'LAR' },
              score: { value: 21 },
              linescores: [{ value: 7 }, { value: 7 }, { value: 7 }],
            },
          ],
        },
      ],
    },
  ],
};

test('the schedule parser keeps regular-season rows and holds broken ones', () => {
  const parsed = parseScheduleRows(2025, scheduleBody);
  assert.equal(parsed.rows.length, 2);
  const kc = parsed.rows.find((row) => row.home === 'KC');
  assert.ok(kc);
  assert.equal(kc.season, 2025);
  assert.equal(kc.away, 'LV');
  assert.equal(kc.homePoints, 27);
  assert.equal(kc.awayPoints, 31);
  assert.deepEqual(kc.homeQuarters, [7, 7, 7, 6]);
  assert.deepEqual(kc.awayQuarters, [7, 7, 10, 7]);
  const dal = parsed.rows.find((row) => row.home === 'DAL');
  assert.ok(dal);
  // Overtime stays inside the final and out of the four quarters.
  assert.equal(dal.homePoints, 34);
  assert.deepEqual(dal.homeQuarters, [7, 7, 7, 7]);
  assert.equal(
    dal.homeQuarters.reduce((sum, value) => sum + value, 0),
    28,
  );
  // The games without a usable linescore are pending, not guessed.
  assert.equal(parsed.pending.length, 2);
  assert.deepEqual(
    parsed.pending.map((game) => [game.home, game.away, game.homePoints, game.awayPoints]),
    [
      ['GB', 'CHI', 24, 17],
      ['SF', 'LAR', 24, 21],
    ],
  );
  // The abbreviations normalize to upper case so the table matches the marks.
  for (const row of parsed.rows) {
    assert.equal(row.home, row.home.toUpperCase());
    assert.equal(row.away, row.away.toUpperCase());
  }
});

test('the scoreboard fallback reads quarter values and the live state', () => {
  const linescores = new Map();
  collectLinescores(
    {
      events: [
        {
          date: '2025-09-28T23:15:00Z',
          competitions: [
            {
              competitors: [
                {
                  homeAway: 'home',
                  team: { abbreviation: 'GB' },
                  linescores: [{ value: 7 }, { value: 10 }, { value: 7 }, { value: 0 }],
                },
                {
                  homeAway: 'away',
                  team: { abbreviation: 'CHI' },
                  linescores: [{ value: 3 }, { value: 7 }, { value: 7 }, { value: 0 }],
                },
              ],
            },
          ],
        },
      ],
    },
    linescores,
  );
  assert.deepEqual(linescores.get(`${Date.parse('2025-09-28T23:15:00Z')}|GB`), [7, 10, 7, 0]);

  const live = {
    season: { type: 2, year: 2026 },
    events: [
      {
        date: '2026-10-15T23:00:00Z',
        // The public scoreboard carries the phase on status.type.state, with
        // period and the clock beside it.
        status: {
          type: { state: 'in', completed: false, description: 'In progress' },
          period: 3,
          displayClock: '7:32',
        },
        competitions: [
          {
            competitors: [
              { homeAway: 'home', team: { abbreviation: 'HOM' }, score: { value: 24 } },
              { homeAway: 'away', team: { abbreviation: 'AWY' }, score: { value: 21 } },
            ],
          },
        ],
      },
    ],
  };
  const game = readScoreboardGame('HOM', 'AWY', live);
  assert.ok(game);
  assert.equal(game.seasonType, 2);
  assert.equal(game.inProgress, true);
  assert.deepEqual(game.state, { quarter: 3, secondsLeft: 452, homePoints: 24, awayPoints: 21 });
  // Overtime, a pregame game, and a missing clock return no state at all.
  const ot = readScoreboardGame('HOM', 'AWY', {
    ...live,
    events: [{ ...live.events[0]!, status: { type: { state: 'in' }, period: 5, displayClock: '3:00' } }],
  });
  assert.equal(ot?.state, null);
  // Overtime is still in progress: the note is allowed, the state is not.
  assert.equal(ot?.inProgress, true);
  const pre = readScoreboardGame('HOM', 'AWY', {
    ...live,
    events: [{ ...live.events[0]!, status: { type: { state: 'pre' }, period: 0, displayClock: '' } }],
  });
  assert.equal(pre?.state, null);
  assert.equal(pre?.inProgress, false);
  const noClock = readScoreboardGame('HOM', 'AWY', {
    ...live,
    events: [{ ...live.events[0]!, status: { type: { state: 'in' }, period: 2, displayClock: '' } }],
  });
  assert.equal(noClock?.state, null);
  assert.equal(noClock?.inProgress, true);
  // The older shape that puts the phase beside the period still reads.
  const oldShape = readScoreboardGame('HOM', 'AWY', {
    ...live,
    events: [{ ...live.events[0]!, status: { state: 'in', period: 3, displayClock: '7:32' } }],
  });
  assert.deepEqual(oldShape?.state, game?.state);
  assert.equal(readScoreboardGame('XXX', 'AWY', live), null);
  // A playoff game names itself through the season type.
  const playoff = readScoreboardGame('HOM', 'AWY', {
    season: { type: 3 },
    events: [{ ...live.events[0]!, status: { type: { state: 'pre' } } }],
  });
  assert.equal(playoff?.seasonType, 3);
  assert.equal(playoff?.inProgress, false);
});

test('the Eastern scoreboard stamp crosses midnight in the east', () => {
  assert.equal(easternStamp('2025-09-08T23:15:00Z'), '20250908');
  assert.equal(easternStamp('2025-09-08T03:15:00Z'), '20250907');
});

// ---------- The season table loader ----------

const LOADER_TEAMS = {
  sports: [{ leagues: [{ teams: [{ team: { abbreviation: 'KC' } }, { team: { abbreviation: 'LV' } }] }] }],
};

function quarterLines(points: number) {
  const quarter = Math.floor(points / 4);
  return [quarter, quarter, quarter, points - 3 * quarter].map((value) => ({ value }));
}

function loaderSchedule(
  season: number,
  home: string,
  away: string,
  homePoints: number,
  awayPoints: number,
  extra = false,
) {
  const dates = [`${season}-09-08T23:15:00Z`, `${season}-09-15T23:15:00Z`, `${season}-09-22T23:15:00Z`];
  return {
    events: dates.slice(0, extra ? 3 : 2).map((date) => ({
      date,
      seasonType: { type: 2 },
      competitions: [
        {
          status: { type: { completed: true } },
          competitors: [
            {
              homeAway: 'home',
              team: { abbreviation: home },
              score: { value: homePoints },
              linescores: quarterLines(homePoints),
            },
            {
              homeAway: 'away',
              team: { abbreviation: away },
              score: { value: awayPoints },
              linescores: quarterLines(awayPoints),
            },
          ],
        },
      ],
    })),
  };
}

test('a failed team is skipped, a failed table is not memoized, and the memo resets with the evidence caches', async () => {
  const dataDir = await mkdtemp(`${tmpdir()}/parlay-pace-data-`);
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  const previousEspn = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  let espnDir = await mkdtemp(`${tmpdir()}/parlay-pace-espn-`);
  process.env.PARLAY_DATA_ROOT = dataDir;
  process.env.ESPN_CACHE_DIR = espnDir;
  // Every phase answers from the same season year, so one memo key covers all three.
  let kcFails = true;
  let lvFails = true;
  let kcExtraGame = false;
  let lvAnswers = false;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/teams?limit=32')) return Response.json(LOADER_TEAMS);
    const season = Number(/season=(\d+)/.exec(url)?.[1]);
    if (url.includes('/teams/kc/schedule')) {
      if (kcFails) return new Response('unavailable', { status: 500 });
      // KC's games name a third opponent, so LV only appears through LV's own
      // schedule and a skipped LV stays out of the merge.
      return Response.json(loaderSchedule(season, 'KC', 'DEN', 27, 21, kcExtraGame));
    }
    if (url.includes('/teams/lv/schedule')) {
      if (lvFails) return new Response('unavailable', { status: 500 });
      return Response.json(loaderSchedule(season, 'LV', 'KC', 21, 27, lvAnswers && kcExtraGame));
    }
    throw new Error(`unexpected ESPN url ${url}`);
  };
  const freshEspnCache = async () => {
    await rm(espnDir, { recursive: true, force: true });
    espnDir = await mkdtemp(`${tmpdir()}/parlay-pace-espn-`);
    process.env.ESPN_CACHE_DIR = espnDir;
  };
  try {
    // Every team schedule fails: the table is null, and the null is not kept.
    const failed = await loadNflPaceTable(UNIT_SEASON);
    assert.equal(failed, null);

    // One team still failing: the teams that answered merge into the table.
    await freshEspnCache();
    kcFails = false;
    kcExtraGame = true;
    const partial = await loadNflPaceTable(UNIT_SEASON);
    assert.ok(partial);
    assert.ok(partial.games.some((game) => game.home === 'KC' || game.away === 'KC'));
    assert.ok(partial.games.every((game) => game.home !== 'LV' && game.away !== 'LV'));

    // The evidence reset clears the memo, so the reload reads again and picks
    // up the team that answers now.
    await freshEspnCache();
    lvFails = false;
    lvAnswers = true;
    resetEvidenceCaches();
    const complete = await loadNflPaceTable(UNIT_SEASON);
    assert.ok(complete);
    assert.ok(complete.games.some((game) => game.home === 'LV' || game.away === 'LV'));
    assert.ok(complete.games.length > partial.games.length);
  } finally {
    globalThis.fetch = original;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    if (previousEspn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousEspn;
    await rm(espnDir, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('a past season with a missed scoreboard is not frozen and is retried', async () => {
  const dataDir = await mkdtemp(`${tmpdir()}/parlay-pace-hole-`);
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  const previousEspn = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  const espnDir = await mkdtemp(`${tmpdir()}/parlay-pace-hole-espn-`);
  process.env.PARLAY_DATA_ROOT = dataDir;
  process.env.ESPN_CACHE_DIR = espnDir;
  resetEvidenceCaches();
  const pendingDate = `${HOLDOUT_SEASON}-09-08T23:15:00Z`;
  let scoreboardFails = true;
  let scoreboardCalls = 0;
  const oneGame = (season: number, home: string, away: string, bare: boolean) => ({
    events: [
      {
        date: bare ? pendingDate : `${season}-09-15T23:15:00Z`,
        seasonType: { type: 2 },
        competitions: [
          {
            status: { type: { completed: true } },
            competitors: [
              {
                homeAway: 'home',
                team: { abbreviation: home },
                score: { value: 27 },
                ...(bare ? {} : { linescores: quarterLines(27) }),
              },
              {
                homeAway: 'away',
                team: { abbreviation: away },
                score: { value: 21 },
                ...(bare ? {} : { linescores: quarterLines(21) }),
              },
            ],
          },
        ],
      },
    ],
  });
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/teams?limit=32')) return Response.json(LOADER_TEAMS);
    if (url.includes('/scoreboard')) {
      scoreboardCalls += 1;
      if (scoreboardFails) return new Response('unavailable', { status: 500 });
      return Response.json({
        events: [
          {
            date: pendingDate,
            competitions: [
              {
                competitors: [
                  { team: { abbreviation: 'KC' }, linescores: quarterLines(27) },
                  { team: { abbreviation: 'LV' }, linescores: quarterLines(21) },
                ],
              },
            ],
          },
        ],
      });
    }
    const season = Number(/season=(\d+)/.exec(url)?.[1]);
    if (url.includes('/teams/kc/schedule')) {
      return Response.json(oneGame(season, 'KC', 'LV', season === HOLDOUT_SEASON));
    }
    if (url.includes('/teams/lv/schedule')) return Response.json(oneGame(season, 'LV', 'DEN', false));
    throw new Error(`unexpected ESPN url ${url}`);
  };
  try {
    const holed = await loadNflPaceTable(UNIT_SEASON);
    assert.ok(holed);
    assert.equal(
      holed.games.some((game) => game.season === HOLDOUT_SEASON && game.home === 'KC'),
      false,
    );
    const saved = JSON.parse(await readFile(join(dataDir, 'runs', 'nfl-pace-seasons.json'), 'utf8')) as {
      seasons: Record<string, unknown>;
    };
    assert.equal(saved.seasons[String(HOLDOUT_SEASON)], undefined);
    assert.equal(scoreboardCalls, 1);

    // The hole is not memoized, so the next load reads the scoreboard again.
    scoreboardFails = false;
    const filled = await loadNflPaceTable(UNIT_SEASON);
    assert.ok(filled);
    assert.equal(
      filled.games.some((game) => game.season === HOLDOUT_SEASON && game.home === 'KC'),
      true,
    );
    assert.equal(scoreboardCalls, 2);
    const frozen = JSON.parse(await readFile(join(dataDir, 'runs', 'nfl-pace-seasons.json'), 'utf8')) as {
      seasons: Record<string, { home: string }[]>;
    };
    assert.equal(
      frozen.seasons[String(HOLDOUT_SEASON)]?.some((game) => game.home === 'KC'),
      true,
    );
  } finally {
    resetEvidenceCaches();
    globalThis.fetch = original;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    if (previousEspn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousEspn;
    await rm(espnDir, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

// ---------- The board ----------

function side(name: string, abbr: string): SideBrief {
  return {
    name,
    short: name,
    record: '3-1',
    rest: '7 days rest',
    injury: 'no significant injuries listed',
    margin: null,
    scored: null,
    allowed: null,
    mark: { espnId: '1', abbr, logo: null },
  };
}

test('an NFL board carries the pace sentence, and a board without the hook stays silent', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-pace-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  const url =
    'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american' +
    `&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const game = (id: string, home: string, away: string, withTotal: boolean) => ({
    id,
    commence_time: commence,
    home_team: home,
    away_team: away,
    bookmakers: [
      {
        key: 'fanduel',
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: home, price: -300 },
              { name: away, price: 240 },
            ],
          },
          ...(withTotal
            ? [
                {
                  key: 'totals',
                  outcomes: [
                    { name: 'Over', price: -110, point: 47.5 },
                    { name: 'Under', price: -110, point: 47.5 },
                  ],
                },
              ]
            : []),
        ],
      },
    ],
  });
  const key = oddsRequestKey(url);
  await writeFile(
    `${dir}/${key.hash}.json`,
    `${JSON.stringify({
      savedAt: new Date().toISOString(),
      remaining: null,
      request: key.request,
      body: [game('g1', 'HOM', 'AWY', true), game('g2', 'F01', 'F03', false)],
    })}\n`,
  );
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      const yes = Number(/rel=([0-9.]+)/.exec(body.state?.item ?? '')?.[1] ?? '0');
      return Response.json({ answers: { answer: { noul: yes } } });
    }
    return Response.json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.85, contradicted: 0.05, unsupported: 0.1 },
        },
      },
    });
  };
  const seasonYear = seasonYearOf(kickoff.toISOString())!;
  const table = paceTableFixture(seasonYear);
  const brief = (abbr: string) => async (leg: { team: string; opponent: string }) =>
    ({
      text: 'rel=0.99',
      pick: side(leg.team, abbrOf(leg.team, leg)),
      opponent: side(leg.opponent, abbrOf(leg.opponent, leg)),
    }) satisfies GameBrief;
  const abbrOf = (name: string, _leg: unknown) => name;
  const source: BoardSource = {
    oddsKey: 'americanfootball_nfl',
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NFL pace test' }),
    getBrief: brief(''),
    pace: async () => table,
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const board = await buildBoard(source, undefined);
    const text = board.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    // The HOM moneyline: shifted season, worth a look, the verify slip word unchanged.
    assert.match(text, /Pace 63% shifted\. This season is outside the prior four, so the price uses this season\./);
    assert.match(text, /Win model 100% against no-vig 72%\. The price is worth a look\./);
    // The verify words stay on the verify verdict: Take comes from the stubbed
    // engine, and pace only adds its sentence after them.
    assert.match(text, /HOM \|[^|]*\| -300 \| 75\.0% \| Take 0\.85 \| Take HOM -300 \|[\s\S]*Pace 63% shifted/);
    // The F01 moneyline: even fillers model at half, so -300 reads expensive.
    assert.match(text, /Win model 49% against no-vig 72%\. The moneyline is expensive\./);
    // The total: 80% band, above, and overpriced.
    assert.match(
      text,
      /80% band 42\.1–45\.9\. Posted 47\.5 is above\. Over is overpriced: model 1%, no-vig price 50%\./,
    );
    // Pace rides the saved decision comments. The claim and the evidence text
    // never reach the save (only a hash does), so there is nothing else to leak.
    const decisions = board.decisions ?? [];
    assert.ok(decisions.some((decision) => decision.comment.includes('Pace 63% shifted')));
    assert.ok(decisions.some((decision) => decision.comment.includes('80% band 42.1–45.9')));
    for (const decision of decisions) {
      assert.equal(decision.slip.includes('Pace'), false);
    }
    // The ticket: one expensive leg, and the independence assumption.
    const ticket = board.tickets?.[0];
    assert.ok(ticket);
    assert.ok(ticket.assumptions.includes(PACE_TICKET_ASSUMPTION));
    assert.match(ticket.comment, /one leg is expensive, and a parlay multiplies that price/);

    // The same board without the hook keeps today's comment and no assumption.
    const quiet = await buildBoard({ ...source, pace: undefined }, undefined);
    const quietText = quiet.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.equal(quietText.includes('Pace '), false);
    assert.equal(
      (quiet.tickets ?? []).some((entry) => entry.assumptions.includes(PACE_TICKET_ASSUMPTION)),
      false,
    );

    // A table that cannot price anything leaves the board alone.
    const failed = await buildBoard({ ...source, pace: async () => null }, undefined);
    const failedText = failed.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    assert.equal(failedText.includes('Pace '), false);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});
