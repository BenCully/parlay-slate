// Pure NFL quarter-pace math. No I/O, no network, no book calls.
// The spec is `docs/plans/NFL-QUARTER-PACE-PLAN.md`. One definition of
// confidence, edge, and overpriced lives there; this file implements it and
// nothing else may restate it. Pace never writes Take, Ready, Lean, or Pass:
// those words stay on the verify verdict, and this module never produces one.
import { fairFromSides, toDecimal } from '../../shared/parlay-math.js';

export const PACE_EDGE = 0.03;
const CONFIDENCE_FLOOR = 60;
/** z for a two-sided 80% band. */
export const PACE_Z80 = 1.28155156554;
/** Games a season needs before it is trusted at all. */
const SAMPLE_GAMES = 6;
/** |z| where a season stops sitting on the prior record. */
const Z_SHIFT = 2;
/** A hot streak under this many games is unstable, not shifted. */
const UNSTABLE_MAX_GAMES = 10;
const SHRINK_SEASONS = 4;
const SHRINK_GAMES = 8;
/** b2 floors at s2 / 17 so a team that never moved keeps a finite prior. */
const B2_FLOOR_DIVISOR = 17;
const INDEX_MIN = 0.5;
const INDEX_MAX = 1.8;
const SHIFTED_SIGMA_MULTIPLE = 1.25;
/** Held-out games the sigma fit needs, or the pace sentences are omitted. */
const HOLDOUT_MIN_GAMES = 64;
/** A quarter is 900 seconds of clock. */
const QUARTER_SECONDS = 900;

type PacePath = 'stable' | 'unstable' | 'shifted' | 'no-games' | 'thin-history';
type PaceThin = 'confidence' | 'no-games' | 'thin-history' | 'no-holdout';

/** Worst first. thin-history prices nothing at all; no-games has no season yet. */
const PATH_ORDER: PacePath[] = ['thin-history', 'no-games', 'unstable', 'shifted', 'stable'];

export type PaceGameRow = {
  season: number;
  /** Epoch ms of kickoff. */
  date: number;
  home: string;
  away: string;
  /** Final points, overtime included. */
  homePoints: number;
  awayPoints: number;
  /** Regulation quarter points, in order. Overtime stays out. */
  homeQuarters: [number, number, number, number];
  awayQuarters: [number, number, number, number];
};

/** One season table for the whole board. The NFL hook builds it once. */
export type PaceTable = {
  seasonYear: number;
  games: PaceGameRow[];
};

/** Game state from a live scoreboard. Intelligence slips only; the slate never takes this branch. */
export type PaceGameState = {
  quarter: number;
  secondsLeft: number;
  homePoints: number;
  awayPoints: number;
};

export type PaceRate = {
  path: PacePath;
  /** The estimate used for the index: shrunk, the current mean, or the history mean. */
  estimate: number | null;
  /** Integer 0-100. Null only when the history is thin. */
  confidence: number | null;
  z: number | null;
};

type PaceTeamRates = {
  scored: PaceRate;
  allowed: PaceRate;
  /** Clamped indexes, null when that rate is thin-history. */
  off: number | null;
  def: number | null;
  /** This team's quarter shares, shrunk toward the league, scaled to sum to 1. */
  shares: [number, number, number, number] | null;
};

export type PaceGame = {
  seasonYear: number;
  playoff: boolean;
  mu: number;
  /** Mean home final minus away final on the fit set. Null when the fit set is empty. */
  homeEdge: number | null;
  /** League combined-points share of each regulation quarter. */
  shares: [number, number, number, number] | null;
  home: PaceTeamRates;
  away: PaceTeamRates;
  /** Projected final points for each side, home edge inside. */
  homePoints: number | null;
  awayPoints: number | null;
  totalMean: number | null;
  marginMean: number | null;
  sigmaTotal: number | null;
  sigmaMargin: number | null;
  /** True when the shifted multiplier was applied to both sigmas. */
  sigmaScaled: boolean;
  holdoutGames: number;
  confidence: number | null;
  worstPath: PacePath;
};

