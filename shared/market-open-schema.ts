import { type TSchema, Type } from '@sinclair/typebox';

const nul = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

/** DraftKings open and current line on a slate row. Display only. */
export const MarketOpenSchema = Type.Object(
  {
    provider: Type.Literal('DraftKings'),
    market: Type.Union([Type.Literal('moneyline'), Type.Literal('spread'), Type.Literal('total')]),
    openPrice: nul(Type.Number()),
    openPoint: nul(Type.Number()),
    currentPrice: nul(Type.Number()),
    currentPoint: nul(Type.Number()),
    observedAt: Type.String({ maxLength: 40 }),
  },
  { additionalProperties: false },
);

const OfficialSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 120 }),
    position: nul(Type.String({ maxLength: 80 })),
  },
  { additionalProperties: false },
);

/** Posted officials from the same ESPN summary. Display only. An empty crew is omitted. */
export const OfficialsSchema = Type.Array(OfficialSchema, { maxItems: 12 });
