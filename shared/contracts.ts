import { type Static, type TSchema, Type } from '@sinclair/typebox';
import { AuthMeSchema } from './auth-contracts.js';
import { WeatherBlockSchema, WeatherSummarySchema } from './weather.js';

const nul = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const SOURCE_IDS = ['books', 'fanduel', 'draftkings', 'betmgm', 'caesars', 'the-odds-api'] as const;
const MODEL_IDS = ['jev', 'tail-jev', 'autojev'] as const;
const RunStatusSchema = Type.Union([
  Type.Literal('starting'),
  Type.Literal('running'),
  Type.Literal('succeeded'),
  Type.Literal('partial'),
  Type.Literal('failed'),
  Type.Literal('cancelling'),
  Type.Literal('cancelled'),
  Type.Literal('interrupted'),
  Type.Literal('stored'),
]);

const Day = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 });
const Id = Type.String({ minLength: 8, maxLength: 80, pattern: '^[a-z][a-z0-9_]{7,79}$' });

const LeagueScope = Type.Object(
  {
    sport: Type.String({ minLength: 1, maxLength: 40 }),
    league: Type.String({ minLength: 1, maxLength: 40 }),
  },
  { additionalProperties: false },
);

const ScopeSchema = Type.Union([
  Type.Object({ type: Type.Literal('all') }, { additionalProperties: false }),
  Type.Object(
    {
      type: Type.Literal('leagues'),
      leagues: Type.Array(LeagueScope, { minItems: 1, maxItems: 24 }),
    },
    { additionalProperties: false },
  ),
]);

const ModelSchema = Type.Union(MODEL_IDS.map((id) => Type.Literal(id)));
const SourceSchema = Type.Union(SOURCE_IDS.map((id) => Type.Literal(id)));

const runFields = {
  model: ModelSchema,
  source: SourceSchema,
  scope: ScopeSchema,
  includeProps: Type.Boolean(),
  risk: Type.Optional(Type.Integer({ minimum: 0, maximum: 100 })),
  /** Factor venue weather into the evidence. Missing means off, and off is not remembered. */
  weather: Type.Optional(Type.Boolean()),
};

export const RunRequestSchema = Type.Union([
  Type.Object(
    {
      mode: Type.Literal('current'),
      ...runFields,
      fresh: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      mode: Type.Literal('day'),
      day: Day,
      ...runFields,
      fresh: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      mode: Type.Literal('odds-replay'),
      oddsDay: Day,
      ...runFields,
    },
    { additionalProperties: false },
  ),
]);

const ApiErrorSchema = Type.Object(
  {
    code: Type.String({ minLength: 1, maxLength: 64 }),
    message: Type.String({ minLength: 1, maxLength: 400 }),
    requestId: Type.String({ maxLength: 80 }),
    retryable: Type.Boolean(),
    runId: Type.Union([Id, Type.Null()]),
  },
  { additionalProperties: false },
);

const TeamMarkSchema = Type.Object(
  {
    espnId: Type.String({ minLength: 1, maxLength: 24 }),
    abbr: Type.String({ maxLength: 12 }),
    logo: nul(Type.String({ maxLength: 240 })),
  },
  { additionalProperties: false },
);

const GatesSchema = Type.Object(
  {
    favoriteMin: Type.Optional(nul(Type.Number())),
    rerankMin: nul(Type.Number()),
    topK: nul(Type.Number()),
    verifyMin: Type.Number(),
  },
  { additionalProperties: false },
);

const QuotedAltSchema = Type.Object(
  {
    market: Type.Union([Type.Literal('moneyline'), Type.Literal('spread'), Type.Literal('total')]),
    side: Type.String({ maxLength: 120 }),
    book: Type.String({ maxLength: 80 }),
    americanPrice: Type.Number(),
    point: nul(Type.Number()),
  },
  { additionalProperties: false },
);

const ActionSchema = Type.Union([
  Type.Literal('take'),
  Type.Literal('lean'),
  Type.Literal('pass'),
  Type.Literal('no-call'),
  Type.Literal('no-line'),
  Type.Literal('dropped'),
]);

const ProbMethodSchema = Type.Union([
  Type.Literal('devig-2way'),
  Type.Literal('devig-3way'),
  Type.Literal('raw-onesided'),
  Type.Literal('unknown'),
]);