export type PaceTotalCall = {
  kind: 'total';
  game: PaceGame;
  line: number;
  side: 'Over' | 'Under';
  /** Conditional mean of the final total, game state applied when it could be. */
  totalMean: number | null;
  sigma: number | null;
  band: { low: number; high: number } | null;
  bandPosition: 'above' | 'inside' | 'below' | null;
  /** The side's model probability, conditional on no push for an integer line. */
  modelProb: number | null;
  /** No-vig probability of the posted side. Null on a one-sided market. */
  fairProb: number | null;
  overpriced: boolean;
  thin: PaceThin | null;
  /** True when a pasted slip's game state actually moved the mean and sigma. */
  stateApplied: boolean;
  stateNote: string | null;
  halfPoint: boolean;
};

export type PaceMoneylineCall = {
  kind: 'moneyline';
  game: PaceGame;
  modelProb: number | null;
  fairProb: number | null;
  edge: number | null;
  thin: PaceThin | null;
  verdict: 'worth-a-look' | 'expensive' | 'close' | null;
};

// ---------- Normal distribution ----------

/** Φ(x), the standard normal cdf. Abramowitz & Stegun 26.2.17, |error| < 7.5e-8. */
export function normalCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : x < 0 ? 0 : 0.5;
  const negative = x < 0;
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly =
    0.31938153 * t - 0.356563782 * t ** 2 + 1.781477937 * t ** 3 - 1.821255978 * t ** 4 + 1.330274429 * t ** 5;
  const density = Math.exp(-(Math.abs(x) ** 2) / 2) / Math.sqrt(2 * Math.PI);
  const upper = 1 - density * poly;
  return negative ? 1 - upper : upper;
}

// ---------- Small helpers ----------

