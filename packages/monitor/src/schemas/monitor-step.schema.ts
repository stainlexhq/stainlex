import type { SchemaObject } from 'ajv';

import { maxCheckSteps } from '../constants/monitor-defaults.constant.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import {
  forbid,
  monitorAssertionSchema,
  operatorIn,
  valuedOperators,
  valuelessOperators,
} from './monitor-assertion.schema.js';
import { monitorExtractionSchema } from './monitor-extraction.schema.js';

/** A map of strings, as headers, query and form bodies are. */
export const stringMapSchema: SchemaObject = {
  type: 'object',
  additionalProperties: { type: 'string' },
};

/** A check's `name`, and the check a `use` step names (appendix A.1): lower case letters, digits and `-`. */
export const checkNamePattern = '^[a-z0-9][a-z0-9-]*$';

/** A step's timeout in milliseconds (appendix A.1 and A.2): 1 to 120000. */
export const timeoutMsSchema: SchemaObject = { type: 'integer', minimum: 1, maximum: 120000 };

/** The request methods (appendix A.2). */
const requestMethods: readonly string[] = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
];

/** Exactly one of the named keys is present. */
const exactlyOneOf = (keys: readonly string[]): SchemaObject[] =>
  keys.map((key: string) => ({ required: [key] }));

/** The body keys of a request, of which at most one may be present. */
const bodyKeys: readonly string[] = ['json', 'form', 'multipart', 'text'];

/** The schema of one multipart part (appendix A.2): `name` and `value` are required. */
const multipartPartSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'value'],
  properties: {
    name: { type: 'string', minLength: 1 },
    value: { type: 'string' },
    fileName: { type: 'string' },
    contentType: { type: 'string' },
  },
};

/** The schema of a raw request (appendix A.2): one of `url`, `path`; at most one body. */
const monitorRequestSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['method'],
  properties: {
    method: { enum: requestMethods },
    url: { type: 'string', minLength: 1 },
    path: { type: 'string', minLength: 1 },
    headers: stringMapSchema,
    basicAuth: {
      type: 'object',
      additionalProperties: false,
      required: ['username', 'password'],
      properties: { username: { type: 'string' }, password: { type: 'string' } },
    },
    query: stringMapSchema,
    json: {},
    form: stringMapSchema,
    multipart: { type: 'array', items: multipartPartSchema },
    text: { type: 'string' },
  },
  oneOf: exactlyOneOf(['url', 'path']),
  allOf: [
    {
      oneOf: [{ not: { anyOf: exactlyOneOf(bodyKeys) } }, ...exactlyOneOf(bodyKeys)],
    },
  ],
};

/** The keys a `use` step may carry: it runs another check's steps, so it asserts, extracts and scripts nothing. */
const useStepKeys: readonly string[] = ['use', 'variables', 'name', 'note'];

/** The keys a condition block may carry (M17 appendix §A.5): its steps hold the requests. */
const blockStepKeys: readonly string[] = ['if', 'steps', 'name', 'note'];

/** The keys an `unconverted` step may carry (M17 appendix §A.5): it runs nothing. */
const unconvertedStepKeys: readonly string[] = ['unconverted', 'name', 'note'];

/**
 * The step kinds a block may hold: every kind but another `if` (M17 design 2 §8.3, Runscope's rule), an `unconverted`
 * marker included.
 */
const innerStepKinds: readonly string[] = ['request', 'call', 'pause', 'use', 'unconverted'];

/** The fields every importer marker shares (M17 appendix §A.5): plain text, never the source's JSON. */
const markerProperties: Record<string, SchemaObject> = {
  from: { enum: Object.values(ImportSource) },
  sourcePath: { type: 'string' },
  reason: { type: 'string' },
  action: { type: 'string' },
};