const StructuredRowSchema = Type.Object(
  {
    legacy: Type.Literal(false),
    id: Type.String({ minLength: 1, maxLength: 240 }),
    eventId: Type.String({ maxLength: 160 }),
    market: Type.Union([
      Type.Literal('moneyline'),
      Type.Literal('spread'),
      Type.Literal('total'),
      Type.Literal('prop'),
    ]),
    matchup: Type.String({ maxLength: 240 }),
    team: Type.String({ maxLength: 120 }),
    opponent: Type.String({ maxLength: 120 }),
    player: nul(Type.String({ maxLength: 120 })),
    side: nul(Type.String({ maxLength: 40 })),
    point: nul(Type.Number()),
    kickoff: Type.String({ maxLength: 40 }),
    kickoffLabel: Type.String({ maxLength: 80 }),
    book: nul(Type.String({ maxLength: 80 })),
    americanPrice: nul(Type.Number()),
    priceText: nul(Type.String({ maxLength: 20 })),
    implied: nul(Type.Number()),
    fairProb: Type.Optional(nul(Type.Number())),
    holdPct: Type.Optional(nul(Type.Number())),
    fairMethod: Type.Optional(nul(ProbMethodSchema)),
    action: ActionSchema,
    actionLabel: Type.String({ maxLength: 80 }),
    slip: Type.String({ maxLength: 400 }),
    comment: Type.String({ maxLength: 4000 }),
    relevance: nul(Type.Number()),
    verdict: nul(Type.Union([Type.Literal('supported'), Type.Literal('contradicted'), Type.Literal('unsupported')])),
    confidence: nul(Type.Number()),
    confidenceMeaning: Type.Union([Type.Literal('verification-confidence'), Type.Literal('not-recorded')]),
    eligibility: Type.String({ maxLength: 600 }),
    evidenceHash: nul(Type.String({ maxLength: 64 })),
    warning: nul(Type.String({ maxLength: 400 })),
    teamMark: Type.Optional(nul(TeamMarkSchema)),
    opponentMark: Type.Optional(nul(TeamMarkSchema)),
    probabilities: Type.Optional(
      Type.Object(
        {
          supported: Type.Optional(Type.Number()),
          contradicted: Type.Optional(Type.Number()),
          unsupported: Type.Optional(Type.Number()),
        },
        { additionalProperties: false },
      ),
    ),
    chosenProbability: Type.Optional(Type.Number()),
    providerConfidence: Type.Optional(Type.Number()),
    gates: Type.Optional(GatesSchema),
    dropReason: Type.Optional(Type.Union([Type.Literal('gate'), Type.Literal('cap')])),
    quoteAt: Type.Optional(Type.String({ maxLength: 40 })),
    quoteState: Type.Optional(Type.Union([Type.Literal('cached'), Type.Literal('live')])),
    quotedAlternatives: Type.Optional(Type.Array(QuotedAltSchema, { maxItems: 12 })),
    evidenceObservedAt: Type.Optional(Type.String({ maxLength: 40 })),
    evidenceCutoff: Type.Optional(Type.String({ maxLength: 40 })),
    provider: Type.Optional(Type.String({ maxLength: 120 })),
    providerModel: Type.Optional(Type.String({ maxLength: 120 })),
    promptVersion: Type.Optional(Type.String({ maxLength: 40 })),
    marketKey: Type.Optional(Type.String({ maxLength: 120 })),
    derivedFrom: Type.Optional(nul(Type.String({ maxLength: 40 }))),
  },
  { additionalProperties: false },
);

const LegacyRowSchema = Type.Object(
  {
    legacy: Type.Literal(true),
    id: Type.String({ minLength: 1, maxLength: 160 }),
    columns: Type.Array(Type.String({ maxLength: 40 }), { maxItems: 8 }),
    cells: Type.Array(Type.String({ maxLength: 4000 }), { maxItems: 8 }),
    team: Type.String({ maxLength: 160 }),
    dateText: nul(Type.String({ maxLength: 80 })),
    player: nul(Type.String({ maxLength: 120 })),
    lineText: nul(Type.String({ maxLength: 160 })),
    marketText: nul(Type.String({ maxLength: 80 })),
    decisionText: Type.String({ maxLength: 160 }),
    slipText: Type.String({ maxLength: 400 }),
    commentText: Type.String({ maxLength: 4000 }),
  },
  { additionalProperties: false },
);