function mean(values: number[]) {
  if (!values.length) return NaN;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sampleStd(values: number[]) {
  if (values.length < 2) return null;
  const m = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - m) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function clampIndex(value: number) {
  return Math.min(INDEX_MAX, Math.max(INDEX_MIN, value));
}

function finite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** The NFL season label of a kickoff: July through December own the year, and
 *  January through June belong to the season that began the year before. */
export function seasonYearOf(kickoff: string | number | Date): number | null {
  const date = kickoff instanceof Date ? kickoff : new Date(kickoff);
  const time = date.getTime();
  if (!Number.isFinite(time)) return null;
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 6 ? year : year - 1;
}

function worstPathOf(paths: PacePath[]): PacePath {
  return PATH_ORDER.find((path) => paths.includes(path)) ?? 'stable';
}

// ---------- Shrinkage: does this season agree with the last four? ----------

export type PaceSeasonValues = { season: number; values: number[] };

/**
 * One rate for one team: four history season means, and the current season's
 * games. The path, the estimate used for the index, and the integer confidence
 * follow the spec table exactly.
 */
export function shrinkRate(history: PaceSeasonValues[], current: number[] | null): PaceRate {
  const means = history.map((season) => mean(season.values));
  if (history.length !== SHRINK_SEASONS || means.some((m) => !Number.isFinite(m))) {
    return { path: 'thin-history', estimate: null, confidence: null, z: null };
  }
  const games = history.map((season) => season.values.length);
  const n_hist = games.reduce((sum, count) => sum + count, 0);
  if (n_hist <= SHRINK_SEASONS) return { path: 'thin-history', estimate: null, confidence: null, z: null };
  // Pooled within-season variance: each game against its own season mean, over N - k.
  const s2 =
    history.reduce((sum, season) => {
      const m = mean(season.values);
      return sum + season.values.reduce((acc, value) => acc + (value - m) ** 2, 0);
    }, 0) /
    (n_hist - SHRINK_SEASONS);
  // Sample variance of the k season means over k - 1, floored at s2 / 17.
  const b2 = Math.max(
    means.reduce((sum, m) => sum + (m - mean(means)) ** 2, 0) / (SHRINK_SEASONS - 1),
    s2 / B2_FLOOR_DIVISOR,
  );
  // Game-weighted mean of the season means.
  const m_hist = history.reduce((sum, season, index) => sum + (means[index] ?? 0) * season.values.length, 0) / n_hist;

  const n = current ? current.length : 0;
  if (n === 0 || !current) {
    return { path: 'no-games', estimate: m_hist, confidence: 0, z: null };
  }
  const m = mean(current);
  // A never-moved record keeps a finite prior: an infinite n0 sends all weight to the history mean.
  const n0 = b2 > 0 ? s2 / b2 : Infinity;
  const w = Number.isFinite(n0) ? n / (n + n0) : 0;
  const shrunk = w * m + (1 - w) * m_hist;
  const denom = Math.sqrt(s2 / n + b2);
  const z = denom > 0 ? (m - m_hist) / denom : m === m_hist ? 0 : Infinity;
  const sample = n / (n + SAMPLE_GAMES);
  const agreement = Math.exp(-0.5 * z * z);
  if (Math.abs(z) < Z_SHIFT) {
    return {
      path: 'stable',
      estimate: shrunk,
      confidence: Math.round(100 * sample * agreement),
      z,
    };
  }
  if (n < UNSTABLE_MAX_GAMES) {
    // Do not chase a short hot streak: the estimate stays shrunk.
    return {
      path: 'unstable',
      estimate: shrunk,
      confidence: Math.round(100 * sample * agreement),
      z,
    };
  }
  return { path: 'shifted', estimate: m, confidence: Math.round(100 * sample), z };
}

// ---------- Table reads ----------

function gamesOf(table: PaceTable, abbr: string | null, seasons: number[], before: number) {
  if (abbr == null) return [];
  const key = abbr.toUpperCase();
  return table.games.filter(
    (game) => (game.home === key || game.away === key) && seasons.includes(game.season) && game.date < before,
  );
}

function rateValues(games: PaceGameRow[], abbr: string, mode: 'scored' | 'allowed') {
  const key = abbr.toUpperCase();
  return games.map((game) => {
    const forUs = game.home === key;
    if (mode === 'scored') return forUs ? game.homePoints : game.awayPoints;
    return forUs ? game.awayPoints : game.homePoints;
  });
}

function seasonValues(games: PaceGameRow[], abbr: string, mode: 'scored' | 'allowed') {
  const bySeason = new Map<number, number[]>();
  for (const game of games) {
    const list = bySeason.get(game.season) ?? [];
    list.push(...rateValues([game], abbr, mode));
    bySeason.set(game.season, list);
  }
  return [...bySeason.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([season, values]) => ({ season, values }) satisfies PaceSeasonValues);
}

function leagueSharesOf(games: PaceGameRow[]): [number, number, number, number] | null {
  const sums = [0, 0, 0, 0];
  let counted = 0;
  for (const game of games) {
    if (!game.homeQuarters || !game.awayQuarters) continue;
    for (let quarter = 0; quarter < 4; quarter += 1) {
      sums[quarter] = (sums[quarter] ?? 0) + (game.homeQuarters[quarter] ?? 0) + (game.awayQuarters[quarter] ?? 0);
    }
    counted += 1;
  }
  const total = sums.reduce((sum, value) => sum + value, 0);
  if (counted === 0 || total <= 0) return null;
  const [sum0 = 0, sum1 = 0, sum2 = 0, sum3 = 0] = sums;
  return [sum0 / total, sum1 / total, sum2 / total, sum3 / total];
}

/** A team's regulation share of each quarter, shrunk toward the league. Current
 *  season when it has 4 games, otherwise current plus history. */
function teamSharesOf(
  games: PaceGameRow[],
  abbr: string,
  league: [number, number, number, number] | null,
): [number, number, number, number] | null {
  if (!league) return null;
  const key = abbr.toUpperCase();
  let counts = [0, 0, 0, 0];
  let n = 0;
  for (const game of games) {
    if (game.home !== key && game.away !== key) continue;
    const ours = game.home === key ? game.homeQuarters : game.awayQuarters;
    if (!ours) continue;
    counts = counts.map((sum, index) => sum + (ours[index] ?? 0));
    n += 1;
  }
  const regulation = counts.reduce((sum, value) => sum + value, 0);
  if (n === 0 || regulation <= 0) return null;
  const shrunk = counts.map(
    (count, index) => (n * (count / regulation) + SHRINK_GAMES * (league[index] ?? 0)) / (n + SHRINK_GAMES),
  );
  const total = shrunk.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return null;
  return shrunk.map((value) => value / total) as [number, number, number, number];
}

// ---------- The game ----------

/** The matchup, before the home edge. The square root is required: multiplying
 *  the two indexes treats a 20% offense and a 20% defense as a 44% game. */
export function matchupPoints(
  mu: number,
  offHome: number,
  defAway: number,
  offAway: number,
  defHome: number,
  homeEdge: number | null,
): { home: number; away: number } {
  const edge = homeEdge ?? 0;
  return {
    home: mu * Math.sqrt(offHome * defAway) + edge / 2,
    away: mu * Math.sqrt(offAway * defHome) - edge / 2,
  };
}

type PaceGameInput = {
  homeAbbr: string;
  awayAbbr: string;
  kickoff: string;
  playoff?: boolean;
};

/** Build the whole pace picture for one game from one season table. Null when
 *  the table cannot price the game at all. A missing history, a failed read,
 *  or a non-NFL leg leaves the caller with null: pace is an annotation. */
function buildPaceGame(table: PaceTable | null, input: PaceGameInput): PaceGame | null {
  if (!table?.games.length) return null;
  const seasonYear = seasonYearOf(input.kickoff);
  const kickoff = Date.parse(input.kickoff);
  if (seasonYear == null || !Number.isFinite(kickoff)) return null;
  const fitSeasons = [seasonYear - SHRINK_SEASONS, seasonYear - 3, seasonYear - 2];
  const historySeasons = [...fitSeasons, seasonYear - 1];
  const fitGames = table.games.filter((game) => fitSeasons.includes(game.season) && game.date < kickoff);
  if (!fitGames.length) return null;

  const mu = mean(fitGames.map((game) => (game.homePoints + game.awayPoints) / 2));
  const homeEdge = fitGames.length ? mean(fitGames.map((game) => game.homePoints - game.awayPoints)) : null;
  const shares = leagueSharesOf(fitGames);

  const buildSide = (abbr: string): PaceTeamRates => {
    const history = gamesOf(table, abbr, historySeasons, kickoff);
    const current = gamesOf(table, abbr, [seasonYear], kickoff);
    const scored = shrinkRate(seasonValues(history, abbr, 'scored'), rateValues(current, abbr, 'scored'));
    const allowed = shrinkRate(seasonValues(history, abbr, 'allowed'), rateValues(current, abbr, 'allowed'));
    const off = scored.estimate != null && finite(scored.estimate) ? clampIndex(scored.estimate / mu) : null;
    const def = allowed.estimate != null && finite(allowed.estimate) ? clampIndex(allowed.estimate / mu) : null;
    const pool = current.length >= 4 ? current : [...current, ...history];
    return { scored, allowed, off, def, shares: teamSharesOf(pool, abbr, shares) };
  };
  const home = buildSide(input.homeAbbr);
  const away = buildSide(input.awayAbbr);

  const rates = [home.scored, home.allowed, away.scored, away.allowed];
  const worstPath = worstPathOf(rates.map((rate) => rate.path));
  // Game confidence is the minimum of the four rates only when every rate has
  // one: a thin-history side carries no number, and another team's percent
  // must not stand in for it.
  const confidences = rates.map((rate) => rate.confidence);
  const confidence = confidences.every((value) => value != null) ? Math.min(...(confidences as number[])) : null;

  const holdout = fitSigmas(table, seasonYear, fitSeasons, kickoff);
  const sigmaTotal = holdout?.sigmaTotal ?? null;
  const sigmaMargin = holdout?.sigmaMargin ?? null;
  const shifted = rates.some((rate) => rate.path === 'shifted');
  const sigmaScaled = shifted && sigmaTotal != null;

  // No invented indexes: a team without history does not price that side.
  const { off: homeOff, def: homeDef } = home;
  const { off: awayOff, def: awayDef } = away;
  const points =
    homeOff != null && homeDef != null && awayOff != null && awayDef != null
      ? matchupPoints(mu, homeOff, awayDef, awayOff, homeDef, homeEdge)
      : { home: null, away: null };
  const ph = points.home;
  const pa = points.away;

  return {
    seasonYear,
    playoff: input.playoff === true,
    mu,
    homeEdge,
    shares,
    home,
    away,
    homePoints: ph,
    awayPoints: pa,
    totalMean: ph != null && pa != null ? ph + pa : null,
    marginMean: ph != null && pa != null ? ph - pa : null,
    sigmaTotal: sigmaScaled && sigmaTotal != null ? sigmaTotal * SHIFTED_SIGMA_MULTIPLE : sigmaTotal,
    sigmaMargin: sigmaScaled && sigmaMargin != null ? sigmaMargin * SHIFTED_SIGMA_MULTIPLE : sigmaMargin,
    sigmaScaled,
    holdoutGames: holdout?.games ?? 0,
    confidence,
    worstPath,
  };
}

/**
 * The held-out error of a forecast that had not seen the newest history
 * season. Each team's rate is the game-weighted mean of its other three
 * history seasons, and mu and the home edge come from those three seasons too.
 * Fewer than 64 held-out games returns null: no guessed standard deviation.
 */
function fitSigmas(
  table: PaceTable,
  seasonYear: number,
  fitSeasons: number[],
  kickoff: number,
): { sigmaTotal: number; sigmaMargin: number; games: number } | null {
  const holdoutSeason = seasonYear - 1;
  const holdoutGames = table.games.filter((game) => game.season === holdoutSeason && game.date < kickoff);
  if (holdoutGames.length < HOLDOUT_MIN_GAMES) return null;
  const fitGames = table.games.filter((game) => fitSeasons.includes(game.season) && game.date < kickoff);
  if (!fitGames.length) return null;
  const mu3 = mean(fitGames.map((game) => (game.homePoints + game.awayPoints) / 2));
  const edge3 = mean(fitGames.map((game) => game.homePoints - game.awayPoints));
  const rates = new Map<string, { off: number; def: number }>();
  for (const game of holdoutGames) {
    for (const abbr of [game.home, game.away]) {
      if (rates.has(abbr)) continue;
      const history = seasonValues(gamesOf(table, abbr, fitSeasons, kickoff), abbr, 'scored');
      const scored = mean(history.flatMap((season) => season.values));
      const allowedMean = mean(
        seasonValues(gamesOf(table, abbr, fitSeasons, kickoff), abbr, 'allowed').flatMap((season) => season.values),
      );
      if (!Number.isFinite(scored) || !Number.isFinite(allowedMean)) continue;
      rates.set(abbr, { off: clampIndex(scored / mu3), def: clampIndex(allowedMean / mu3) });
    }
  }
  const residualsTotal: number[] = [];
  const residualsMargin: number[] = [];
  for (const game of holdoutGames) {
    const h = rates.get(game.home);
    const a = rates.get(game.away);
    if (!h || !a) continue;
    const homePoints = mu3 * Math.sqrt(h.off * a.def) + edge3 / 2;
    const awayPoints = mu3 * Math.sqrt(a.off * h.def) - edge3 / 2;
    residualsTotal.push(game.homePoints + game.awayPoints - (homePoints + awayPoints));
    residualsMargin.push(game.homePoints - game.awayPoints - (homePoints - awayPoints));
  }
  if (residualsTotal.length < HOLDOUT_MIN_GAMES) return null;
  const sigmaTotal = sampleStd(residualsTotal);
  const sigmaMargin = sampleStd(residualsMargin);
  if (sigmaTotal == null || sigmaMargin == null || sigmaTotal <= 0 || sigmaMargin <= 0) return null;
  return { sigmaTotal, sigmaMargin, games: residualsTotal.length };
}

// ---------- Verdicts on a price ----------

function thinOf(game: PaceGame): PaceThin | null {
  if (game.worstPath === 'thin-history') return 'thin-history';
  if (game.worstPath === 'no-games') return 'no-games';
  if (game.sigmaTotal == null) return 'no-holdout';
  if (game.confidence == null || game.confidence < CONFIDENCE_FLOOR) return 'confidence';
  return null;
}

function bandOf(totalMean: number | null, sigma: number | null) {
  if (totalMean == null || sigma == null || sigma <= 0) return null;
  return { low: totalMean - PACE_Z80 * sigma, high: totalMean + PACE_Z80 * sigma };
}

function bandPosition(line: number, band: { low: number; high: number } | null) {
  if (!band) return null;
  if (line > band.high) return 'above' as const;
  if (line < band.low) return 'below' as const;
  return 'inside' as const;
}

export type PaceTotalInput = {
  homeAbbr: string;
  awayAbbr: string;
  kickoff: string;
  line: number;
  side: 'Over' | 'Under';
  overPrice: number | null;
  underPrice: number | null;
  /** Live game state. Intelligence slips only; the slate never takes this branch. */
  state?: PaceGameState | null;
  applyState?: boolean;
  playoff?: boolean;
};

/**
 * The pace call for one posted total side. Null when the table cannot price
 * the game. The model probability of a side is conditional on no push for an
 * integer line, because a push returns the stake.
 */
export function paceTotalCall(table: PaceTable | null, input: PaceTotalInput): PaceTotalCall | null {
  const game = buildPaceGame(table, input);
  if (!game) return null;
  const thin = thinOf(game);

  let totalMean = game.totalMean;
  let sigma = game.sigmaTotal;
  let stateApplied = false;
  let stateNote: string | null = null;
  if (input.applyState) {
    const conditioned = conditionOnState(table, game, input.state, input.kickoff);
    if (conditioned) {
      totalMean = conditioned.totalMean;
      sigma = conditioned.sigma;
      stateApplied = true;
    } else {
      // Overtime, a missing clock, or a missing linescore.
      stateNote = 'Game state was not applied.';
    }
  }

  const band = bandOf(totalMean, sigma);
  const halfPoint = !Number.isInteger(input.line);
  let modelProb: number | null = null;
  if (totalMean != null && sigma != null && sigma > 0) {
    if (halfPoint) {
      // A half-point line already sits on the boundary between integers: no extra correction.
      const over = 1 - normalCdf((input.line - totalMean) / sigma);
      modelProb = input.side === 'Over' ? over : 1 - over;
    } else {
      const over = 1 - normalCdf((input.line + 0.5 - totalMean) / sigma);
      const under = normalCdf((input.line - 0.5 - totalMean) / sigma);
      const noPush = 1 - Math.max(0, 1 - over - under);
      if (noPush > 0) {
        modelProb = (input.side === 'Over' ? over : under) / noPush;
      }
    }
  }

  const ownPrice = input.side === 'Over' ? input.overPrice : input.underPrice;
  const otherPrice = input.side === 'Over' ? input.underPrice : input.overPrice;
  // Both market prices go in: fairFromSides skips the selected price when it
  // numerically equals a side, so a -110/-110 total needs its own price listed.
  const fairProb =
    ownPrice != null && otherPrice != null ? fairFromSides(ownPrice, [ownPrice, otherPrice]).fairWinProb : null;
  const overpriced = fairProb != null && modelProb != null && fairProb - modelProb >= PACE_EDGE;

  return {
    kind: 'total',
    game,
    line: input.line,
    side: input.side,
    totalMean,
    sigma,
    band,
    bandPosition: bandPosition(input.line, band),
    modelProb,
    fairProb,
    overpriced,
    thin,
    stateApplied,
    stateNote,
    halfPoint,
  };
}

export type PaceMoneylineInput = {
  homeAbbr: string;
  awayAbbr: string;
  kickoff: string;
  side: 'home' | 'away';
  american: number;
  otherAmerican: number | null;
  playoff?: boolean;
};

/** The pace call for one posted moneyline side. Null when the table cannot price the game. */
export function paceMoneylineCall(table: PaceTable | null, input: PaceMoneylineInput): PaceMoneylineCall | null {
  const game = buildPaceGame(table, input);
  if (!game) return null;
  const thin = thinOf(game);
  let modelProb: number | null = null;
  if (game.marginMean != null && game.sigmaMargin != null && game.sigmaMargin > 0) {
    const homeProb = normalCdf(game.marginMean / game.sigmaMargin);
    modelProb = input.side === 'home' ? homeProb : 1 - homeProb;
  }
  const fairProb =
    input.otherAmerican != null
      ? fairFromSides(input.american, [input.american, input.otherAmerican]).fairWinProb
      : null;
  const edge = modelProb != null && fairProb != null ? modelProb - fairProb : null;
  let verdict: PaceMoneylineCall['verdict'] = null;
  if (thin == null && edge != null) {
    if (edge >= PACE_EDGE) verdict = 'worth-a-look';
    else if (edge <= -PACE_EDGE) verdict = 'expensive';
    else verdict = 'close';
  }
  return { kind: 'moneyline', game, modelProb, fairProb, edge, thin, verdict };
}

// ---------- In-play conditioning (pasted slips only) ----------

/**
 * Condition the final-total forecast on the points already banked. The quarter
 * shares split the projected final points, so the remaining mean never adds an
 * overtime bonus and never re-prices the game. Remaining sigma scales with the
 * share of points still to be played; at a clean quarter break the held-out
 * residual sigma of points scored after that break is preferred when that
 * break has at least 64 games.
 */
function conditionOnState(
  table: PaceTable | null,
  game: PaceGame,
  state: PaceGameState | null | undefined,
  kickoff: string,
): { totalMean: number; sigma: number } | null {
  if (!state || game.totalMean == null || game.sigmaTotal == null || !game.shares) return null;
  if (!game.home.shares || !game.away.shares) return null;
  const { quarter, secondsLeft, homePoints, awayPoints } = state;
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) return null;
  if (!finite(secondsLeft) || secondsLeft < 0 || secondsLeft > QUARTER_SECONDS) return null;
  if (!finite(homePoints) || !finite(awayPoints) || homePoints < 0 || awayPoints < 0) return null;
  const fraction = secondsLeft / QUARTER_SECONDS;
  const remainingShare =
    (game.shares[quarter - 1] ?? 0) * fraction + game.shares.slice(quarter).reduce((sum, value) => sum + value, 0);
  if (remainingShare <= 0) return null;

  const remainingMean = (shares: [number, number, number, number], projected: number) =>
    projected * ((shares[quarter - 1] ?? 0) * fraction + shares.slice(quarter).reduce((sum, value) => sum + value, 0));
  // Each team's own projected final points are split by that team's shares.
  const homeProjected = game.homePoints;
  const awayProjected = game.awayPoints;
  if (homeProjected == null || awayProjected == null) return null;
  const remaining = remainingMean(game.home.shares, homeProjected) + remainingMean(game.away.shares, awayProjected);
  const totalMean = homePoints + awayPoints + remaining;

  const measured = measuredRemainingSigma(table, game, quarter, fraction, kickoff);
  const scaled = measured == null ? null : game.sigmaScaled ? measured * SHIFTED_SIGMA_MULTIPLE : measured;
  const sigma = scaled ?? game.sigmaTotal * Math.sqrt(remainingShare);
  if (!finite(sigma) || sigma <= 0) return null;
  return { totalMean, sigma };
}

