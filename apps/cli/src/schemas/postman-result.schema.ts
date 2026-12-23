import { cliResultSchemaVersion, diagnosticSchema, nullValueSchema } from '@stainlex/core';
import type { JSONSchemaType } from 'ajv';

import type { IPostmanGenerateJsonReport } from '../interfaces/i-postman-generate-json-report.js';
import type { IPostmanPushJsonReport } from '../interfaces/i-postman-push-json-report.js';

/**
 * The published schema of the `postman generate` `--format json` result (F49), one of the results
 * `stainlex schema --result` prints (`resultSchema`).
 *
 * @remarks
 * Typed as `JSONSchemaType<IPostmanGenerateJsonReport>`, so the compiler refuses a schema that drifts from the document
 * the reporter prints. Closed, with every key required. It requires `requestCount`, which no other result has, so it
 * stays disjoint from them. A new document, not a changed one, so `cliResultSchemaVersion` is unchanged.
 */
export const postmanResultSchema: JSONSchemaType<IPostmanGenerateJsonReport> = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'stainlex postman generate --format json result',
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'isFailing',
    'files',
    'requestCount',
    'folderCount',
    'endpointsNotInSdk',
    'diagnostics',
  ],
  properties: {
    schemaVersion: { type: 'integer', const: cliResultSchemaVersion },
    isFailing: { type: 'boolean' },
    files: { type: 'array', items: { type: 'string' } },
    requestCount: { type: 'integer', minimum: 0 },
    folderCount: { type: 'integer', minimum: 0 },
    endpointsNotInSdk: { type: 'integer', minimum: 0 },
    diagnostics: { type: 'array', items: diagnosticSchema },
  },
};

/** A list of request names. */
const requestNamesSchema = { type: 'array', items: { type: 'string' } } as const;

/**
 * The published schema of the `postman push` `--format json` result (F49), one of the results
 * `stainlex schema --result` prints (`resultSchema`).
 *
 * @remarks
 * Typed as `JSONSchemaType<IPostmanPushJsonReport>`, so the compiler refuses a schema that drifts from the document
 * the reporter prints. Closed, with every key required. It requires `unchangedCount`, which no other result has, so it
 * stays disjoint from them. A new document, not a changed one, so `cliResultSchemaVersion` is unchanged.
 */
export const postmanPushResultSchema: JSONSchemaType<IPostmanPushJsonReport> = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'stainlex postman push --format json result',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'added', 'changed', 'removed', 'kept', 'unchangedCount', 'created'],
  properties: {
    schemaVersion: { type: 'integer', const: cliResultSchemaVersion },
    added: requestNamesSchema,
    changed: requestNamesSchema,
    removed: requestNamesSchema,
    kept: requestNamesSchema,
    unchangedCount: { type: 'integer', minimum: 0 },
    created: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['uid'],
          properties: { uid: { type: 'string' } },
        },
      ],
    },
  },
};
