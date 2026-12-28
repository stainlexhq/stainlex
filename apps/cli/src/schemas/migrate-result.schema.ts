import {
  cliResultSchemaVersion,
  type IClassifiedKey,
  MigrationKeyStatus,
  nullableStringSchema,
  nullValueSchema,
} from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { JSONSchemaType } from 'ajv';

import type { IMigrateJsonReport } from '../interfaces/i-migrate-json-report.js';
import { importSummarySchema } from './import-summary.schema.js';

/** One count per status. */
const statusCountsSchema = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['status', 'count'],
    properties: {
      status: { type: 'string', enum: Object.values(MigrationKeyStatus) },
      count: { type: 'integer', minimum: 0 },
    },
  },
} as const;

/** One config key or extension with its status, owner and diagnostic. */
const classifiedKeySchema: JSONSchemaType<IClassifiedKey> = {
  type: 'object',
  additionalProperties: false,
  required: ['key', 'status', 'owner', 'diagnosticCode', 'replacement'],
  properties: {
    key: { type: 'string' },
    status: { type: 'string', enum: Object.values(MigrationKeyStatus) },
    owner: nullableStringSchema,
    diagnosticCode: nullableStringSchema,
    replacement: nullableStringSchema,
  },
};

/**
 * The schema of the `stainlex migrate --format json` document (F46, F42).
 *
 * @remarks
 * - Typed as `JSONSchemaType<IMigrateJsonReport>`, so the compiler refuses a schema that drifts
 *   from what the command prints.
 * - Closed, with every key required, because the report writes every key, `null` included.
 * - `schemaVersion` is the constant `cliResultSchemaVersion`: the migrate document is one of the
 *   results `stainlex schema --result` publishes (`resultSchema`). It is a new document, not a
 *   change to an existing one, so the version is not bumped.
 */
export const migrateResultSchema: JSONSchemaType<IMigrateJsonReport> = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'stainlex migrate --format json result',
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'inputs',
    'editions',
    'summary',
    'keys',
    'extensions',
    'findings',
    'hostedServices',
    'nextSteps',
    'result',
    'import',
  ],
  properties: {
    schemaVersion: { type: 'integer', const: cliResultSchemaVersion },
    inputs: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: [
            'configPath',
            'workspaceFilePath',
            'discoveryRule',
            'projectName',
            'specPaths',
            'transformCount',
            'configHash',
            'specHash',
          ],
          properties: {
            configPath: { type: 'string' },
            workspaceFilePath: nullableStringSchema,
            discoveryRule: { type: 'string' },
            projectName: nullableStringSchema,
            specPaths: { type: 'array', items: { type: 'string' } },
            transformCount: { anyOf: [nullValueSchema, { type: 'integer', minimum: 0 }] },
            configHash: { type: 'string' },
            specHash: nullableStringSchema,
          },
        },
      ],
    },
    editions: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['topLevel', 'byTarget'],
          properties: {
            topLevel: { type: 'string' },
            byTarget: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['target', 'edition'],
                properties: { target: { type: 'string' }, edition: { type: 'string' } },
              },
            },
          },
        },
      ],
    },
    summary: {
      type: 'object',
      additionalProperties: false,
      required: ['keyCount', 'keyStatuses', 'extensionCount', 'extensionStatuses'],
      properties: {
        keyCount: { type: 'integer', minimum: 0 },
        keyStatuses: statusCountsSchema,
        extensionCount: { type: 'integer', minimum: 0 },
        extensionStatuses: statusCountsSchema,
      },
    },
    keys: { type: 'array', items: classifiedKeySchema },
    extensions: { type: 'array', items: classifiedKeySchema },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'severity', 'file', 'line', 'key', 'owner', 'message', 'fix'],
        properties: {
          code: { type: 'string' },
          severity: { type: 'string', enum: Object.values(DiagnosticSeverity) },
          file: nullableStringSchema,
          line: { anyOf: [nullValueSchema, { type: 'integer', minimum: 1 }] },
          key: nullableStringSchema,
          owner: nullableStringSchema,
          message: { type: 'string' },
          fix: nullableStringSchema,
        },
      },
    },
    hostedServices: { type: 'array', items: classifiedKeySchema },
    nextSteps: { type: 'array', items: { type: 'string' } },
    result: {
      type: 'object',
      additionalProperties: false,
      required: ['errorCount', 'warningCount', 'isFailing'],
      properties: {
        errorCount: { type: 'integer', minimum: 0 },
        warningCount: { type: 'integer', minimum: 0 },
        isFailing: { type: 'boolean' },
      },
    },
    import: { anyOf: [nullValueSchema, importSummarySchema] },
  },
};
