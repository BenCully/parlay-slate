import { Value } from '@sinclair/typebox/value';
import type { Static, TSchema } from '@sinclair/typebox';

/** Reject a response that gained a field the contract does not list. */
export function seal<T extends TSchema>(schema: T, value: unknown, label: string): Static<T> {
  if (!Value.Check(schema, value)) {
    const paths = [...Value.Errors(schema, value)].slice(0, 6).map((error) => error.path || '/');
    const failure = new Error(`${label} failed the response contract (${paths.join(', ')})`);
    failure.name = 'ContractError';
    throw failure;
  }
  return value;
}
