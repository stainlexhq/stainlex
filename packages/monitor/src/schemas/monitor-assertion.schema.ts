import type { SchemaObject } from 'ajv';

import { AssertionSource } from '../enums/assertion-source.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';

/** The operators that take no `value` (appendix A.3). */
export const valuelessOperators: readonly ComparisonOperator[] = [
  ComparisonOperator.empty,
  ComparisonOperator.notEmpty,
  ComparisonOperator.isNull,
  ComparisonOperator.isNumber,
];

/** The operators that need a `value`: every other one. */
export const valuedOperators: readonly ComparisonOperator[] = Object.values(
  ComparisonOperator,
).filter((operator: ComparisonOperator) => !valuelessOperators.includes(operator));

/** An `if` that holds when `is` is present and one of `operators`. */
export const operatorIn = (operators: readonly ComparisonOperator[]): SchemaObject => ({
  type: 'object',
  required: ['is'],
  properties: { is: { enum: operators } },
});

/** A `then` that refuses the named keys, each at its own path. */
export const forbid = (keys: readonly string[]): SchemaObject => ({
  type: 'object',
  properties: Object.fromEntries(keys.map((key: string) => [key, false])),
});

/**
 * The schema of one assertion (appendix A.3): `matchesSchema` alone, or `source` with `is`; `path` required for
 * source `json` and forbidden otherwise, `name` likewise for `header`, and `value` absent exactly for the valueless operators.
 */
export const monitorAssertionSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    matchesSchema: { const: true },
    source: { enum: Object.values(AssertionSource) },
    path: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1 },
    is: { enum: Object.values(ComparisonOperator) },
    value: { type: ['string', 'number', 'boolean', 'null'] },
  },
  allOf: [
    {
      if: { type: 'object', required: ['matchesSchema'] },
      then: forbid(['source', 'path', 'name', 'is', 'value']),
      else: { type: 'object', required: ['source', 'is'] },
    },
    {
      if: {
        type: 'object',
        required: ['source'],
        properties: { source: { const: AssertionSource.json } },
      },
      then: { type: 'object', required: ['path'] },
      else: forbid(['path']),
    },
    {
      if: {
        type: 'object',
        required: ['source'],
        properties: { source: { const: AssertionSource.header } },
      },
      then: { type: 'object', required: ['name'] },
      else: forbid(['name']),
    },
    { if: operatorIn(valuelessOperators), then: forbid(['value']) },
    { if: operatorIn(valuedOperators), then: { type: 'object', required: ['value'] } },
  ],
};