const RowSchema = Type.Union([StructuredRowSchema, LegacyRowSchema]);

const TicketSchema = Type.Object(
  {
    legacy: Type.Boolean(),
    id: Type.String({ minLength: 1, maxLength: 160 }),
    summary: Type.String({ maxLength: 800 }),
    legs: Type.Array(
      Type.Object(
        {
          team: Type.String({ maxLength: 160 }),
          priceText: nul(Type.String({ maxLength: 20 })),
          book: nul(Type.String({ maxLength: 80 })),
          kickoff: nul(Type.String({ maxLength: 40 })),
          eventId: nul(Type.String({ maxLength: 160 })),
          decisionId: Type.Optional(nul(Type.String({ maxLength: 240 }))),
          phrase: Type.Optional(nul(Type.String({ maxLength: 120 }))),
          quoteAt: Type.Optional(nul(Type.String({ maxLength: 40 }))),
          teamMark: Type.Optional(nul(TeamMarkSchema)),
        },
        { additionalProperties: false },
      ),
      { maxItems: 6 },
    ),
    marketProduct: nul(Type.Number()),
    decimalProduct: nul(Type.Number()),
    fairProduct: Type.Optional(nul(Type.Number())),
    fairDecimal: Type.Optional(nul(Type.Number())),
    payoutVsFairPct: Type.Optional(nul(Type.Number())),
    assumptions: Type.Array(Type.String({ maxLength: 400 }), { maxItems: 8 }),
    comment: nul(Type.String({ maxLength: 800 })),
  },
  { additionalProperties: false },
);

const BoardSchema = Type.Object(
  {
    title: Type.String({ maxLength: 400 }),
    note: nul(Type.String({ maxLength: 4000 })),
    kind: Type.Union([Type.Literal('games'), Type.Literal('props')]),
    rows: Type.Array(RowSchema),
    tickets: Type.Array(TicketSchema),
    quoteAt: nul(Type.String({ maxLength: 40 })),
    quoteAge: nul(Type.String({ maxLength: 40 })),
    cached: nul(Type.Boolean()),
    sourceHealth: Type.Union([Type.Literal('not-recorded'), Type.Literal('recorded')]),
    booksAnswered: nul(Type.Array(Type.String({ maxLength: 40 }), { maxItems: 8 })),
    booksEmpty: Type.Optional(nul(Type.Array(Type.String({ maxLength: 40 }), { maxItems: 8 }))),
    booksUnsupported: Type.Optional(nul(Type.Array(Type.String({ maxLength: 40 }), { maxItems: 8 }))),
    booksFailed: Type.Optional(nul(Type.Array(Type.String({ maxLength: 40 }), { maxItems: 8 }))),
    sourceUsed: Type.Optional(nul(Type.String({ maxLength: 40 }))),
    coverageReason: Type.Optional(nul(Type.String({ maxLength: 400 }))),
    availability: Type.Optional(Type.Union([Type.Literal('ready'), Type.Literal('empty'), Type.Literal('failed')])),
  },
  { additionalProperties: false },
);

const LeagueSchema = Type.Object(
  {
    label: Type.String({ maxLength: 80 }),
    short: nul(Type.String({ maxLength: 20 })),
    games: BoardSchema,
    props: BoardSchema,
  },
  { additionalProperties: false },
);

const SportSchema = Type.Object(
  {
    label: Type.String({ maxLength: 40 }),
    leagues: Type.Array(LeagueSchema),
  },
  { additionalProperties: false },
);

