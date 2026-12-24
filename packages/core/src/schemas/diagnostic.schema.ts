import { DiagnosticSeverity, FixOperationKind, type IDiagnostic } from '@stainlex/diagnostics';
import type { JSONSchemaType } from 'ajv';

/** A 1-based line or column number. */
const position = { type: 'integer', minimum: 1 } as const;

/**
 * The `null` branch of a key that is a value or `null`. `nullable: true` is what Ajv's
 * `JSONSchemaType` requires of a `null` branch; with `type: 'null'` it changes nothing.
 */
export const nullValueSchema = { type: 'null', nullable: true } as const;

/** A string or `null`: how a draft-07 validator reads a key that may be `null`. */
export const nullableStringSchema = { anyOf: [nullValueSchema, { type: 'string' }] } as const;

/**
 * One diagnostic in F4's JSON shape, as every `--format json` document that carries diagnostics
 * prints it: the run result and the `workspace status` document.
 *
 * @remarks
 * - Closed, every key required, because the reporter always writes every key, `null` included.
 * - Except `patch` (F4, result schema v2): the reporter writes it only when the diagnostic has one,
 *   so it is optional. An operation's `value` is the empty mapping a `set` writes, the destination
 *   key path of a `move` (result schema v7), or `null` for a `remove`.
 * - And `detail` (F4, result schema v7): the owner, phase and evidence a message leaves out,
 *   written only when the diagnostic has one.
 */
export const diagnosticSchema: JSONSchemaType<IDiagnostic> = {
  type: 'object',
  additionalProperties: false,
  required: ['code', 'severity', 'message', 'location', 'target', 'fix'],
  properties: {
    code: { type: 'string' },
    severity: { type: 'string', enum: Object.values(DiagnosticSeverity) },
    message: { type: 'string' },
    location: {
      type: 'object',
      additionalProperties: false,
      required: ['spec', 'config', 'surface'],
      properties: {
        spec: {
          anyOf: [
            nullValueSchema,
            {
              type: 'object',
              additionalProperties: false,
              required: ['file', 'line', 'column', 'jsonPointer'],
              properties: {
                file: { type: 'string' },
                line: position,
                column: position,
                jsonPointer: { type: 'string' },
              },
            },
          ],
        },
        config: {
          anyOf: [
            nullValueSchema,
            {
              type: 'object',
              additionalProperties: false,
              required: ['file', 'line', 'column', 'keyPath'],
              properties: {
                file: { type: 'string' },
                line: position,
                column: position,
                keyPath: { type: 'string' },
              },
            },
          ],
        },
        surface: {
          anyOf: [
            nullValueSchema,
            {
              type: 'object',
              additionalProperties: false,
              required: ['target', 'symbol'],
              properties: { target: { type: 'string' }, symbol: { type: 'string' } },
            },
          ],
        },
      },
    },
    target: { anyOf: [nullValueSchema, { type: 'string' }] },
    fix: { anyOf: [nullValueSchema, { type: 'string' }] },
    patch: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: ['operations'],
      properties: {
        operations: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['kind', 'keyPath', 'value'],
            properties: {
              kind: { type: 'string', enum: Object.values(FixOperationKind) },
              keyPath: { type: 'string' },
              value: {
                anyOf: [
                  nullValueSchema,
                  { type: 'string' },
                  { type: 'object', additionalProperties: false, required: [] },
                ],
              },
            },
          },
        },
      },
    },
    detail: { type: 'string', nullable: true },
  },
};
