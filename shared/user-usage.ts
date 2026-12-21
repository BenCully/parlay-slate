import { type Static, type TSchema, Type } from '@sinclair/typebox';

const nul = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const count = Type.Integer({ minimum: 0 });
const Day = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 });
const RunId = Type.String({ minLength: 8, maxLength: 80, pattern: '^[a-z][a-z0-9_]{7,79}$' });

const UsageSliceSchema = Type.Object(
  {
    label: Type.String({ minLength: 1, maxLength: 80 }),
    runs: count,
  },
  { additionalProperties: false },
);

const UsageDaySchema = Type.Object(
  {
    day: Day,
    runs: count,
    inputTokens: count,
  },
  { additionalProperties: false },
);

const UsageRunSchema = Type.Object(
  {
    id: RunId,
    at: nul(Type.String({ maxLength: 40 })),
    status: Type.String({ minLength: 1, maxLength: 40 }),
    modelLabel: nul(Type.String({ maxLength: 40 })),
    sourceLabel: nul(Type.String({ maxLength: 120 })),
    scopeLabel: Type.String({ maxLength: 160 }),
    inputTokens: nul(count),
    outputTokens: nul(count),
  },
  { additionalProperties: false },
);

export const UserUsageAccountSchema = Type.Object(
  {
    userId: nul(Type.String({ minLength: 1, maxLength: 80 })),
    displayName: nul(Type.String({ maxLength: 80 })),
    email: nul(Type.String({ maxLength: 254 })),
    accountStatus: Type.Union([
      Type.Literal('active'),
      Type.Literal('pending'),
      Type.Literal('disabled'),
      Type.Literal('unknown'),
      Type.Literal('unrecorded'),
    ]),
    hasAvatar: Type.Boolean(),
    avatarRevision: nul(Type.String({ minLength: 1, maxLength: 40 })),
    memberSince: nul(Type.String({ maxLength: 40 })),
    lastLoginAt: nul(Type.String({ maxLength: 40 })),
    signIns: count,
    runs: count,
    succeeded: count,
    partial: count,
    failed: count,
    other: count,
    inputTokens: count,
    outputTokens: count,
    firstRunAt: nul(Type.String({ maxLength: 40 })),
    lastRunAt: nul(Type.String({ maxLength: 40 })),
    models: Type.Array(UsageSliceSchema, { maxItems: 6 }),
    sports: Type.Array(UsageSliceSchema, { maxItems: 8 }),
    days: Type.Array(UsageDaySchema, { maxItems: 21 }),
    recent: Type.Array(UsageRunSchema, { maxItems: 8 }),
  },
  { additionalProperties: false },
);

export const UserUsageSchema = Type.Object(
  {
    generatedAt: Type.String({ maxLength: 40 }),
    range: Type.Union([Type.Literal('all'), Type.Literal('7'), Type.Literal('30'), Type.Literal('90')]),
    accountsConfigured: Type.Boolean(),
    omittedAccounts: count,
    failedSignIns: count,
    totals: Type.Object(
      {
        accounts: count,
        activeAccounts: count,
        runs: count,
        attributedRuns: count,
        unattributedRuns: count,
        inputTokens: count,
        outputTokens: count,
        runsWithUsage: count,
        signIns: count,
      },
      { additionalProperties: false },
    ),
    users: Type.Array(UserUsageAccountSchema, { maxItems: 100 }),
    unattributed: nul(UserUsageAccountSchema),
  },
  { additionalProperties: false },
);

export type UserUsageDto = Static<typeof UserUsageSchema>;
export type UserUsageAccountDto = Static<typeof UserUsageAccountSchema>;
