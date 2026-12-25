import {
  type IImportSummary,
  ImportFileChangeKind,
  ImportSource,
  nullableStringSchema,
  nullValueSchema,
  UndoShellKind,
} from '@stainlex/core';
import type { JSONSchemaType } from 'ajv';

/**
 * The `import` member of the `init` and `migrate` `--format json` results (M19 design appendix §9):
 * what an import planned or did. Closed, every key required, `null` written where nothing applies.
 */
export const importSummarySchema: JSONSchemaType<IImportSummary> = {
  type: 'object',
  additionalProperties: false,
  required: ['source', 'existingConfigPath', 'fileChanges', 'checklist', 'isSourceRetired', 'undo'],
  properties: {
    source: { type: 'string', enum: Object.values(ImportSource) },
    existingConfigPath: nullableStringSchema,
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
          required: ['directory', 'shell', 'commands'],
          properties: {
            directory: { type: 'string' },
            shell: { type: 'string', enum: Object.values(UndoShellKind) },
            commands: { type: 'array', items: { type: 'string' } },
          },
        },
      ],
    },
  },
};
