import {
  cliResultSchemaVersion,
  MigrationKeyStatus,
  nullableStringSchema,
  nullValueSchema,
} from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { JSONSchemaType, SchemaObject } from 'ajv';

import { ExplainSubjectKind } from '../enums/explain-subject-kind.enum.js';
import type { IDiagnosticExplanation } from '../interfaces/i-diagnostic-explanation.js';

/** What the catalogue says about one diagnostic code. */
const diagnosticExplanationSchema: JSONSchemaType<IDiagnosticExplanation> = {
  type: 'object',
  additionalProperties: false,
  required: ['code', 'allowedSeverities', 'owner', 'meaning'],
  properties: {
    code: { type: 'string' },
    allowedSeverities: {
      type: 'array',
      items: { type: 'string', enum: Object.values(DiagnosticSeverity) },
    },
    owner: { type: 'string' },
    meaning: { type: 'string' },
  },
};

/** How one config key is read, with its part of the config schema, which is any JSON Schema object. */
const configKeyExplanationSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: [
    'keyPath',
    'status',
    'owner',
    'phase',
    'diagnosticCode',
    'replacement',
    'nearestDocumentedKey',
    'description',
    'schema',
  ],
  properties: {
    keyPath: { type: 'string' },
    status: { type: 'string', enum: Object.values(MigrationKeyStatus) },
    owner: nullableStringSchema,
    phase: { anyOf: [nullValueSchema, { type: 'integer', minimum: 0 }] },
    diagnosticCode: nullableStringSchema,
    replacement: nullableStringSchema,
    nearestDocumentedKey: nullableStringSchema,
    description: nullableStringSchema,
    schema: { anyOf: [nullValueSchema, { type: 'object' }] },
  },
};

/**
 * The published schema of the `explain` `--format json` result (M11 design v2 §5.2), one of the results
 * `stainlex schema --result` prints (`resultSchema`).
 *
 * @remarks
 * - Closed, with every key required, `null` included. It requires `subject` and `kind`, which no other result has, so
 *   it stays disjoint from them. A new document, not a changed one, so `cliResultSchemaVersion` is unchanged.
 * - A `SchemaObject`, not a `JSONSchemaType<IExplainJsonReport>`: the document embeds a JSON Schema, whose open index
 *   signature that type cannot express. `cli-program.explain.spec.ts` validates printed documents against it.
 */
export const explainResultSchema: SchemaObject = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'stainlex explain --format json result',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'subject', 'kind', 'diagnostic', 'configKey'],
  properties: {
    schemaVersion: { type: 'integer', const: cliResultSchemaVersion },
    subject: { type: 'string' },
    kind: { type: 'string', enum: Object.values(ExplainSubjectKind) },
    diagnostic: { anyOf: [nullValueSchema, diagnosticExplanationSchema] },
    configKey: { anyOf: [nullValueSchema, configKeyExplanationSchema] },
  },
};
