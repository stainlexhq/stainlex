import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { SchemaObject } from 'ajv';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';

/**
 * A closed object whose every key is required, because the report writes every key, `null` included.
 *
 * @param properties - the keys and their schemas, in the report's key order.
 * @param optionalKeys - the keys a report may leave out: the M17 additions, so a report written before them validates.
 * @returns the object schema.
 */
const closedObject = (
  properties: Record<string, SchemaObject>,
  optionalKeys: readonly string[] = [],
): SchemaObject => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties).filter((key) => !optionalKeys.includes(key)),
  properties,
});

/**
 * A value that is `null` or matches the schema.
 *
 * @param schema - the non-null branch.
 * @returns the union.
 */
const orNull = (schema: SchemaObject): SchemaObject => ({ anyOf: [{ type: 'null' }, schema] });

/** A string. */
const text: SchemaObject = { type: 'string' };

/** A count: a whole number, zero or more. */
const count: SchemaObject = { type: 'integer', minimum: 0 };

/** A duration in milliseconds, zero or more; a monotonic reading may have a fraction. */
const milliseconds: SchemaObject = { type: 'number', minimum: 0 };

/** `IMonitorStepFailure`. */
const stepFailureSchema = closedObject({
  kind: { enum: Object.values(MonitorFailureKind) },
  reason: text,
});

/** `IMonitorAssertionResult`. */
const assertionResultSchema = closedObject({
  description: text,
  status: { enum: Object.values(MonitorStepStatus) },
  expected: text,
  actual: text,
});

/** `IConditionEvidence` (M17 appendix §A.5). */
const conditionEvidenceSchema = closedObject({
  left: text,
  right: orNull(text),
  is: { enum: Object.values(ComparisonOperator) },
  isMet: { type: 'boolean' },
});

/**
 * `IMonitorStepResult`. `condition` is written on a condition block's own step only (M17 appendix §A.2), and
 * `isUnconverted` on an importer marker only (M17 design 2 §8.6), so they are the keys not required.
 */
const stepResultSchema = {
  ...closedObject({
    index: { type: 'integer', minimum: 1 },
    label: text,
    status: { enum: Object.values(MonitorStepStatus) },
    failure: orNull(stepFailureSchema),
    request: orNull(closedObject({ method: text, url: text })),
    response: orNull(
      closedObject({
        status: { type: 'integer' },
        timeMs: milliseconds,
        sizeBytes: count,
        excerpt: text,
      }),
    ),
    assertions: { type: 'array', items: assertionResultSchema },
    extracted: { type: 'array', items: text },
    logLines: { type: 'array', items: text },
    scriptsRun: count,
    scriptsPassed: count,
    condition: orNull(conditionEvidenceSchema),
    isUnconverted: { type: 'boolean' },
  }),
  required: [
    'index',
    'label',
    'status',
    'failure',
    'request',
    'response',
    'assertions',
    'extracted',
    'logLines',
    'scriptsRun',
    'scriptsPassed',
  ],
};

/**
 * `IMonitorCheckResult`, with `maxAttempts` (appendix 2 §K.1): retries 0 to 3 allow 1 to 4 attempts. `description`,
 * `schedule` and `alerts` are optional (ruling R35, G-24 (a)): a report written before them validates.
 */
const checkResultSchema = closedObject(
  {
    name: text,
    file: text,
    status: { enum: Object.values(MonitorCheckStatus) },
    attempts: count,
    maxAttempts: { type: 'integer', minimum: 1, maximum: 4 },
    durationMs: milliseconds,
    steps: { type: 'array', items: stepResultSchema },
    recovered: { type: 'boolean' },
    missedRuns: count,
    overlapSkipped: count,
    description: text,
    schedule: text,
    alerts: { type: 'array', items: text },
  },
  ['description', 'schedule', 'alerts'],
);

/** `IMonitorNotificationResult`: `webhook` is the `{{env.NAME}}` reference, never the URL. */
const notificationResultSchema = closedObject({
  webhook: text,
  status: { enum: Object.values(MonitorNotificationStatus) },
  reason: orNull(text),
});

/** `IDeliveryResult` (M17 appendix §A.2): `channel` is a name or a `{{env.NAME}}` reference, never a URL. */
const deliveryResultSchema = closedObject(
  {
    channel: text,
    kind: { enum: Object.values(AlertChannelKind) },
    event: { enum: Object.values(AlertEventKind) },
    checks: { type: 'array', items: text },
    status: { enum: Object.values(DeliveryStatus) },
    attempts: count,
    httpStatus: orNull({ type: 'integer' }),
    reason: orNull(text),
    failureCause: { enum: Object.values(DeliveryFailureCause) },
    claimedBy: orNull(text),
  },
  ['failureCause'],
);

/** `IHeartbeatResult`: `url` is the `{{env.NAME}}` reference, never the URL. */
const heartbeatResultSchema = closedObject({
  status: { enum: Object.values(HeartbeatStatus) },
  url: text,
  reason: orNull(text),
});

/**
 * One diagnostic, by F4's required keys only.
 *
 * @remarks
 * The closed F4 shape is core's `diagnosticSchema`, which the monitor cannot import (core depends on it); this
 * checks the keys every diagnostic has and leaves `location` and the optional `patch` to that schema.
 */
const diagnosticSchema: SchemaObject = {
  type: 'object',
  required: ['code', 'severity', 'message', 'location', 'target', 'fix'],
  properties: {
    code: text,
    severity: { enum: Object.values(DiagnosticSeverity) },
    message: text,
    location: { type: 'object' },
    target: orNull(text),
    fix: orNull(text),
  },
};

/** The report's keys M17 added under `schemaVersion: 1` (appendix §A.2); a report may omit each. */
const reportAdditionKeys: readonly string[] = ['runId', 'location', 'deliveries', 'heartbeat'];

/**
 * The JSON Schema of the run report, `IMonitorRunReport` (F48, appendix C.2 and appendix 2 §K.1), which
 * `monitor schema --report` prints and every `--format json` run report validates against.
 *
 * @remarks
 * Typed `SchemaObject`, not `JSONSchemaType`, as `monitorCheckFileSchema` is (pre-flight C1);
 * `ajv.compile<IMonitorRunReport>` is the type guard. Every object of the report is closed and lists its keys in
 * the report's order.
 */
export const monitorRunReportSchema: SchemaObject = closedObject(
  {
    schemaVersion: { const: 1 },
    runId: text,
    location: text,
    label: text,
    startedAt: text,
    finishedAt: text,
    isFailing: { type: 'boolean' },
    checks: { type: 'array', items: checkResultSchema },
    notifications: { type: 'array', items: notificationResultSchema },
    deliveries: { type: 'array', items: deliveryResultSchema },
    diagnostics: { type: 'array', items: diagnosticSchema },
    heartbeat: orNull(heartbeatResultSchema),
  },
  reportAdditionKeys,
);
