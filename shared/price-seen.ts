// Browser DTO for the optional price-history fields on a decision row.
import { Type } from '@sinclair/typebox';

export const PricePointSchema = Type.Object(
  {
    at: Type.String({ maxLength: 40 }),
    americanPrice: Type.Number(),
    point: Type.Union([Type.Number(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const FirstSeenSchema = Type.Object(
  {
    americanPrice: Type.Number(),
    point: Type.Union([Type.Number(), Type.Null()]),
    at: Type.String({ maxLength: 40 }),
  },
  { additionalProperties: false },
);