/**
 * The held-out residual standard deviation of points scored after a clean
 * quarter break, when that break has at least 64 held-out games. A mid-quarter
 * clock has no measured analog and keeps the share-scaled sigma.
 */
function measuredRemainingSigma(
  table: PaceTable | null,
  game: PaceGame,
  quarter: number,
  fraction: number,
  kickoff: string,
): number | null {
  if (!table || (fraction !== 0 && fraction !== 1)) return null;
  // Clock conventions match conditionOnState: secondsLeft 0 means the current
  // quarter is complete and banked, a full clock means it has not started. The
  // remaining points start at index quarter for a break, quarter - 1 otherwise.
  const firstRemaining = fraction === 0 ? quarter : quarter - 1;
  if (firstRemaining >= 4) return null;
  const seasonYear = game.seasonYear;
  const kickoffMs = Date.parse(kickoff);
  const fitSeasons = [seasonYear - SHRINK_SEASONS, seasonYear - 3, seasonYear - 2];
  const holdoutGames = table.games.filter((row) => row.season === seasonYear - 1 && row.date < kickoffMs);
  if (holdoutGames.length < HOLDOUT_MIN_GAMES) return null;
  if (!game.shares) return null;
  const remainingShare = game.shares.slice(firstRemaining).reduce((sum, value) => sum + value, 0);
  const residuals: number[] = [];
  for (const row of holdoutGames) {
    const home = ratesForTeam(table, row.home, fitSeasons, kickoffMs, game.mu);
    const away = ratesForTeam(table, row.away, fitSeasons, kickoffMs, game.mu);
    if (!home || !away) continue;
    const predictedTotal =
      game.mu * (Math.sqrt(home.off * away.def) + Math.sqrt(away.off * home.def)) + (game.homeEdge ?? 0);
    const actualRemaining =
      row.homeQuarters.slice(firstRemaining).reduce((sum, value) => sum + value, 0) +
      row.awayQuarters.slice(firstRemaining).reduce((sum, value) => sum + value, 0);
    residuals.push(actualRemaining - predictedTotal * remainingShare);
  }
  if (residuals.length < HOLDOUT_MIN_GAMES) return null;
  const sigma = sampleStd(residuals);
  return sigma != null && sigma > 0 ? sigma : null;
}

