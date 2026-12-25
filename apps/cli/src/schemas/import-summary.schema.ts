import {
  type IImportSummary,
  ImportFileChangeKind,
  ImportSource,
  nullableStringSchema,
  nullValueSchema,
} from '@stainlex/core';
import type { JSONSchemaType } from 'ajv';

/**
 * The `import` member of the `init` and `migrate` `--format json` results (M19 design appendix §9):
 * what an import planned or did. Closed, every key required, `null` written where nothing applies.
 */
export const importSummarySchema: JSONSchemaType<IImportSummary> = {
  type: 'object',
  additionalProperties: false,
  required: ['source', 'fileChanges', 'checklist', 'isSourceRetired', 'undo'],
  properties: {
    source: { type: 'string', enum: Object.values(ImportSource) },
    fileChanges: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'path', 'destination'],
        properties: {
          kind: { type: 'string', enum: Object.values(ImportFileChangeKind) },
          path: { type: 'string' },
          destination: nullableStringSchema,
        },
      },
    },
    checklist: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['location', 'action'],
        properties: { location: { type: 'string' }, action: { type: 'string' } },
      },
    },
    isSourceRetired: { type: 'boolean' },
    undo: {
      anyOf: [
        nullValueSchema,
        {
          type: 'object',
          additionalProperties: false,
          required: ['directory', 'commands'],
          properties: {
            directory: { type: 'string' },
            commands: { type: 'array', items: { type: 'string' } },
          },
        },
      ],
    },
  },
};
