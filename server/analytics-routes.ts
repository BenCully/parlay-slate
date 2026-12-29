import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { ensureFacts, revisionOf } from '../review/analytics/facts.js';
import { type AnalyticsSportId, isSportId, labelForSport } from '../review/analytics/sports.js';
import type { ReviewDb } from '../review/db.js';
import { wilsonInterval } from '../review/metrics.js';
import {
  type AnalyticsFilter,
  breakdownBy,
  calibrationReport,
  closingLineSummary,
  cutoffRecord,
  exportFactCsv,
  failureTags,
  filterCatalog,
  flipRecord,
  gateBanner,
  headline,
  medianDecimal,
  parlayMatrix,
  recordedGates,
  type SliceSummary,
  sparklines,
  sportMatrix,
  tierBucketGrid,
  trend,
} from '../review/repo/analytics.js';
import {
  AnalyticsBreakdownSchema,
  AnalyticsCalibrationSchema,
  AnalyticsFiltersSchema,
  AnalyticsGateSchema,
  AnalyticsOverviewSchema,
  AnalyticsSportSchema,
  AnalyticsTrendSchema,
  type SliceDto,
} from '../shared/analytics-contracts.js';
import type { ApiError } from '../shared/contracts.js';
import { decimalToAmerican } from '../shared/parlay-math.js';
import { addDays, easternDay } from '../slate/window.js';
import { seal } from './seal.js';

type Reply = {
  code: (status: number) => { send: (body?: unknown) => unknown };
  header: (name: string, value: string) => Reply;
  send: (body?: unknown) => unknown;
};

const MARKETS = ['moneyline', 'spread', 'total', 'prop'] as const;
const OVERVIEW_KEYS = new Set([
  'from',
  'to',
  'model',
  'promptVersion',
  'markets',
  'scope',
  'minSample',
  'groupBy',
  'zone',
  'risk',
  'mergePreRisk',
]);
const SPORT_KEYS = new Set([...OVERVIEW_KEYS, 'sportId']);

