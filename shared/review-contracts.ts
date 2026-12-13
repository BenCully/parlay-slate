import { Type, type Static } from '@sinclair/typebox';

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
]);

export const PostmortemCritiqueSchema = Type.Object({
  summary: Type.String({ maxLength: 600 }),
  key_misses: Type.Array(Type.Object({
    legId: Type.String({ maxLength: 80 }),
    why: Type.String({ maxLength: 400 }),
    signal_missed: Type.String({ maxLength: 200 }),
    category: MissCategory,
  }, { additionalProperties: false }), { maxItems: 8 }),
  what_worked: Type.Array(Type.Object({
    legId: Type.Union([Type.String({ maxLength: 80 }), Type.Null()]),
    note: Type.String({ maxLength: 400 }),
  }, { additionalProperties: false }), { maxItems: 6 }),
  concrete_adjustments: Type.Array(Type.Object({
    title: Type.String({ maxLength: 160 }),
    detail: Type.String({ maxLength: 600 }),
    target_area: TargetArea,
    scope: Type.Object({
      sport: Type.Optional(Type.String({ maxLength: 40 })),
      league: Type.Optional(Type.String({ maxLength: 40 })),
      market: Type.Optional(Type.String({ maxLength: 40 })),
      impliedMin: Type.Optional(Type.Number()),
      impliedMax: Type.Optional(Type.Number()),
    }, { additionalProperties: false }),
    expected_effect: Type.String({ maxLength: 400 }),
    testable_rule: Type.Union([Type.String({ maxLength: 400 }), Type.Null()]),
  }, { additionalProperties: false }), { maxItems: 5 }),
  prompt_or_filter_diff_suggestion: Type.Union([Type.String({ maxLength: 2000 }), Type.Null()]),
  variance_vs_process: Type.Union([
    Type.Literal('mostly-variance'),
    Type.Literal('mixed'),
    Type.Literal('mostly-process'),
  ]),
  confidence_note: Type.String({ maxLength: 600 }),
}, { additionalProperties: false });

export type PostmortemCritique = Static<typeof PostmortemCritiqueSchema>;
