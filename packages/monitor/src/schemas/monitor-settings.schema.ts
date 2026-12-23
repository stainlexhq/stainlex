import type { SchemaObject } from 'ajv';

import { PagerDutySeverity } from '../enums/pagerduty-severity.enum.js';
import { checkNamePattern } from './monitor-step.schema.js';

/**
 * A secret-bearing value. The schema takes any text so the loader can name a literal with `Monitor/LiteralSecret`
 * at its place; `{{env.NAME}}` is the only form it accepts (M17 appendix §B).
 */
const secretSchema: SchemaObject = { type: 'string', minLength: 1 };

/** The schema of a Slack channel: the check file's `slack:` route. */
const slackChannelSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['webhook'],
  properties: { webhook: secretSchema },
};

/** The schema of an email channel (design §5.5). */
const emailChannelSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['smtp', 'from', 'to'],
  properties: {
    smtp: secretSchema,
    from: { type: 'string', minLength: 1 },
    to: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: { type: 'string', minLength: 1 },
    },
  },
};

/** The schema of a PagerDuty channel (design §5.6). */
const pagerDutyChannelSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['routingKey'],
  properties: {
    routingKey: secretSchema,
    severity: { enum: Object.values(PagerDutySeverity) },
    dedupKeyPrefix: { type: 'string', minLength: 1 },
  },
};

/** The schema of a signed webhook channel (appendix §D.3). */
const webhookChannelSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'secret'],
  properties: { url: secretSchema, secret: secretSchema },
};

/** The schema of one channel: exactly one kind, plus `default`. */
const channelSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    slack: slackChannelSchema,
    email: emailChannelSchema,
    pagerduty: pagerDutyChannelSchema,
    webhook: webhookChannelSchema,
    default: { type: 'boolean' },
  },
  oneOf: [
    { required: ['slack'] },
    { required: ['email'] },
    { required: ['pagerduty'] },
    { required: ['webhook'] },
  ],
};

/** The schema of `heartbeat` (design 2 §6.3). */
const heartbeatSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['url'],
  properties: { url: secretSchema, failUrl: secretSchema },
};

/** The schema of `history` (design §4.6). */
const historySchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    keepDays: { type: 'integer', minimum: 1, maximum: 400 },
    failureDetailKept: { type: 'integer', minimum: 0, maximum: 1000 },
  },
};

/** The schema of `quorum` (design 2 §7.5). */
const quorumSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  required: ['minFailingLocations'],
  properties: {
    minFailingLocations: { type: 'integer', minimum: 1, maximum: 19 },
  },
};

/**
 * The JSON Schema of the optional settings file, `monitors/config.yml` (F48, M17 appendix §B, design §3.3), which
 * `monitor schema --settings` prints.
 *
 * @remarks
 * Typed `SchemaObject`; compile it with `ajv.compile<IMonitorSettingsFile>`. Every object sets
 * `additionalProperties: false`, so a misspelt key is an error and never ignored (P1).
 */
export const monitorSettingsFileSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    channels: {
      type: 'object',
      propertyNames: { pattern: checkNamePattern },
      additionalProperties: channelSchema,
    },
    heartbeat: heartbeatSchema,
    history: historySchema,
    quorum: quorumSchema,
  },
};
