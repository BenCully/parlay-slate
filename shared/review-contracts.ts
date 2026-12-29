import { type Static, Type } from '@sinclair/typebox';

const TargetArea = Type.Union([
  Type.Literal('verify-prompt'),
  Type.Literal('rerank-query'),
  Type.Literal('evidence-brief'),
  Type.Literal('odds-filter'),
  Type.Literal('ticket-builder'),
  Type.Literal('props-profile'),
  Type.Literal('gates'),
  Type.Literal('sport-config'),
  Type.Literal('none'),
]);

const MissCategory = Type.Union([
  Type.Literal('price'),
  Type.Literal('evidence'),
  Type.Literal('injury'),
  Type.Literal('variance'),
  Type.Literal('correlation'),
  Type.Literal('model-overconfidence'),
  Type.Literal('data-gap'),
  Type.Literal('process'),
]);

export const PostmortemCritiqueSchema = Type.Object(
  {
    summary: Type.String({ maxLength: 600 }),
    key_misses: Type.Array(
      Type.Object(
        {
          legId: Type.String({ maxLength: 80 }),
          why: Type.String({ maxLength: 400 }),
          signal_missed: Type.String({ maxLength: 200 }),
          category: MissCategory,
        },
        { additionalProperties: false },
      ),
      { maxItems: 8 },
    ),
    what_worked: Type.Array(
      Type.Object(
        {
          legId: Type.Union([Type.String({ maxLength: 80 }), Type.Null()]),
          note: Type.String({ maxLength: 400 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 6 },
    ),
    concrete_adjustments: Type.Array(
      Type.Object(
        {
          title: Type.String({ maxLength: 160 }),
          detail: Type.String({ maxLength: 600 }),
          target_area: TargetArea,
          scope: Type.Object(
            {
              sport: Type.Optional(Type.String({ maxLength: 40 })),
              league: Type.Optional(Type.String({ maxLength: 40 })),
              market: Type.Optional(Type.String({ maxLength: 40 })),
              impliedMin: Type.Optional(Type.Number()),
              impliedMax: Type.Optional(Type.Number()),
            },
            { additionalProperties: false },
          ),
          expected_effect: Type.String({ maxLength: 400 }),
          testable_rule: Type.Union([Type.String({ maxLength: 400 }), Type.Null()]),
        },
        { additionalProperties: false },
      ),
      { maxItems: 5 },
    ),
    prompt_or_filter_diff_suggestion: Type.Union([Type.String({ maxLength: 2000 }), Type.Null()]),
    variance_vs_process: Type.Union([
      Type.Literal('mostly-variance'),
      Type.Literal('mixed'),
      Type.Literal('mostly-process'),
    ]),
    confidence_note: Type.String({ maxLength: 600 }),
  },
  { additionalProperties: false },
);

export type PostmortemCritique = Static<typeof PostmortemCritiqueSchema>;

const nul = <T extends import('@sinclair/typebox').TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Day = Type.String({ maxLength: 10 });
const Short = Type.String({ maxLength: 80 });
const RunId = Type.String({ maxLength: 40, pattern: '^run_[0-9a-f]{32}$|^file_[0-9a-f]{24}$' });
const LegId = Type.String({ maxLength: 40, pattern: '^leg_[0-9a-f]{24}$' });
const ParId = Type.String({ maxLength: 40, pattern: '^par_[0-9a-f]{24}$' });
const PmId = Type.String({ maxLength: 24, pattern: '^pm_[0-9a-f]{16}$' });
const LessonId = Type.String({ maxLength: 24, pattern: '^les_[0-9a-f]{16}$' });
const ResultName = Type.Union([
  Type.Literal('win'),
  Type.Literal('loss'),
  Type.Literal('push'),
  Type.Literal('void'),
  Type.Literal('pending'),
]);
const GradeState = Type.Union([
  Type.Literal('ungraded'),
  Type.Literal('partial'),
  Type.Literal('graded'),
  Type.Literal('not-gradeable'),
]);

const ScoreSide = Type.Object(
  {
    hitRate: nul(Type.Number()),
    netUnits: Type.Number(),
    roi: nul(Type.Number()),
    brierModel: nul(Type.Number()),
    wins: Type.Integer({ minimum: 0 }),
    losses: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export const WhatIfDtoSchema = Type.Object(
  {
    before: ScoreSide,
    after: ScoreSide,
    nAffected: Type.Integer({ minimum: 0 }),
    parlaysBefore: Type.Object(
      { wins: Type.Integer({ minimum: 0 }), losses: Type.Integer({ minimum: 0 }) },
      { additionalProperties: false },
    ),
    parlaysAfter: Type.Object(
      { wins: Type.Integer({ minimum: 0 }), losses: Type.Integer({ minimum: 0 }) },
      { additionalProperties: false },
    ),
    holdout: nul(
      Type.Object(
        {
          before: ScoreSide,
          after: ScoreSide,
          helped: Type.Boolean(),
          affected: Type.Integer({ minimum: 0 }),
          decided: Type.Integer({ minimum: 0 }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const ReviewRunListSchema = Type.Object(
  {
    runs: Type.Array(
      Type.Object(
        {
          runId: RunId,
          savedAt: Short,
          slateDay: nul(Day),
          oddsDay: nul(Day),
          model: nul(Short),
          oddsSource: nul(Short),
          gradeState: GradeState,
          provenance: Short,
          riskLevel: nul(Type.Integer({ minimum: 0, maximum: 100 })),
          policyVersion: nul(Short),
          wins: Type.Integer({ minimum: 0 }),
          losses: Type.Integer({ minimum: 0 }),
          pushes: Type.Integer({ minimum: 0 }),
          voids: Type.Integer({ minimum: 0 }),
          pending: Type.Integer({ minimum: 0 }),
          flipWins: Type.Optional(Type.Integer({ minimum: 0 })),
          flipLosses: Type.Optional(Type.Integer({ minimum: 0 })),
          flipPending: Type.Optional(Type.Integer({ minimum: 0 })),
          flipNetUnits: Type.Optional(Type.Number()),
          shadowWins: Type.Integer({ minimum: 0 }),
          shadowLosses: Type.Integer({ minimum: 0 }),
          unmatched: Type.Integer({ minimum: 0 }),
          netUnits: Type.Number(),
          parlayWins: Type.Integer({ minimum: 0 }),
          parlayLosses: Type.Integer({ minimum: 0 }),
          tagCount: Type.Integer({ minimum: 0 }),
          criticalTags: Type.Integer({ minimum: 0 }),
          sports: Type.Array(Short, { maxItems: 8 }),
          topTags: Type.Array(Short, { maxItems: 2 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 50 },
    ),
    nextCursor: nul(RunId),
  },
  { additionalProperties: false },
);

const LegDto = Type.Object(
  {
    legId: LegId,
    decisionId: Short,
    sport: Short,
    league: nul(Short),
    market: Short,
    marketKey: nul(Short),
    selection: Type.String({ maxLength: 200 }),
    team: Type.String({ maxLength: 120 }),
    opponent: Type.String({ maxLength: 120 }),
    player: nul(Type.String({ maxLength: 120 })),
    line: nul(Type.Number()),
    book: nul(Short),
    americanPrice: nul(Type.Integer()),
    impliedProb: nul(Type.Number()),
    fairProb: nul(Type.Number()),
    verdict: nul(Short),
    confidence: nul(Type.Number()),
    action: Short,
    slip: Type.String({ maxLength: 400 }),
    comment: Type.String({ maxLength: 2000 }),
    eligibility: Type.String({ maxLength: 2000 }),
    warning: nul(Type.String({ maxLength: 400 })),
    relevance: nul(Type.Number()),
    kickoff: Short,
    gradeable: Type.Boolean(),
    result: ResultName,
    actualValue: nul(Type.Number()),
    actualText: nul(Type.String({ maxLength: 200 })),
    source: nul(Type.Union([Type.Literal('auto_api'), Type.Literal('manual')])),
    autoResult: nul(ResultName),
    overrideNote: nul(Type.String({ maxLength: 400 })),
    tags: Type.Array(Short, { maxItems: 16 }),
    derivedFrom: Type.Optional(nul(Type.String({ maxLength: 40 }))),
    espnEventId: nul(Type.String({ maxLength: 20 })),
    clvPct: nul(Type.Number()),
    beatClose: nul(Type.Boolean()),
  },
  { additionalProperties: false },
);

const ParlayLegDto = Type.Object(
  {
    legId: nul(LegId),
    team: Type.String({ maxLength: 120 }),
    americanPrice: nul(Type.Integer()),
    result: ResultName,
  },
  { additionalProperties: false },
);

const ParlayDto = Type.Object(
  {
    parlayId: ParId,
    sport: Short,
    league: nul(Short),
    legCount: Type.Integer({ minimum: 0, maximum: 6 }),
    result: ResultName,
    legsWon: Type.Integer({ minimum: 0 }),
    legsLost: Type.Integer({ minimum: 0 }),
    legsPushed: Type.Integer({ minimum: 0 }),
    legsVoid: Type.Integer({ minimum: 0 }),
    legsPending: Type.Integer({ minimum: 0 }),
    effectiveLegCount: Type.Integer({ minimum: 0 }),
    netUnits: Type.Number(),
    nearMiss: Type.Boolean(),
    settledAmerican: nul(Type.Integer()),
    combinedAmerican: Type.Integer(),
    settledDecimal: nul(Type.Number()),
    bustingLegId: nul(Short),
    comment: Type.String({ maxLength: 800 }),
    legs: Type.Array(ParlayLegDto, { maxItems: 6 }),
  },
  { additionalProperties: false },
);

const TagDto = Type.Object(
  {
    tag: Short,
    label: Type.String({ maxLength: 80 }),
    severity: Type.Union([Type.Literal('info'), Type.Literal('warn'), Type.Literal('critical')]),
    evidence: Type.String({ maxLength: 600 }),
    legIds: Type.Array(LegId, { maxItems: 40 }),
    suggestion: Type.String({ maxLength: 600 }),
  },
  { additionalProperties: false },
);

export const PostmortemDtoSchema = Type.Object(
  {
    postmortemId: PmId,
    runId: RunId,
    version: Type.Integer({ minimum: 1 }),
    provider: nul(Short),
    promptVersion: nul(Short),
    critique: nul(PostmortemCritiqueSchema),
    invalid: Type.Boolean(),
    humanNotes: nul(Type.String({ maxLength: 8000 })),
    humanRating: nul(Type.Integer({ minimum: 1, maximum: 5 })),
    inputTokens: nul(Type.Integer({ minimum: 0 })),
    outputTokens: nul(Type.Integer({ minimum: 0 })),
    createdAt: Short,
    updatedAt: Short,
  },
  { additionalProperties: false },
);

export const ReviewRunSchema = Type.Object(
  {
    run: Type.Object(
      {
        runId: RunId,
        savedAt: Short,
        slateDay: nul(Day),
        oddsDay: nul(Day),
        model: nul(Short),
        oddsSource: nul(Short),
        gradeState: GradeState,
        promptVersions: nul(Type.String({ maxLength: 200 })),
        wins: Type.Integer({ minimum: 0 }),
        losses: Type.Integer({ minimum: 0 }),
        pushes: Type.Integer({ minimum: 0 }),
        voids: Type.Integer({ minimum: 0 }),
        pending: Type.Integer({ minimum: 0 }),
        flipWins: Type.Optional(Type.Integer({ minimum: 0 })),
        flipLosses: Type.Optional(Type.Integer({ minimum: 0 })),
        flipPending: Type.Optional(Type.Integer({ minimum: 0 })),
        flipNetUnits: Type.Optional(Type.Number()),
        shadowWins: Type.Integer({ minimum: 0 }),
        shadowLosses: Type.Integer({ minimum: 0 }),
        netUnits: Type.Number(),
        parlayWins: Type.Integer({ minimum: 0 }),
        parlayLosses: Type.Integer({ minimum: 0 }),
        gates: Type.Object(
          {
            risk: Type.Optional(nul(Type.Integer({ minimum: 0, maximum: 100 }))),
            policyVersion: Type.Optional(nul(Short)),
            favoriteMin: Type.Number(),
            rerankMin: Type.Number(),
            topK: Type.Integer(),
            verifyMin: Type.Number(),
            ticketSizes: Type.Optional(Type.Array(Type.Integer({ minimum: 2, maximum: 4 }))),
            maxTickets: Type.Optional(Type.Integer({ minimum: 4, maximum: 20 })),
            propMinSampleGames: Type.Optional(Type.Integer({ minimum: 3, maximum: 5 })),
          },
          { additionalProperties: false },
        ),
      },
      { additionalProperties: false },
    ),
    legs: Type.Array(LegDto, { maxItems: 5000 }),
    parlays: Type.Array(ParlayDto, { maxItems: 40 }),
    layerA: nul(
      Type.Object(
        {
          postmortemId: PmId,
          version: Type.Integer({ minimum: 1 }),
          createdAt: Short,
          tags: Type.Array(TagDto, { maxItems: 20 }),
        },
        { additionalProperties: false },
      ),
    ),
    critiques: Type.Array(PostmortemDtoSchema, { maxItems: 12 }),
    notes: Type.String({ maxLength: 8000 }),
    notesUpdatedAt: nul(Short),
  },
  { additionalProperties: false },
);

export const FetchOutcomesResultSchema = Type.Object(
  {
    checked: Type.Integer({ minimum: 0 }),
    settled: Type.Integer({ minimum: 0 }),
    stillPending: Type.Integer({ minimum: 0 }),
    unmatched: Type.Integer({ minimum: 0 }),
    errors: Type.Array(Type.String({ maxLength: 300 }), { maxItems: 20 }),
  },
  { additionalProperties: false },
);

export const LegOutcomeSchema = Type.Object(
  {
    legId: LegId,
    result: ResultName,
    actualValue: nul(Type.Number()),
    actualText: nul(Type.String({ maxLength: 200 })),
    source: Type.Union([Type.Literal('auto_api'), Type.Literal('manual')]),
    autoResult: nul(ResultName),
    overrideNote: nul(Type.String({ maxLength: 400 })),
    updatedAt: Short,
    parlays: Type.Array(
      Type.Object(
        {
          parlayId: ParId,
          result: ResultName,
          netUnits: Type.Number(),
          settledAmerican: nul(Type.Integer()),
          nearMiss: Type.Boolean(),
        },
        { additionalProperties: false },
      ),
      { maxItems: 20 },
    ),
  },
  { additionalProperties: false },
);

export const NotesSchema = Type.Object(
  {
    notes: Type.String({ maxLength: 8000 }),
    updatedAt: Short,
  },
  { additionalProperties: false },
);

const LessonCategory = Type.Union([
  Type.Literal('calibration'),
  Type.Literal('market-selection'),
  Type.Literal('price-filter'),
  Type.Literal('sport-specific'),
  Type.Literal('evidence-quality'),
  Type.Literal('prompt'),
  Type.Literal('gate-proposal'),
  Type.Literal('ticket-construction'),
  Type.Literal('data-pipeline'),
  Type.Literal('other'),
]);
const LessonTarget = Type.Union([
  Type.Literal('verify-prompt'),
  Type.Literal('rerank-query'),
  Type.Literal('evidence-brief'),
  Type.Literal('odds-filter'),
  Type.Literal('ticket-builder'),
  Type.Literal('props-profile'),
  Type.Literal('gates'),
  Type.Literal('sport-config'),
  Type.Literal('none'),
]);
const LessonStatus = Type.Union([
  Type.Literal('open'),
  Type.Literal('validated'),
  Type.Literal('applied'),
  Type.Literal('rejected'),
]);

export const LessonSchema = Type.Object(
  {
    lessonId: LessonId,
    title: Type.String({ maxLength: 160 }),
    body: Type.String({ maxLength: 4000 }),
    category: LessonCategory,
    targetArea: LessonTarget,
    status: LessonStatus,
    scope: Type.Object({}, { additionalProperties: true }),
    evidenceCount: Type.Integer({ minimum: 0 }),
    validation: nul(WhatIfDtoSchema),
    appliedRef: nul(Type.String({ maxLength: 200 })),
    origin: Type.Union([Type.Literal('human'), Type.Literal('deterministic'), Type.Literal('critique')]),
    createdAt: Short,
    updatedAt: Short,
    runIds: Type.Array(RunId, { maxItems: 20 }),
    validatable: Type.Boolean(),
    validateReason: nul(Type.String({ maxLength: 200 })),
  },
  { additionalProperties: false },
);

export const LessonListSchema = Type.Object(
  {
    lessons: Type.Array(LessonSchema, { maxItems: 200 }),
  },
  { additionalProperties: false },
);

export const PlaybookSchema = Type.Object(
  {
    lessons: Type.Array(LessonSchema, { maxItems: 200 }),
  },
  { additionalProperties: false },
);

export const ReviewExistsSchema = Type.Object(
  {
    exists: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const ReviewRunIdsSchema = Type.Object(
  {
    runIds: Type.Array(RunId, { maxItems: 5000 }),
  },
  { additionalProperties: false },
);

export const MatchCandidatesSchema = Type.Object(
  {
    events: Type.Array(
      Type.Object(
        {
          espnEventId: Type.String({ maxLength: 20 }),
          label: Type.String({ maxLength: 200 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 40 },
    ),
  },
  { additionalProperties: false },
);

export const ImportReportSchema = Type.Object(
  {
    imported: Type.Integer({ minimum: 0 }),
    unchanged: Type.Integer({ minimum: 0 }),
    invalid: Type.Integer({ minimum: 0 }),
    legacyOnly: Type.Integer({ minimum: 0 }),
    orphans: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ReviewRunListDto = Static<typeof ReviewRunListSchema>;
export type ReviewRunDto = Static<typeof ReviewRunSchema>;
export type FetchOutcomesResultDto = Static<typeof FetchOutcomesResultSchema>;
export type LegOutcomeDto = Static<typeof LegOutcomeSchema>;
export type PostmortemDto = Static<typeof PostmortemDtoSchema>;
export type LessonDto = Static<typeof LessonSchema>;
export type WhatIfDto = Static<typeof WhatIfDtoSchema>;
