import { type Static, type TSchema, Type } from '@sinclair/typebox';

const nul = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Day = Type.String({ maxLength: 10 });
const Short = Type.String({ maxLength: 80 });
const SportId = Type.Union([
  Type.Literal('football'),
  Type.Literal('soccer'),
  Type.Literal('hockey'),
  Type.Literal('basketball'),
  Type.Literal('baseball'),
  Type.Literal('f1'),
]);
const Verdict = Type.Union([
  Type.Literal('beating'),
  Type.Literal('trailing'),
  Type.Literal('noise'),
  Type.Literal('none'),
]);

const SliceSchema = Type.Object(
  {
    key: Short,
    label: Type.String({ maxLength: 120 }),
    w: Type.Integer({ minimum: 0 }),
    l: Type.Integer({ minimum: 0 }),
    p: Type.Integer({ minimum: 0 }),
    v: Type.Integer({ minimum: 0 }),
    pending: Type.Integer({ minimum: 0 }),
    hit: nul(Type.Number()),
    ci: nul(Type.Tuple([Type.Number(), Type.Number()])),
    expected: nul(Type.Number()),
    expectedKind: nul(Type.Union([Type.Literal('fair'), Type.Literal('vig-included')])),
    delta: nul(Type.Number()),
    verdict: Verdict,
    netUnits: Type.Number(),
    roi: nul(Type.Number()),
    avgAmerican: nul(Type.Integer()),
    brierModel: nul(Type.Number()),
    brierMarket: nul(Type.Number()),
    bss: nul(Type.Number()),
    lowSample: Type.Boolean(),
    n: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

const ParlaySlice = Type.Object(
  {
    scope: Short,
    sportId: nul(SportId),
    label: Short,
    w: Type.Integer({ minimum: 0 }),
    l: Type.Integer({ minimum: 0 }),
    pv: Type.Integer({ minimum: 0 }),
    pending: Type.Integer({ minimum: 0 }),
    legsWon: Type.Integer({ minimum: 0 }),
    legsTotal: Type.Integer({ minimum: 0 }),
    nearMisses: Type.Integer({ minimum: 0 }),
    netUnits: Type.Number(),
    hit: nul(Type.Number()),
    ci: nul(Type.Tuple([Type.Number(), Type.Number()])),
    roi: nul(Type.Number()),
    lowSample: Type.Boolean(),
    n: Type.Integer({ minimum: 0 }),
    empty: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const AnalyticsFiltersSchema = Type.Object(
  {
    models: Type.Array(Short, { maxItems: 8 }),
    promptVersions: Type.Array(Short, { maxItems: 40 }),
    minDay: nul(Day),
    maxDay: nul(Day),
    leagues: Type.Array(
      Type.Object(
        {
          sportId: SportId,
          label: Short,
          leagues: Type.Array(Short, { maxItems: 24 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 6 },
    ),
    riskTiers: Type.Array(Short, { maxItems: 5 }),
    graded: Type.Integer({ minimum: 0 }),
    pending: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

const ClvSummarySchema = Type.Object(
  {
    avgPct: nul(Type.Number()),
    beatRate: nul(Type.Number()),
    n: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export const AnalyticsOverviewSchema = Type.Object(
  {
    totals: SliceSchema,
    sports: Type.Array(SliceSchema, { maxItems: 6 }),
    leagues: Type.Array(Type.Composite([SliceSchema, Type.Object({ sportId: SportId })]), {
      maxItems: 40,
    }),
    parlays: Type.Array(ParlaySlice, { maxItems: 12 }),
    cross: ParlaySlice,
    sparklines: Type.Array(
      Type.Object(
        {
          sportId: SportId,
          points: Type.Array(
            Type.Object(
              {
                week: Short,
                units: Type.Number(),
                cumulative: Type.Number(),
              },
              { additionalProperties: false },
            ),
            { maxItems: 60 },
          ),
          summary: Type.String({ maxLength: 160 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 6 },
    ),
    riskTiers: Type.Array(SliceSchema, { maxItems: 5 }),
    flipTakes: SliceSchema,
    graded: Type.Integer({ minimum: 0 }),
    clv: ClvSummarySchema,
  },
  { additionalProperties: false },
);

const CalBucket = Type.Object(
  {
    key: Short,
    n: Type.Integer({ minimum: 0 }),
    meanP: Type.Number(),
    hitRate: nul(Type.Number()),
    gap: nul(Type.Number()),
    lowSample: Type.Boolean(),
  },
  { additionalProperties: false },
);

const CalSide = Type.Object(
  {
    buckets: Type.Array(CalBucket, { maxItems: 8 }),
    ece: nul(Type.Number()),
    mce: nul(Type.Number()),
  },
  { additionalProperties: false },
);

export const AnalyticsSportSchema = Type.Object(
  {
    sportId: SportId,
    label: Short,
    summary: SliceSchema,
    leagues: Type.Array(SliceSchema, { maxItems: 24 }),
    markets: Type.Array(SliceSchema, { maxItems: 12 }),
    marketKeys: Type.Array(SliceSchema, { maxItems: 40 }),
    confidenceTiers: Type.Array(SliceSchema, { maxItems: 8 }),
    oddsBuckets: Type.Array(SliceSchema, { maxItems: 8 }),
    tierBucketGrid: Type.Array(Type.Composite([SliceSchema, Type.Object({ tier: Short, bucket: Short })]), {
      maxItems: 40,
    }),
    models: Type.Array(SliceSchema, { maxItems: 8 }),
    promptVersions: Type.Array(SliceSchema, { maxItems: 20 }),
    modelPromptGrid: Type.Array(SliceSchema, { maxItems: 20 }),
    riskTiers: Type.Array(SliceSchema, { maxItems: 5 }),
    parlays: Type.Array(ParlaySlice, { maxItems: 8 }),
    medianAmerican: nul(Type.Integer()),
    clv: ClvSummarySchema,
    topTags: Type.Array(
      Type.Object(
        {
          tag: Short,
          label: Short,
          runs: Type.Integer({ minimum: 0 }),
          legs: Type.Integer({ minimum: 0 }),
          severity: Type.Union([Type.Literal('info'), Type.Literal('warn'), Type.Literal('critical')]),
          lastSeen: nul(Short),
          category: Short,
          openLessons: Type.Integer({ minimum: 0 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 8 },
    ),
  },
  { additionalProperties: false },
);

export const AnalyticsTrendSchema = Type.Object(
  {
    points: Type.Array(
      Type.Object(
        {
          idx: Type.Integer({ minimum: 0 }),
          day: Day,
          rollingHit: Type.Number(),
          ci: nul(Type.Tuple([Type.Number(), Type.Number()])),
          windowN: Type.Integer({ minimum: 0 }),
          cumUnits: Type.Number(),
          warming: Type.Boolean(),
        },
        { additionalProperties: false },
      ),
      { maxItems: 240 },
    ),
    downsampled: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const AnalyticsCalibrationSchema = Type.Object(
  {
    sportId: nul(SportId),
    model: CalSide,
    market: CalSide,
  },
  { additionalProperties: false },
);

export const AnalyticsBreakdownSchema = Type.Object(
  {
    dimension: Short,
    rows: Type.Array(SliceSchema, { maxItems: 80 }),
  },
  { additionalProperties: false },
);

export const AnalyticsGateSchema = Type.Object(
  {
    banner: Type.String({ maxLength: 320 }),
    recordedGates: Type.Array(Type.Number(), { maxItems: 128 }),
    actions: Type.Array(SliceSchema, { maxItems: 4 }),
    flipTakes: SliceSchema,
    cutoffs: Type.Array(Type.Composite([SliceSchema, Type.Object({ cutoff: Type.Number() })]), {
      maxItems: 4,
    }),
  },
  { additionalProperties: false },
);

export type AnalyticsOverviewDto = Static<typeof AnalyticsOverviewSchema>;
export type AnalyticsSportDto = Static<typeof AnalyticsSportSchema>;
export type SliceDto = Static<typeof SliceSchema>;
export type AnalyticsFiltersDto = Static<typeof AnalyticsFiltersSchema>;
export type AnalyticsTrendDto = Static<typeof AnalyticsTrendSchema>;
export type AnalyticsBreakdownDto = Static<typeof AnalyticsBreakdownSchema>;
