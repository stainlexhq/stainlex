import type { SchemaObject } from 'ajv';

import { CallMode } from '../enums/call-mode.enum.js';
import { ErrorKind } from '../enums/error-kind.enum.js';
import { FileSource } from '../enums/file-source.enum.js';
import { GapKind } from '../enums/gap-kind.enum.js';
import { RequestOrder } from '../enums/request-order.enum.js';
import { ResponseEnd } from '../enums/response-end.enum.js';
import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import { scenarioIdPattern } from '../constants/scenario-patterns.constant.js';
import {
  anyJson,
  byteCount,
  closedObject,
  forbidden,
  index,
  isTrue,
  jsonMap,
  milliseconds,
  positiveCount,
  statusCode,
  text,
} from './scenario-primitives.schema.js';
import { scriptedRouteSchema, webSocketStepSchema } from './scripted-route.schema.js';
import { webhookSigningSchema } from './webhook-signing.schema.js';

/**
 * Builds the `if`/`then`/`else` pair that makes `key` required exactly when `mode` is `modeValue`.
 *
 * @param modeValue - the call mode that needs the key.
 * @param key - the key it needs.
 * @returns the conditional schema.
 */
function requiredExactlyForMode(modeValue: CallMode, key: string): SchemaObject {
  return {
    if: { properties: { mode: { const: modeValue } } },
    then: { required: [key] },
    else: { properties: { [key]: forbidden } },
  };
}

/** The checks a value matcher may make, but `sameAs`. */
const valueChecks: Record<string, SchemaObject> = {
  equals: text,
  present: isTrue,
  absent: isTrue,
  pattern: text,
};

const valueMatcherSchema: SchemaObject = {
  ...closedObject({ ...valueChecks, sameAs: index }),
  minProperties: 1,
  maxProperties: 1,
};

/** The matcher of an error message or a result text: `sameAs` names a recorded request, which has neither. */
const messageMatcherSchema: SchemaObject = {
  ...closedObject({ ...valueChecks, sameAs: forbidden }),
  minProperties: 1,
  maxProperties: 1,
};

/** Header matchers are keyed by lower-case name. */
const headerMatchersSchema: SchemaObject = {
  type: 'object',
  propertyNames: { pattern: '^[^A-Z]*$' },
  additionalProperties: valueMatcherSchema,
};

/** A part's file name or content type: a value matcher without `sameAs`, which names no part. */
const partMatcherSchema: SchemaObject = {
  ...closedObject({ equals: text, present: isTrue, absent: isTrue, pattern: text }),
  minProperties: 1,
  maxProperties: 1,
};

const expectedBytesSchema = closedObject({ byteCycleSize: byteCount }, ['byteCycleSize']);

const expectedPartSchema = closedObject(
  {
    name: text,
    filename: partMatcherSchema,
    contentType: partMatcherSchema,
    text,
    bytes: expectedBytesSchema,
  },
  ['name'],
);

const expectedBodySchema: SchemaObject = {
  ...closedObject({
    json: anyJson,
    text,
    empty: isTrue,
    multipart: { type: 'array', items: expectedPartSchema },
    bytes: expectedBytesSchema,
  }),
  minProperties: 1,
  maxProperties: 1,
};

const expectedRequestSchema = closedObject(
  {
    method: text,
    path: text,
    rawQuery: text,
    query: { type: 'object', additionalProperties: valueMatcherSchema },
    headers: headerMatchersSchema,
    body: expectedBodySchema,
    responseEnd: { enum: Object.values(ResponseEnd) },
    webSocketMessages: { type: 'array', items: anyJson },
  },
  ['method', 'path'],
);

const expectedGapSchema = closedObject(
  { from: index, to: index, kind: { enum: Object.values(GapKind) }, baseMs: milliseconds },
  ['from', 'to', 'kind', 'baseMs'],
);

const expectedErrorSchema = closedObject(
  {
    kind: { enum: Object.values(ErrorKind) },
    status: statusCode,
    requestID: text,
    errorClass: text,
    message: messageMatcherSchema,
  },
  ['kind'],
);

const expectedResponseSchema = closedObject({ status: statusCode, headers: headerMatchersSchema }, [
  'status',
]);

/**
 * `runs` nests an outcome in an outcome, so the shape refers to itself through `$defs`. `missing`
 * stands alone: a target the SDK lacks ran nothing to compare.
 */
const scenarioOutcomeSchema: SchemaObject = {
  ...closedObject({
    result: anyJson,
    resultText: messageMatcherSchema,
    error: expectedErrorSchema,
    response: expectedResponseSchema,
    runs: { type: 'array', items: { $ref: '#/$defs/outcome' } },
    missing: isTrue,
  }),
  if: { required: ['missing'] },
  then: {
    properties: {
      result: forbidden,
      resultText: forbidden,
      error: forbidden,
      response: forbidden,
      runs: forbidden,
    },
  },
};

const scenarioExpectationSchema = closedObject(
  {
    requests: { type: 'array', items: expectedRequestSchema },
    requestOrder: { enum: Object.values(RequestOrder) },
    gaps: { type: 'array', items: expectedGapSchema },
    outcomes: { type: 'array', items: { $ref: '#/$defs/outcome' } },
    origins: { type: 'array', items: text },
    logs: closedObject({
      present: { type: 'array', items: text },
      absent: { type: 'array', items: text },
    }),
  },
  ['requests', 'outcomes'],
);

