import type { SchemaObject } from 'ajv';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';

/** An ISO 8601 UTC instant as `Date.prototype.toISOString` writes it. */
const instantPattern = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$';

/** The schema of one outage of a check (F50, appendix 2 §G). */
const outageSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['startedAt', 'endedAt', 'failedRuns', 'isSlowOnly'],
  properties: {
    startedAt: { type: 'string', pattern: instantPattern },
    endedAt: { type: ['string', 'null'], pattern: instantPattern },
    failedRuns: { type: 'integer', minimum: 1 },
    isSlowOnly: { type: 'boolean' },
  },
};

/**
 * The schema of one check's entry (appendix C.1; `openIncidents` optional, M17 appendix §A.6, G-25; `lastClaimSeq`
 * optional, M17 appendix §C.3; `outages` optional, F50 appendix 2 §G).
 */
const checkStateSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: [
    'name',
    'lastRunAt',
    'lastStatus',
    'consecutiveFailures',
    'failingSince',
    'scheduleIntervalMs',
  ],
  properties: {
    name: { type: 'string', minLength: 1 },
    lastRunAt: { type: 'string', pattern: instantPattern },
    lastStatus: { enum: Object.values(MonitorCheckStatus) },
    consecutiveFailures: { type: 'integer', minimum: 0 },
    failingSince: { type: ['string', 'null'], pattern: instantPattern },
    scheduleIntervalMs: { type: ['integer', 'null'], minimum: 1 },
    openIncidents: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
    lastClaimSeq: { type: 'integer', minimum: 1 },
    outages: { type: 'array', items: outageSchema },
  },
};

/**
 * The JSON Schema of the state file (F48, appendix C.1). Typed `SchemaObject`; compile it with
 * `ajv.compile<IMonitorState>` and `allowUnionTypes`.
 */
export const monitorStateSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'checks'],
  properties: {
    schemaVersion: { const: 1 },
    checks: { type: 'array', items: checkStateSchema },
  },
};
