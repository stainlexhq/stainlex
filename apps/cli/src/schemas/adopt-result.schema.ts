import {
  AcceptedDriftKind,
  AdoptionCheckOutcome,
  AdoptionLayoutVariant,
  AdoptionRungOutcome,
  cliResultSchemaVersion,
  DriftClass,
  HostedServiceStatus,
  nullableStringSchema,
  nullValueSchema,
} from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { JSONSchemaType } from 'ajv';

import type { IAdoptJsonReport } from '../interfaces/i-adopt-json-report.js';

/** A list of repo-relative paths. */
const pathsSchema = { type: 'array', items: { type: 'string' } } as const;

/** A pull request `--push` or `--rollback` found, opened or closed. */
const pullRequestSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'url'],
  properties: { id: { type: 'string' }, url: nullableStringSchema },
} as const;

/** A whole number of at least zero. */
const countSchema = { type: 'integer', minimum: 0 } as const;

/**
 * The schema of the `stainlex adopt --format json` document (F46, F42).
 *
 * @remarks
 * - Typed as `JSONSchemaType<IAdoptJsonReport>`, so the compiler refuses a schema that drifts from
 *   what the command prints.
 * - Closed, with every key required, because the report writes every key, `null` included.
 * - `schemaVersion` is the constant `cliResultSchemaVersion`: the adopt document is one of the
 *   results `stainlex schema --result` publishes (`resultSchema`). It is a new document, not a
 *   change to an existing one, so the version is not bumped.
 * - The findings and the result are the same rows `migrate` prints.
 * - `push` and `rollback` (schema v6, task 628-W) record what `--push` and `--rollback` changed
 *   on the remote; `null` when they did not run.
 * - `drift.acceptedItems` (schema v9, F46) lists the accepted differences of the public surface by
 *   kind, the kinds that can break code first.
 */
export const adoptResultSchema: JSONSchemaType<IAdoptJsonReport> = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'stainlex adopt --format json result',
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'layout',
    'preconditions',
    'manualSteps',
    'pinning',
    'drift',
    'invariant',
    'releaseState',
    'hostedServices',
    'findings',
    'result',
    'push',
    'rollback',
  ],
  properties: {
    schemaVersion: { type: 'integer', const: cliResultSchemaVersion },
    layout: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['variant', 'integratedBranch', 'stlcCrossCheckLine'],
          properties: {
            variant: { type: 'string', enum: Object.values(AdoptionLayoutVariant) },
            integratedBranch: { type: 'string' },
            stlcCrossCheckLine: nullableStringSchema,
          },
        },
      ],
    },
    preconditions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['number', 'name', 'outcome', 'detail'],
        properties: {
          number: { type: 'integer', minimum: 1, maximum: 4 },
          name: { type: 'string' },
          outcome: { type: 'string', enum: Object.values(AdoptionCheckOutcome) },
          detail: nullableStringSchema,
        },
      },
    },
    manualSteps: { type: 'array', items: { type: 'string' } },
    pinning: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['rungs', 'isPinned'],
          properties: {
            rungs: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['rung', 'outcome', 'detail'],
                properties: {
                  rung: { type: 'integer', minimum: 1, maximum: 5 },
                  outcome: { type: 'string', enum: Object.values(AdoptionRungOutcome) },
                  detail: { type: 'string' },
                },
              },
            },
            isPinned: { type: 'boolean' },
          },
        },
      ],
    },
    drift: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['classes', 'publicItems', 'acceptedItems', 'hasPublicDrift'],
          properties: {
            classes: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['driftClass', 'fileCount', 'hunkCount'],
                properties: {
                  driftClass: { type: 'string', enum: Object.values(DriftClass) },
                  fileCount: countSchema,
                  hunkCount: countSchema,
                },
              },
            },
            publicItems: { type: 'array', items: { type: 'string' } },
            acceptedItems: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['kind', 'canBreakCode', 'meaning', 'items'],
                properties: {
                  kind: { type: 'string', enum: Object.values(AcceptedDriftKind) },
                  canBreakCode: { type: 'boolean' },
                  meaning: { type: 'string' },
                  items: { type: 'array', items: { type: 'string' }, minItems: 1 },
                },
              },
            },
            hasPublicDrift: { type: 'boolean' },
          },
        },
      ],
    },
    invariant: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: [
            'isHeld',
            'driftMismatchPaths',
            'customCodeChangedPaths',
            'exemptHunkCount',
            'absorbedHunkCount',
          ],
          properties: {
            isHeld: { type: 'boolean' },
            driftMismatchPaths: pathsSchema,
            customCodeChangedPaths: pathsSchema,
            exemptHunkCount: countSchema,
            absorbedHunkCount: countSchema,
          },
        },
      ],
    },
    releaseState: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['version', 'hasConfig', 'openPullRequests'],
          properties: {
            version: nullableStringSchema,
            hasConfig: { type: 'boolean' },
            openPullRequests: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'title', 'isStale'],
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                  isStale: { type: 'boolean' },
                },
              },
            },
          },
        },
      ],
    },
    hostedServices: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'name', 'status', 'detail'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          status: { type: 'string', enum: Object.values(HostedServiceStatus) },
          detail: { type: 'string' },
        },
      },
    },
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
    result: {
      type: 'object',
      additionalProperties: false,
      required: ['errorCount', 'warningCount', 'isFailing'],
      properties: {
        errorCount: countSchema,
        warningCount: countSchema,
        isFailing: { type: 'boolean' },
      },
    },
    push: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['remoteUrl', 'pushedBranches', 'pullRequest'],
          properties: {
            remoteUrl: { type: 'string' },
            pushedBranches: pathsSchema,
            pullRequest: { anyOf: [nullValueSchema, pullRequestSchema] },
          },
        },
      ],
    },
    rollback: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: [
            'generatedRevert',
            'integratedRevert',
            'closedPullRequest',
            'revertPullRequest',
          ],
          properties: {
            generatedRevert: { type: 'string' },
            integratedRevert: nullableStringSchema,
            closedPullRequest: { anyOf: [nullValueSchema, pullRequestSchema] },
            revertPullRequest: { anyOf: [nullValueSchema, pullRequestSchema] },
          },
        },
      ],
    },
  },
};
