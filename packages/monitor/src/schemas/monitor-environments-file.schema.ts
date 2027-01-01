import type { SchemaObject } from 'ajv';

import { stringMapSchema } from './monitor-step.schema.js';

/** The schema of one environment (appendix A.5). */
const environmentSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    baseUrl: {
      type: 'string',
      minLength: 1,
      description:
        'An absolute http or https URL; it may read {{env.NAME}}, and no other template.',
    },
    variables: stringMapSchema,
    headers: stringMapSchema,
  },
};

/**
 * The JSON Schema of `monitors/environments.yml` (F48, appendix A.5). Typed `SchemaObject`; compile it with
 * `ajv.compile<IMonitorEnvironmentsFile>`.
 */
export const monitorEnvironmentsFileSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['environments'],
  properties: {
    environments: { type: 'object', additionalProperties: environmentSchema },
  },
};