export function registerAnalyticsRoutes(
  app: FastifyInstance,
  options: {
    db: ReviewDb | null;
    apiError: (code: string, message: string, requestId: string, retryable?: boolean) => ApiError;
  },
) {
  function ready(reply: Reply, requestId: string) {
    if (!options.db) {
      reply.code(503).send(options.apiError('REVIEW_UNAVAILABLE', 'Review storage is unavailable.', requestId, true));
      return null;
    }
    ensureFacts(options.db);
    return options.db;
  }

  function cached(
    reply: Reply,
    request: { headers: Record<string, string | string[] | undefined> },
    route: string,
    query: unknown,
    db: ReviewDb,
  ) {
    const etag = `"${createHash('sha256')
      .update(`${revisionOf(db)}|${route}|${JSON.stringify(query)}`)
      .digest('hex')}"`;
    reply.header('ETag', etag);
    reply.header('Cache-Control', 'private, max-age=0, must-revalidate');
    const inbound = request.headers['if-none-match'];
    if (inbound === etag) {
      reply.code(304).send();
      return false;
    }
    return true;
  }

  app.get('/api/v1/analytics/filters', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, OVERVIEW_KEYS);
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (!cached(reply as Reply, request, 'filters', parsed, db)) return;
    const catalog = filterCatalog(db);
    return seal(AnalyticsFiltersSchema, catalog, 'analytics-filters');
  });

  app.get('/api/v1/analytics/overview', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, OVERVIEW_KEYS);
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (!cached(reply as Reply, request, 'overview', parsed, db)) return;
    const matrix = sportMatrix(db, parsed.filter, parsed.groupBy);
    const parlays = parlayMatrix(db, parsed.filter);
    const cross = parlays.find((row) => row.scope === 'cross') ?? emptyCross(parsed.filter.minSample);
    return seal(
      AnalyticsOverviewSchema,
      {
        totals: sliceDto(headline(db, parsed.filter)),
        sports: matrix.sports.map(sliceDto),
        leagues: matrix.leagues.map((row) => ({ ...sliceDto(row), sportId: row.sportId })),
        parlays: parlays.filter((row) => row.scope !== 'cross'),
        cross,
        sparklines: sparklines(db, parsed.filter).map((row) => ({
          sportId: row.sportId,
          points: row.points.slice(0, 60),
          summary: row.summary.slice(0, 160),
        })),
        riskTiers: breakdownBy(db, parsed.filter, 'risk_tier').map(sliceDto),
        flipTakes: sliceDto(flipRecord(db, parsed.filter)),
        graded: matrix.sports.reduce((sum, sport) => sum + sport.w + sport.l + sport.p + sport.v, 0),
        clv: closingLineSummary(db, parsed.filter),
      },
      'analytics-overview',
    );
  });

  app.get('/api/v1/analytics/sports/:sportId', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const { sportId } = request.params as { sportId: string };
    if (!isSportId(sportId)) return reply.code(404).send(options.apiError('NOT_FOUND', 'Unknown sport.', request.id));
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, OVERVIEW_KEYS);
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (!cached(reply as Reply, request, `sport:${sportId}`, parsed, db)) return;
    const filter = { ...parsed.filter, sportId };
    const median = medianDecimal(db, filter);
    return seal(
      AnalyticsSportSchema,
      {
        sportId,
        label: labelForSport(sportId) ?? sportId,
        summary: sliceDto(headline(db, filter)),
        leagues: breakdownBy(db, filter, 'league').map(sliceDto),
        markets: breakdownBy(db, filter, 'market').map(sliceDto),
        marketKeys: breakdownBy(db, filter, 'market_key').map(sliceDto),
        confidenceTiers: breakdownBy(db, filter, 'confidence_tier').map(sliceDto),
        oddsBuckets: breakdownBy(db, filter, 'odds_bucket').map(sliceDto),
        tierBucketGrid: tierBucketGrid(db, filter).map((row) => ({
          ...sliceDto(row),
          tier: row.tier.slice(0, 80),
          bucket: row.bucket.slice(0, 80),
        })),
        models: breakdownBy(db, filter, 'model').map(sliceDto),
        promptVersions: breakdownBy(db, filter, 'prompt_version').map(sliceDto),
        modelPromptGrid: breakdownBy(db, filter, 'model_prompt').map(sliceDto),
        riskTiers: breakdownBy(db, filter, 'risk_tier').map(sliceDto),
        parlays: parlayMatrix(db, filter).filter((row) => row.sportId === sportId),
        medianAmerican: median == null ? null : decimalToAmerican(median),
        clv: closingLineSummary(db, filter),
        topTags: failureTags(db, sportId, filter),
      },
      'analytics-sport',
    );
  });

  app.get('/api/v1/analytics/sports/:sportId/trend', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const { sportId } = request.params as { sportId: string };
    if (sportId !== 'all' && !isSportId(sportId))
      return reply.code(404).send(options.apiError('NOT_FOUND', 'Unknown sport.', request.id));
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, OVERVIEW_KEYS);
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (!cached(reply as Reply, request, `trend:${sportId}`, parsed, db)) return;
    const series = trend(db, parsed.filter, sportId);
    return seal(
      AnalyticsTrendSchema,
      {
        points: series.points.map((point) => {
          const wilson =
            point.warming || !Number.isFinite(point.rollingHit) || point.windowN <= 0
              ? null
              : wilsonInterval(Math.round(point.rollingHit * point.windowN), point.windowN);
          return {
            idx: point.idx,
            day: point.day,
            rollingHit: point.rollingHit,
            ci: wilson ? ([Math.max(0, wilson.low), Math.min(1, wilson.high)] as [number, number]) : null,
            windowN: point.windowN,
            cumUnits: point.cumUnits,
            warming: point.warming,
          };
        }),
        downsampled: series.downsampled,
      },
      'analytics-trend',
    );
  });

  app.get('/api/v1/analytics/calibration', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, SPORT_KEYS);
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (parsed.sportId && !isSportId(parsed.sportId))
      return reply.code(404).send(options.apiError('NOT_FOUND', 'Unknown sport.', request.id));
    if (!cached(reply as Reply, request, 'calibration', parsed, db)) return;
    const report = calibrationReport(db, { ...parsed.filter, sportId: parsed.sportId });
    return seal(
      AnalyticsCalibrationSchema,
      {
        sportId: parsed.sportId,
        model: report.model,
        market: report.market,
      },
      'analytics-calibration',
    );
  });

  app.get('/api/v1/analytics/breakdowns', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, new Set([...SPORT_KEYS, 'dimension']));
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (!parsed.dimension)
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'dimension is required.', request.id));
    if (parsed.sportId && !isSportId(parsed.sportId))
      return reply.code(404).send(options.apiError('NOT_FOUND', 'Unknown sport.', request.id));
    if (!cached(reply as Reply, request, 'breakdowns', parsed, db)) return;
    try {
      const rows = breakdownBy(db, { ...parsed.filter, sportId: parsed.sportId }, parsed.dimension);
      return seal(
        AnalyticsBreakdownSchema,
        { dimension: parsed.dimension, rows: rows.map(sliceDto) },
        'analytics-breakdowns',
      );
    } catch {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'That breakdown dimension is not available.', request.id));
    }
  });

  app.get('/api/v1/analytics/gate-lens', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, SPORT_KEYS);
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (parsed.sportId && !isSportId(parsed.sportId))
      return reply.code(404).send(options.apiError('NOT_FOUND', 'Unknown sport.', request.id));
    if (!cached(reply as Reply, request, 'gate', parsed, db)) return;
    const wide = { ...parsed.filter, sportId: parsed.sportId, actions: ['take', 'lean', 'pass', 'dropped'] };
    const gates = recordedGates(db, wide);
    return seal(
      AnalyticsGateSchema,
      {
        banner: gateBanner(db, wide, gates),
        recordedGates: gates,
        actions: breakdownBy(db, wide, 'action').map(sliceDto),
        flipTakes: sliceDto(flipRecord(db, wide)),
        cutoffs: [0.75, 0.8, 0.85, 0.9].map((cutoff) => ({ ...sliceDto(cutoffRecord(db, wide, cutoff)), cutoff })),
      },
      'analytics-gate',
    );
  });

  app.get('/api/v1/analytics/export.csv', async (request, reply) => {
    const db = ready(reply as Reply, request.id);
    if (!db) return;
    const parsed = parseAnalyticsQuery(request.query as Record<string, unknown>, SPORT_KEYS);
    if (!parsed.ok) {
      const missing = parsed.error === 'Unknown sport.';
      return reply
        .code(missing ? 404 : 400)
        .send(options.apiError(missing ? 'NOT_FOUND' : 'INVALID_OPTIONS', parsed.error, request.id));
    }
    if (parsed.sportId && !isSportId(parsed.sportId))
      return reply.code(404).send(options.apiError('NOT_FOUND', 'Unknown sport.', request.id));
    const body = exportFactCsv(db, { ...parsed.filter, sportId: parsed.sportId });
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="analytics.csv"')
      .send(body);
  });
}