function ratesForTeam(
  table: PaceTable,
  abbr: string,
  fitSeasons: number[],
  kickoffMs: number,
  mu: number,
): { off: number; def: number } | null {
  const games = gamesOf(table, abbr, fitSeasons, kickoffMs);
  if (!games.length) return null;
  const scored = mean(games.map((row) => (row.home === abbr ? row.homePoints : row.awayPoints)));
  const allowed = mean(games.map((row) => (row.home === abbr ? row.awayPoints : row.homePoints)));
  if (!Number.isFinite(scored) || !Number.isFinite(allowed)) return null;
  return { off: clampIndex(scored / mu), def: clampIndex(allowed / mu) };
}

// ---------- Parlay cost ----------

export type PaceCostLeg = {
  /** Model win probability minus no-vig win probability. Null when pace could not price the leg. */
  edge: number | null;
  /** The leg's game confidence, 0-100. Null when pace is missing. */
  confidence: number | null;
};

/**
 * A slate ticket has no separate parlay price: the decimal product already
 * stacks the vig. The only cost verdicts are the expensive leg and the
 * cleared-edge statement. A slate ticket never reads optimal.
 */
export function slatePaceCost(legs: PaceCostLeg[]): 'expensive' | 'stacks' | null {
  if (!legs.length) return null;
  if (legs.some((leg) => leg.confidence == null || leg.confidence < CONFIDENCE_FLOOR)) return null;
  if (legs.some((leg) => leg.edge != null && leg.edge <= -PACE_EDGE)) return 'expensive';
  if (legs.every((leg) => leg.edge != null && leg.edge >= PACE_EDGE)) return 'stacks';
  return null;
}