const CountsSchema = Type.Object(
  {
    favorites: nul(Type.Integer({ minimum: 0 })),
    take: nul(Type.Integer({ minimum: 0 })),
    lean: nul(Type.Integer({ minimum: 0 })),
    pass: nul(Type.Integer({ minimum: 0 })),
    noCall: nul(Type.Integer({ minimum: 0 })),
    tickets: nul(Type.Integer({ minimum: 0 })),
    legacy: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const SlateSchema = Type.Object(
  {
    runId: Id,
    revision: Type.Integer({ minimum: 0 }),
    savedAt: Type.String({ maxLength: 40 }),
    status: RunStatusSchema,
    model: nul(Type.String({ maxLength: 40 })),
    modelLabel: nul(Type.String({ maxLength: 40 })),
    oddsSource: nul(Type.String({ maxLength: 40 })),
    oddsSourceLabel: nul(Type.String({ maxLength: 120 })),
    oddsDay: nul(Type.String({ maxLength: 40 })),
    oddsAt: nul(Type.String({ maxLength: 40 })),
    oddsDayFromSavedAt: Type.Optional(Type.Boolean()),
    provenance: Type.Union([Type.Literal('structured'), Type.Literal('legacy'), Type.Literal('mixed')]),
    sports: Type.Array(SportSchema),
    counts: CountsSchema,
    warnings: Type.Array(Type.String({ maxLength: 400 })),
    weather: Type.Optional(WeatherBlockSchema),
  },
  { additionalProperties: false },
);

export const RunSummarySchema = Type.Object(
  {
    id: Id,
    alias: nul(Type.String({ maxLength: 80 })),
    immutable: Type.Boolean(),
    status: RunStatusSchema,
    mode: nul(Type.String({ maxLength: 40 })),
    model: nul(Type.String({ maxLength: 40 })),
    modelLabel: nul(Type.String({ maxLength: 40 })),
    source: nul(Type.String({ maxLength: 40 })),
    sourceLabel: nul(Type.String({ maxLength: 120 })),
    scopeLabel: Type.String({ maxLength: 160 }),
    savedAt: nul(Type.String({ maxLength: 40 })),
    startedAt: nul(Type.String({ maxLength: 40 })),
    finishedAt: nul(Type.String({ maxLength: 40 })),
    oddsDay: nul(Type.String({ maxLength: 40 })),
    quoteAt: nul(Type.String({ maxLength: 40 })),
    quoteAge: nul(Type.String({ maxLength: 40 })),
    warnings: Type.Integer({ minimum: 0 }),
    usageKnown: Type.Boolean(),
    inputTokens: nul(Type.Integer({ minimum: 0 })),
    outputTokens: nul(Type.Integer({ minimum: 0 })),
    actorUserId: Type.Optional(nul(Type.String({ minLength: 1, maxLength: 80 }))),
    actorName: Type.Optional(nul(Type.String({ maxLength: 80 }))),
    actorHasAvatar: Type.Optional(Type.Boolean()),
    actorAvatarRevision: Type.Optional(nul(Type.String({ minLength: 1, maxLength: 40 }))),
    counts: Type.Optional(CountsSchema),
    scope: Type.Optional(Type.Array(Type.String({ maxLength: 120 }), { maxItems: 24 })),
    weather: Type.Optional(WeatherSummarySchema),
    invalid: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const RunListSchema = Type.Object(
  {
    runs: Type.Array(RunSummarySchema),
    nextCursor: nul(Type.String({ maxLength: 240 })),
  },
  { additionalProperties: false },
);

export const AcceptedRunSchema = Type.Object(
  {
    runId: Id,
    status: RunStatusSchema,
    eventsUrl: Type.String({ maxLength: 160 }),
    slateUrl: Type.String({ maxLength: 160 }),
  },
  { additionalProperties: false },
);

const LeagueInfoSchema = Type.Object(
  {
    label: Type.String({ maxLength: 80 }),
    short: nul(Type.String({ maxLength: 20 })),
    props: Type.Boolean(),
    fanduelOnly: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const CapabilitiesSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    serverTime: Type.String({ maxLength: 40 }),
    models: Type.Array(
      Type.Object(
        {
          id: Type.Union([Type.Literal('jev'), Type.Literal('tail-jev')]),
          label: Type.String({ maxLength: 40 }),
          configured: Type.Boolean(),
          missing: Type.Array(Type.String({ maxLength: 40 })),
        },
        { additionalProperties: false },
      ),
    ),
    sources: Type.Array(
      Type.Object(
        {
          id: SourceSchema,
          label: Type.String({ maxLength: 80 }),
          live: Type.Boolean(),
        },
        { additionalProperties: false },
      ),
    ),
    sports: Type.Array(
      Type.Object(
        {
          label: Type.String({ maxLength: 40 }),
          leagues: Type.Array(LeagueInfoSchema),
        },
        { additionalProperties: false },
      ),
    ),
    actions: Type.Array(Type.String({ maxLength: 40 })),
    activeRunId: nul(Id),
    latestRunId: nul(Id),
    csrfToken: Type.String({ minLength: 16, maxLength: 128 }),
    accountEmail: nul(Type.String({ maxLength: 254 })),
    authRequired: Type.Boolean(),
    user: nul(AuthMeSchema),
    submissionTtlMs: Type.Integer({ minimum: 1 }),
    clockSkewMs: Type.Integer({ minimum: 0 }),
    riskDefault: Type.Integer({ minimum: 0, maximum: 100 }),
    riskMax: Type.Integer({ minimum: 0, maximum: 100 }),
    curl: Type.Union([Type.Literal('present'), Type.Literal('missing')]),
    playwright: Type.Union([Type.Literal('present'), Type.Literal('missing')]),
    storage: Type.Union([Type.Literal('ready'), Type.Literal('unavailable')]),
    diagnostics: Type.Optional(
      Type.Object(
        {
          dataRootName: Type.String({ maxLength: 80 }),
          oddsCacheNewestAt: nul(Type.String({ maxLength: 40 })),
          espnCacheNewestAt: nul(Type.String({ maxLength: 40 })),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const SavedOddsSchema = Type.Object(
  {
    days: Type.Array(
      Type.Object(
        {
          day: Type.String({ maxLength: 10 }),
          source: Type.String({ maxLength: 40 }),
          sourceLabel: Type.String({ maxLength: 80 }),
          slates: Type.Array(
            Type.Object(
              {
                sport: Type.String({ maxLength: 80 }),
                games: Type.Integer({ minimum: 0 }),
                from: nul(Type.String({ maxLength: 40 })),
                to: nul(Type.String({ maxLength: 40 })),
              },
              { additionalProperties: false },
            ),
          ),
          props: Type.Integer({ minimum: 0 }),
          f1Note: Type.String({ maxLength: 240 }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

const CompareSideSchema = Type.Object(
  {
    id: Id,
    label: Type.String({ maxLength: 120 }),
    model: nul(Type.String({ maxLength: 40 })),
    oddsDay: nul(Type.String({ maxLength: 40 })),
    provenance: Type.Union([Type.Literal('structured'), Type.Literal('legacy'), Type.Literal('mixed')]),
    sport: nul(Type.String({ maxLength: 80 })),
    league: nul(Type.String({ maxLength: 80 })),
  },
  { additionalProperties: false },
);

export const CompareSchema = Type.Object(
  {
    left: CompareSideSchema,
    right: CompareSideSchema,
    inputMismatch: Type.Array(Type.String({ maxLength: 300 })),
    agreement: Type.Object(
      {
        comparable: Type.Integer({ minimum: 0 }),
        agreed: Type.Integer({ minimum: 0 }),
        rate: nul(Type.Number()),
        reason: nul(Type.String({ maxLength: 300 })),
      },
      { additionalProperties: false },
    ),
    rows: Type.Array(
      Type.Object(
        {
          key: Type.String({ maxLength: 300 }),
          state: Type.Union([
            Type.Literal('comparable'),
            Type.Literal('different-line'),
            Type.Literal('different-evidence'),
            Type.Literal('one-missing'),
            Type.Literal('ambiguous'),
            Type.Literal('incomparable'),
          ]),
          note: Type.String({ maxLength: 400 }),
          // Optional on the wire: every server emits it (compare-rows derives it
          // from the same join as agreementOf), but an older cached response must
          // not fail the seal. The client treats a missing flag as not agreed.
          agreed: Type.Optional(Type.Boolean()),
          left: nul(
            Type.Object(
              {
                label: Type.String({ maxLength: 240 }),
                action: nul(Type.String({ maxLength: 40 })),
                priceText: nul(Type.String({ maxLength: 20 })),
                lineText: nul(Type.String({ maxLength: 80 })),
                confidence: nul(Type.Number()),
                sport: nul(Type.String({ maxLength: 80 })),
                league: nul(Type.String({ maxLength: 80 })),
              },
              { additionalProperties: false },
            ),
          ),
          right: nul(
            Type.Object(
              {
                label: Type.String({ maxLength: 240 }),
                action: nul(Type.String({ maxLength: 40 })),
                priceText: nul(Type.String({ maxLength: 20 })),
                lineText: nul(Type.String({ maxLength: 80 })),
                confidence: nul(Type.Number()),
                sport: nul(Type.String({ maxLength: 80 })),
                league: nul(Type.String({ maxLength: 80 })),
              },
              { additionalProperties: false },
            ),
          ),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const ProgressSchema = Type.Object(
  {
    runId: Id,
    sequence: Type.Integer({ minimum: 1 }),
    stage: Type.String({ maxLength: 40 }),
    message: Type.String({ maxLength: 400 }),
    sport: nul(Type.String({ maxLength: 40 })),
    league: nul(Type.String({ maxLength: 80 })),
    level: Type.Optional(Type.Union([Type.Literal('info'), Type.Literal('error')])),
    completed: nul(Type.Integer({ minimum: 0 })),
    total: nul(Type.Integer({ minimum: 0 })),
    at: Type.String({ maxLength: 40 }),
    revision: Type.Integer({ minimum: 0 }),
    terminal: Type.Boolean(),
  },
  { additionalProperties: false },
);
export const HealthSchema = Type.Object(
  {
    ok: Type.Boolean(),
    storage: Type.Union([Type.Literal('ready'), Type.Literal('unavailable')]),
    schemaVersion: Type.Literal(1),
    curl: Type.Union([Type.Literal('present'), Type.Literal('missing')]),
  },
  { additionalProperties: false },
);

const SlipBookSchema = Type.Union([
  Type.Literal('draftkings'),
  Type.Literal('hardrock'),
  Type.Literal('betmgm'),
  Type.Literal('fanduel'),
  Type.Literal('manual'),
]);

const MarketKindSchema = Type.Union([
  Type.Literal('moneyline'),
  Type.Literal('spread'),
  Type.Literal('total'),
  Type.Literal('prop'),
  Type.Literal('other'),
]);

const LegStatusSchema = Type.Union([Type.Literal('resolved'), Type.Literal('needs-edit'), Type.Literal('expired')]);

const SlipIdSchema = Type.String({ pattern: '^slip_[a-f0-9]{16}$', minLength: 21, maxLength: 21 });
const LegIdSchema = Type.String({ minLength: 4, maxLength: 40, pattern: '^[a-z][a-z0-9_]{3,39}$' });

const BestPriceSchema = Type.Object(
  {
    american: Type.Number(),
    book: Type.String({ minLength: 1, maxLength: 40 }),
  },
  { additionalProperties: false },
);

const ResolvedLegSchema = Type.Object(
  {
    legId: LegIdSchema,
    selectionRef: nul(Type.String({ maxLength: 80 })),
    sport: nul(Type.String({ maxLength: 40 })),
    league: nul(Type.String({ maxLength: 40 })),
    oddsKey: nul(Type.String({ maxLength: 80 })),
    eventId: nul(Type.String({ maxLength: 80 })),
    matchup: Type.String({ maxLength: 240 }),
    homeTeam: nul(Type.String({ maxLength: 120 })),
    awayTeam: nul(Type.String({ maxLength: 120 })),
    kickoff: nul(Type.String({ maxLength: 40 })),
    kickoffLabel: nul(Type.String({ maxLength: 80 })),
    market: MarketKindSchema,
    statKey: nul(Type.String({ maxLength: 80 })),
    selectionLabel: Type.String({ maxLength: 200 }),
    team: nul(Type.String({ maxLength: 120 })),
    player: nul(Type.String({ maxLength: 120 })),
    side: nul(Type.String({ maxLength: 40 })),
    point: nul(Type.Number()),
    sharedAmericanPrice: nul(Type.Number()),
    liveAmericanPrice: nul(Type.Number()),
    effectiveAmericanPrice: nul(Type.Number()),
    effectiveBook: nul(Type.String({ maxLength: 40 })),
    bestPrice: nul(BestPriceSchema),
    rawImpliedProb: nul(Type.Number()),
    fairWinProb: nul(Type.Number()),
    probMethod: ProbMethodSchema,
    status: LegStatusSchema,
    note: nul(Type.String({ maxLength: 400 })),
    /** The posted prices of every selection in this market, so an edited price can still devig. */
    sides: Type.Optional(
      Type.Array(
        Type.Object({
          label: Type.String({ maxLength: 200 }),
          american: Type.Number(),
        }),
        { maxItems: 12 },
      ),
    ),
  },
  { additionalProperties: false },
);

const BulletSchema = Type.Object(
  {
    tone: Type.Union([Type.Literal('positive'), Type.Literal('neutral'), Type.Literal('negative')]),
    label: Type.String({ maxLength: 40 }),
    text: Type.String({ maxLength: 400 }),
  },
  { additionalProperties: false },
);

const GradeSchema = Type.Union([
  Type.Literal('take'),
  Type.Literal('lean'),
  Type.Literal('pass'),
  Type.Literal('fade'),
  Type.Literal('no-call'),
]);

const VerdictSchema = Type.Union([
  Type.Literal('supported'),
  Type.Literal('contradicted'),
  Type.Literal('unsupported'),
]);

const StrengthSchema = Type.Union([
  Type.Literal('none'),
  Type.Literal('weak'),
  Type.Literal('moderate'),
  Type.Literal('strong'),
  Type.Literal('conclusive'),
]);

const AnalyzedLegSchema = Type.Composite([
  ResolvedLegSchema,
  Type.Object(
    {
      grade: GradeSchema,
      gradeLabel: Type.String({ maxLength: 40 }),
      headline: Type.String({ maxLength: 400 }),
      bullets: Type.Array(BulletSchema, { maxItems: 6 }),
      verdict: nul(VerdictSchema),
      confidence: nul(Type.Number()),
      probabilities: nul(
        Type.Object(
          {
            supported: Type.Number(),
            contradicted: Type.Number(),
            unsupported: Type.Number(),
          },
          { additionalProperties: false },
        ),
      ),
      evidenceStrength: nul(StrengthSchema),
      rawEvidenceBrief: nul(Type.String({ maxLength: 4000 })),
    },
    { additionalProperties: false },
  ),
]);

const SameGameSchema = Type.Object(
  {
    matchup: Type.String({ maxLength: 240 }),
    legIds: Type.Array(LegIdSchema, { maxItems: 12 }),
    relation: Type.Union([
      Type.Literal('correlated_boost'),
      Type.Literal('independent'),
      Type.Literal('conflicting_legs'),
      Type.Literal('unchecked'),
    ]),
    note: Type.String({ maxLength: 400 }),
  },
  { additionalProperties: false },
);

const ParlaySummarySchema = Type.Object(
  {
    legCount: Type.Integer({ minimum: 0, maximum: 20 }),
    activeLegCount: Type.Integer({ minimum: 0, maximum: 20 }),
    sharedParlayAmerican: nul(Type.Number()),
    calculatedAmerican: nul(Type.Number()),
    calculatedDecimal: nul(Type.Number()),
    rawCombinedImpliedProb: nul(Type.Number()),
    fairCombinedWinProb: nul(Type.Number()),
    oneInN: nul(Type.Number()),
    estimatedHoldPct: nul(Type.Number()),
    tenPayout: nul(Type.Number()),
    hundredPayout: nul(Type.Number()),
    sameGameGroups: Type.Array(SameGameSchema, { maxItems: 10 }),
    overallRating: Type.Union([
      Type.Literal('strong'),
      Type.Literal('mixed'),
      Type.Literal('longshot'),
      Type.Literal('conflicting'),
    ]),
    overallHeadline: Type.String({ maxLength: 400 }),
    weakestLegId: nul(LegIdSchema),
    dropWeakestPreview: nul(
      Type.Object(
        {
          legLabel: Type.String({ maxLength: 200 }),
          newFairWinProb: Type.Number(),
          newAmericanPrice: Type.Number(),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const ParlaySlipSchema = Type.Object(
  {
    slipId: SlipIdSchema,
    book: SlipBookSchema,
    bookLabel: Type.String({ maxLength: 40 }),
    sourceUrl: nul(Type.String({ maxLength: 2000 })),
    createdAt: Type.String({ maxLength: 40 }),
    updatedAt: Type.String({ maxLength: 40 }),
    sharedParlayAmerican: nul(Type.Number()),
    legs: Type.Array(ResolvedLegSchema, { maxItems: 20 }),
    summary: ParlaySummarySchema,
    notice: nul(Type.String({ maxLength: 400 })),
  },
  { additionalProperties: false },
);

export const ParlayAnalysisSchema = Type.Object(
  {
    slipId: SlipIdSchema,
    model: Type.Union([Type.Literal('jev'), Type.Literal('tail-jev')]),
    modelLabel: Type.String({ maxLength: 40 }),
    analyzedAt: Type.String({ maxLength: 40 }),
    legs: Type.Array(AnalyzedLegSchema, { maxItems: 20 }),
    summary: ParlaySummarySchema,
    inputTokens: nul(Type.Integer({ minimum: 0 })),
    outputTokens: nul(Type.Integer({ minimum: 0 })),
    notice: nul(Type.String({ maxLength: 400 })),
  },
  { additionalProperties: false },
);

export const ParlayRecordSchema = Type.Object(
  {
    slip: ParlaySlipSchema,
    analysis: nul(ParlayAnalysisSchema),
  },
  { additionalProperties: false },
);

export const ParlayListSchema = Type.Object(
  {
    slips: Type.Array(
      Type.Object(
        {
          slipId: SlipIdSchema,
          book: SlipBookSchema,
          bookLabel: Type.String({ maxLength: 40 }),
          legCount: Type.Integer({ minimum: 0, maximum: 20 }),
          pricedCount: Type.Integer({ minimum: 0, maximum: 20 }),
          createdAt: Type.String({ maxLength: 40 }),
          updatedAt: Type.String({ maxLength: 40 }),
          analyzed: Type.Boolean(),
          headline: Type.String({ maxLength: 400 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 100 },
    ),
  },
  { additionalProperties: false },
);

export const ResolveSlipRequestSchema = Type.Object(
  {
    text: Type.String({ minLength: 8, maxLength: 4000 }),
  },
  { additionalProperties: false },
);

const EditableLegSchema = Type.Object(
  {
    legId: Type.Optional(LegIdSchema),
    included: Type.Optional(Type.Boolean()),
    selectionLabel: Type.Optional(Type.String({ maxLength: 200 })),
    team: Type.Optional(nul(Type.String({ maxLength: 120 }))),
    player: Type.Optional(nul(Type.String({ maxLength: 120 }))),
    homeTeam: Type.Optional(nul(Type.String({ maxLength: 120 }))),
    awayTeam: Type.Optional(nul(Type.String({ maxLength: 120 }))),
    matchup: Type.Optional(Type.String({ maxLength: 240 })),
    market: Type.Optional(MarketKindSchema),
    side: Type.Optional(nul(Type.String({ maxLength: 40 }))),
    point: Type.Optional(nul(Type.Number())),
    americanPrice: Type.Optional(nul(Type.Number())),
    sport: Type.Optional(nul(Type.String({ maxLength: 40 }))),
    league: Type.Optional(nul(Type.String({ maxLength: 40 }))),
    kickoff: Type.Optional(nul(Type.String({ maxLength: 40 }))),
    statKey: Type.Optional(nul(Type.String({ maxLength: 80 }))),
  },
  { additionalProperties: false },
);

export const AnalyzeSlipRequestSchema = Type.Object(
  {
    slipId: SlipIdSchema,
    model: Type.Union([Type.Literal('jev'), Type.Literal('tail-jev')]),
    legs: Type.Optional(Type.Array(EditableLegSchema, { maxItems: 20 })),
  },
  { additionalProperties: false },
);

export type RunRequest = Static<typeof RunRequestSchema>;
export type ApiError = Static<typeof ApiErrorSchema>;
export type SlateDto = Static<typeof SlateSchema>;
export type RowDto = Static<typeof RowSchema>;
export type StructuredRowDto = Static<typeof StructuredRowSchema>;
export type LegacyRowDto = Static<typeof LegacyRowSchema>;
export type TicketDto = Static<typeof TicketSchema>;
export type BoardDto = Static<typeof BoardSchema>;
export type RunSummaryDto = Static<typeof RunSummarySchema>;
export type CapabilitiesDto = Static<typeof CapabilitiesSchema>;
export type SavedOddsDto = Static<typeof SavedOddsSchema>;
export type CompareDto = Static<typeof CompareSchema>;
export type ProgressDto = Static<typeof ProgressSchema>;
export type RunStatus = Static<typeof RunStatusSchema>;
export type ResolvedLegDto = Static<typeof ResolvedLegSchema>;
export type AnalyzedLegDto = Static<typeof AnalyzedLegSchema>;
export type ParlaySummaryDto = Static<typeof ParlaySummarySchema>;
export type ParlaySlipDto = Static<typeof ParlaySlipSchema>;
export type ParlayAnalysisDto = Static<typeof ParlayAnalysisSchema>;
export type ParlayRecordDto = Static<typeof ParlayRecordSchema>;
export type ParlayListDto = Static<typeof ParlayListSchema>;
export type ResolveSlipRequest = Static<typeof ResolveSlipRequestSchema>;
export type AnalyzeSlipRequest = Static<typeof AnalyzeSlipRequestSchema>;