/**
 * A file argument's name becomes a file under `runs/<key>/files/`, so it is one path segment: no `/`
 * or `\`, and never `.` or `..`.
 */
const fileArgumentSchema = closedObject(
  {
    name: { type: 'string', pattern: String.raw`^(?!\.\.?$)[^/\\]+$` },
    type: text,
    size: byteCount,
    source: { enum: Object.values(FileSource) },
  },
  ['name', 'size', 'source'],
);

/** An `args` value: any JSON, except that an object with a `$file` key is exactly a file argument. */
const argumentValueSchema: SchemaObject = {
  if: { type: 'object', required: ['$file'] },
  then: closedObject({ $file: fileArgumentSchema }, ['$file']),
};

const scenarioCallSchema: SchemaObject = {
  ...closedObject(
    {
      target: { type: 'string', minLength: 1 },
      args: { type: 'object', additionalProperties: argumentValueSchema },
      requestOptions: jsonMap,
      mode: { enum: Object.values(CallMode) },
      abortAfterMs: milliseconds,
      concurrency: { type: 'integer', minimum: 2 },
      breakAfter: positiveCount,
      readBytes: positiveCount,
      session: webSocketStepSchema({ waitMs: milliseconds, waitForReconnecting: isTrue }),
      browser: isTrue,
      webhook: webhookSigningSchema,
      waitMs: milliseconds,
    },
    ['target', 'mode'],
  ),
  allOf: [
    requiredExactlyForMode(CallMode.abortAfterMs, 'abortAfterMs'),
    requiredExactlyForMode(CallMode.concurrent, 'concurrency'),
    requiredExactlyForMode(CallMode.webSocketSession, 'session'),
    // A session opens a class with the client and the request options; it has no arguments to pass.
    // Only a session opens a class, so only it chooses the browser one.
    {
      if: { properties: { mode: { const: CallMode.webSocketSession } } },
      then: { properties: { args: forbidden } },
      else: { properties: { browser: forbidden } },
    },
    // Optional on `consumeStream`, so only its absence elsewhere is checked.
    {
      if: { properties: { mode: { const: CallMode.consumeStream } } },
      else: { properties: { breakAfter: forbidden } },
    },
    {
      if: { properties: { mode: { const: CallMode.downloadToFile } } },
      else: { properties: { readBytes: forbidden } },
    },
    // The driver writes `body` and `headers` from a signing directive, which only an await call takes.
    {
      if: { properties: { mode: { const: CallMode.await } } },
      else: { properties: { webhook: forbidden } },
    },
    {
      if: { required: ['webhook'] },
      then: {
        properties: {
          args: { type: 'object', properties: { body: forbidden, headers: forbidden } },
        },
      },
    },
  ],
};

/** A name that must say something: a target, an owner, or a build or run variant. */
const name: SchemaObject = { type: 'string', minLength: 1 };

const divergenceSchema = closedObject(
  {
    target: name,
    editions: { type: 'array', items: text },
    expect: scenarioExpectationSchema,
    routes: { type: 'array', items: scriptedRouteSchema },
    timeoutMs: positiveCount,
  },
  ['target', 'editions', 'expect'],
);

const targetExceptionSchema = closedObject(
  {
    target: name,
    kind: { enum: Object.values(TargetExceptionKind) },
    owner: name,
    reason: name,
    buildVariant: name,
    runVariant: name,
  },
  ['target', 'kind', 'owner', 'reason'],
);

/**
 * The JSON Schema of one scenario file (`scenarios/<row>/<id>.yml`).
 *
 * @remarks
 * - **Closed.** Every fixed-shape object has `additionalProperties: false`, so a misspelt key is an
 *   error at that key, never a silently unchecked expectation. Maps (options, arguments, headers,
 *   matchers by name) constrain their values instead.
 * - **A type guard, not a derivation.** It is compiled with `ajv.compile<IScenario>()`, because
 *   `JSONSchemaType` cannot express the matcher unions and the mode-dependent keys (assumption 7), so
 *   it is aligned with `IScenario` by hand. `targetExceptions` is optional here and required on
 *   `IScenario`: the loader gives `[]` when the file has none.
 * - A key a branch forbids is the `false` schema at that key, so its error is located at the key.
 * - The cross-checks that need more than one node (unique ids, the fixture on disk, one outcome per
 *   call, indices in bounds) are the loader's, after this schema.
 */
export const scenarioSchema: SchemaObject = {
  ...closedObject(
    {
      fixture: { type: 'string', pattern: scenarioIdPattern.source },
      description: text,
      client: closedObject({
        options: jsonMap,
        env: { type: 'object', additionalProperties: text },
        captureLogs: { const: true },
        browserLike: { const: true },
        mcpServerOptions: { type: 'array', items: text },
      }),
      routes: { type: 'array', items: scriptedRouteSchema },
      calls: { type: 'array', items: scenarioCallSchema },
      expect: scenarioExpectationSchema,
      divergences: { type: 'array', items: divergenceSchema },
      targetExceptions: { type: 'array', items: targetExceptionSchema },
    },
    ['fixture', 'description', 'client', 'routes', 'calls', 'expect', 'divergences'],
  ),
  $defs: { outcome: scenarioOutcomeSchema },
};