export type SlipCostLeg = PaceCostLeg & {
  american: number;
  fairWinProb: number | null;
};

/**
 * A pasted slip with a shared parlay price has a real quote to compare. The
 * posted decimal is a tie inside 0.01: it clears the no-vig product when
 * `posted + 0.01` reaches it, and it sits below the raw singles product only
 * when that product exceeds it by more than 0.01.
 */
export function slipPaceCost(
  legs: SlipCostLeg[],
  postedDecimal: number,
): 'expensive' | 'singles-better' | 'optimal' | 'close' | null {
  if (!legs.length || !finite(postedDecimal) || postedDecimal <= 1) return null;
  if (legs.some((leg) => leg.edge != null && leg.edge <= -PACE_EDGE)) return 'expensive';
  const rawProduct = legs.reduce((product, leg) => product * (toDecimal(leg.american) ?? 1), 1);
  if (rawProduct - postedDecimal > 0.01) return 'singles-better';
  const noVigProduct = legs.reduce<number | null>((product, leg) => {
    if (product == null || leg.fairWinProb == null || leg.fairWinProb <= 0) return null;
    return product * (1 / leg.fairWinProb);
  }, 1);
  const edgesClear = legs.every((leg) => leg.edge != null && leg.edge >= PACE_EDGE);
  const confident = legs.every((leg) => leg.confidence != null && leg.confidence >= CONFIDENCE_FLOOR);
  if (noVigProduct != null && postedDecimal + 0.01 >= noVigProduct && edgesClear && confident) return 'optimal';
  return 'close';
}