function sliceDto(row: SliceSummary): SliceDto {
  return {
    key: row.key.slice(0, 80),
    label: row.label.slice(0, 120),
    w: row.w,
    l: row.l,
    p: row.p,
    v: row.v,
    pending: row.pending,
    hit: row.hit,
    ci: row.ci,
    expected: row.expected,
    expectedKind: row.expectedKind,
    delta: row.delta,
    verdict: row.verdict,
    netUnits: row.netUnits,
    roi: row.roi,
    avgAmerican: row.avgAmerican,
    brierModel: row.brierModel,
    brierMarket: row.brierMarket,
    bss: row.bss,
    lowSample: row.lowSample,
    n: row.n,
  };
}

function emptyCross(minSample: number) {
  return {
    scope: 'cross',
    sportId: null,
    label: 'Cross-sport',
    w: 0,
    l: 0,
    pv: 0,
    pending: 0,
    legsWon: 0,
    legsTotal: 0,
    nearMisses: 0,
    netUnits: 0,
    hit: null,
    ci: null,
    roi: null,
    lowSample: 0 < minSample,
    n: 0,
    empty: true,
  };
}

function parseAnalyticsQuery(raw: Record<string, unknown>, allowed: Set<string>) {
  const unknown = Object.keys(raw).filter((key) => !allowed.has(key));
  if (unknown.length) return { ok: false as const, error: `Unknown query parameter: ${unknown[0]}` };
  const today = easternDay();
  if (raw.from != null && (typeof raw.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.from))) {
    return { ok: false as const, error: 'from must be an Eastern day.' };
  }
  if (raw.to != null && (typeof raw.to !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.to))) {
    return { ok: false as const, error: 'to must be an Eastern day.' };
  }
  const to = typeof raw.to === 'string' ? raw.to : today;
  const from = typeof raw.from === 'string' ? raw.from : addDays(to, -89);
  if (from > to) return { ok: false as const, error: 'from must be on or before to.' };
  let model: string | null = null;
  if (raw.model != null && raw.model !== '') {
    if (raw.model !== 'jev' && raw.model !== 'tail-jev')
      return { ok: false as const, error: 'model must be jev or tail-jev.' };
    model = raw.model;
  }
  let prompt: string | null = null;
  if (raw.promptVersion != null && raw.promptVersion !== '') {
    if (typeof raw.promptVersion !== 'string' || !/^[A-Za-z0-9._-]{1,20}$/.test(raw.promptVersion)) {
      return {
        ok: false as const,
        error: 'promptVersion must be 1 to 20 letters, numbers, dots, underscores, or dashes.',
      };
    }
    prompt = raw.promptVersion;
  }
  const markets =
    typeof raw.markets === 'string' && raw.markets.length ? raw.markets.split(',').filter(Boolean) : [...MARKETS];
  if (markets.some((market) => !MARKETS.includes(market as (typeof MARKETS)[number])))
    return { ok: false as const, error: 'markets must be moneyline, spread, total, or prop.' };
  const scope = raw.scope == null || raw.scope === '' ? 'picks' : String(raw.scope);
  if (scope !== 'picks' && scope !== 'picks_leans' && scope !== 'all')
    return { ok: false as const, error: 'scope must be picks, picks_leans, or all.' };
  const minSample = raw.minSample == null || raw.minSample === '' ? 15 : Number(raw.minSample);
  if (!Number.isInteger(minSample) || minSample < 5 || minSample > 100)
    return { ok: false as const, error: 'minSample must be an integer from 5 to 100.' };
  const groupBy = raw.groupBy == null || raw.groupBy === '' ? 'sport' : String(raw.groupBy);
  if (groupBy !== 'sport' && groupBy !== 'league')
    return { ok: false as const, error: 'groupBy must be sport or league.' };
  const sportRaw = typeof raw.sportId === 'string' && raw.sportId ? raw.sportId : null;
  const sportId: AnalyticsSportId | null = sportRaw && isSportId(sportRaw) ? sportRaw : null;
  if (sportRaw && !sportId) return { ok: false as const, error: 'Unknown sport.' };
  const dimension = typeof raw.dimension === 'string' ? raw.dimension : null;
  let risk: string | null = null;
  if (raw.risk != null && raw.risk !== '') {
    if (
      raw.risk !== 'conservative' &&
      raw.risk !== 'balanced' &&
      raw.risk !== 'aggressive' &&
      raw.risk !== 'pre-risk' &&
      raw.risk !== 'all'
    ) {
      return {
        ok: false as const,
        error: 'risk must be conservative, balanced, aggressive, pre-risk, or all.',
      };
    }
    risk = raw.risk === 'all' ? null : raw.risk;
  }
  let mergePreRisk = false;
  if (raw.mergePreRisk != null && raw.mergePreRisk !== '') {
    const flag = String(raw.mergePreRisk);
    if (flag === '1' || flag === 'true') mergePreRisk = true;
    else if (flag !== '0' && flag !== 'false') return { ok: false as const, error: 'mergePreRisk must be 0 or 1.' };
  }
  const actions =
    scope === 'picks' ? ['take'] : scope === 'picks_leans' ? ['take', 'lean'] : ['take', 'lean', 'pass', 'dropped'];
  const filter: AnalyticsFilter = {
    from,
    to,
    model,
    prompt,
    markets,
    actions,
    league: null,
    minSample,
    sportId,
    risk,
    mergePreRisk,
  };
  return { ok: true as const, filter, groupBy: groupBy as 'sport' | 'league', sportId, dimension };
}
