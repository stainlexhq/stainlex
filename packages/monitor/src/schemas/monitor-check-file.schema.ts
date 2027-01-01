import type { SchemaObject } from 'ajv';

import { maxCheckSteps } from '../constants/monitor-defaults.constant.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import {
  checkNamePattern,
  markerSchema,
  monitorStepSchema,
  stringMapSchema,
  timeoutMsSchema,
} from './monitor-step.schema.js';

/** `every`: 1m to 1440m, 1h to 24h, or 1d (appendix A.1). */
const everyPattern =
  '^(?:(?:[1-9]|[1-9]\\d|[1-9]\\d\\d|1[0-3]\\d\\d|14[0-3]\\d|1440)m|(?:[1-9]|1\\d|2[0-4])h|1d)$';

/** The schema of `schedule`: exactly one of `every` and `cron`. */
const scheduleSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    every: { type: 'string', pattern: everyPattern },
    cron: { type: 'string', minLength: 1 },
  },
  oneOf: [{ required: ['every'] }, { required: ['cron'] }],
};

/** The schema of `slack`: the webhook is exactly `{{env.NAME}}`. */
const slackSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['webhook'],
  properties: {
    webhook: { type: 'string', pattern: '^\\{\\{env\\.[A-Za-z_][A-Za-z0-9_]*\\}\\}$' },
  },
};

/**
 * The JSON Schema of a check file, `monitors/<name>.monitor.yml` (F48, appendix A.1 to A.3).
 *
 * @remarks
 * Typed `SchemaObject`, not `JSONSchemaType`, which cannot type the unions here; `ajv.compile<IMonitorCheckFile>`
 * is the type guard, as in the `config` package. Every object sets `additionalProperties: false`, so a misspelt
 * key is an error and never ignored.
 */
export const monitorCheckFileSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'steps'],
  properties: {
    name: { type: 'string', pattern: checkNamePattern },
    description: { type: 'string' },
    environment: { type: 'string', minLength: 1 },
    schedule: scheduleSchema,
    notify: { enum: Object.values(MonitorNotifyMode) },
    slack: slackSchema,
    alerts: {
      type: 'array',
      uniqueItems: true,
      items: { type: 'string', pattern: checkNamePattern },
    },
    retries: { type: 'integer', minimum: 0, maximum: 3 },
    timeoutMs: timeoutMsSchema,
    variables: {
      ...stringMapSchema,
      description: 'Values for {{name}}; each may read {{env.NAME}}, and no other template.',
    },
    steps: { type: 'array', minItems: 1, maxItems: maxCheckSteps, items: monitorStepSchema },
    unconverted: { type: 'array', minItems: 1, items: markerSchema('field') },
  },
};
