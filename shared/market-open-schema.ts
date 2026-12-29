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