/** An importer marker with its kind field, `stepType` on a step and `field` on a check (M17 appendix §A.5). */
export const markerSchema = (kindKey: 'stepType' | 'field'): SchemaObject => ({
  type: 'object',
  additionalProperties: false,
  required: ['from', kindKey, 'sourcePath', 'reason', 'action'],
  properties: { ...markerProperties, [kindKey]: { type: 'string', minLength: 1 } },
});

/**
 * The `if` of a condition block (M17 appendix §A.5): `left` and `is`, and `right` absent exactly for the operators
 * an assertion takes no `value` for.
 */
const monitorConditionSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['left', 'is'],
  properties: {
    left: { type: 'string' },
    is: { enum: Object.values(ComparisonOperator) },
    right: { type: ['string', 'number', 'boolean', 'null'] },
  },
  allOf: [
    { if: operatorIn(valuelessOperators), then: forbid(['right']) },
    { if: operatorIn(valuedOperators), then: { type: 'object', required: ['right'] } },
  ],
};

/** The properties every step kind but the block shares. */
const stepProperties: Record<string, SchemaObject> = {
  name: { type: 'string' },
  note: { type: 'string' },
  request: monitorRequestSchema,
  call: { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)*$' },
  with: { type: 'object' },
  pause: { type: 'string', pattern: '^(?:[1-9]\\d?|1[0-7]\\d|180)s$' },
  use: { type: 'string', pattern: checkNamePattern },
  variables: stringMapSchema,
  timeoutMs: timeoutMsSchema,
  assert: { type: 'array', items: monitorAssertionSchema },
  extract: { type: 'array', items: monitorExtractionSchema },
  scripts: {
    type: 'object',
    additionalProperties: false,
    properties: { before: { type: 'string' }, after: { type: 'string' } },
  },
  unconverted: markerSchema('stepType'),
};

/** A step of one of the given kinds, with the rules of a `use` step and of an `unconverted` one. */
const stepOfKinds = (
  properties: Record<string, SchemaObject>,
  kinds: readonly string[],
): SchemaObject => ({
  type: 'object',
  additionalProperties: false,
  properties,
  oneOf: exactlyOneOf(kinds),
  if: { required: ['use'] },
  then: { propertyNames: { enum: useStepKeys } },
  dependencies: { variables: ['use'] },
  allOf: [onlyKeysWith('unconverted', unconvertedStepKeys)],
});

/** When `key` is present, the step carries only `keys`. */
function onlyKeysWith(key: string, keys: readonly string[]): SchemaObject {
  return { if: { required: [key] }, then: { propertyNames: { enum: keys } } };
}

/** A step inside a condition block: any kind but `if`, which its `additionalProperties` refuses. */
const innerStepSchema: SchemaObject = stepOfKinds(stepProperties, innerStepKinds);

/**
 * The schema of one step (appendix A.2): exactly one of `request`, `call`, `pause`, `use` and `if`. `pause` is 1s to
 * 180s. `use` names another check whose steps run in its place (2026-12-12); it takes only `variables`, `name` and
 * `note`, and `variables` is refused on any other step (`dependencies`, draft-07's form of `dependentRequired`). `if`
 * is a condition block (M17 appendix §A.5): it takes only `steps` (1 to 100, no `if` among them), `name` and `note`.
 * `unconverted` is an importer marker (M17 design 2 §8.6): it takes only `name` and `note`, and never runs.
 */
export const monitorStepSchema: SchemaObject = {
  ...stepOfKinds(
    {
      ...stepProperties,
      if: monitorConditionSchema,
      steps: { type: 'array', minItems: 1, maxItems: maxCheckSteps, items: innerStepSchema },
    },
    [...innerStepKinds, 'if'],
  ),
  allOf: [
    onlyKeysWith('unconverted', unconvertedStepKeys),
    {
      if: { required: ['if'] },
      then: { required: ['steps'], propertyNames: { enum: blockStepKeys } },
    },
  ],
  dependencies: { variables: ['use'], steps: ['if'] },
};
