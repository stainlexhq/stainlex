import type { SchemaObject } from 'ajv';

import { NewMemberRole } from '../enums/new-member-role.enum.js';

/**
 * A secret. The schema takes any text, so that a literal one is named by `Status/LiteralSecret` at its place;
 * `{{env.NAME}}` is the only form that is accepted.
 */
const secretSchema: SchemaObject = {
  type: 'string',
  minLength: 1,
  description: 'the name of an environment variable, written "{{env.NAME}}" with the quotes',
};

/** Plain text. A `{{` in it would be taken as it is, so it is refused: only secrets are read from the environment. */
const textSchema: SchemaObject = {
  type: 'string',
  pattern: String.raw`^(?!.*\{\{).*\S`,
  description: 'the text itself; only a secret is read from the environment',
};

/** A web address with no login, query or fragment; plain `http` for a try on this machine only. */
const webAddressSchema: SchemaObject = {
  type: 'string',
  pattern: String.raw`^(?:https://[A-Za-z0-9.-]+|http://(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d+)?(?:/[^\s?#{}]*)?$`,
  description:
    'an https address with no login, "?" or "#" in it, such as https://status.example.com (http only for localhost)',
};

/**
 * A store. A folder must start with `.`, `/` or a drive, so that a bucket's name without `s3://` is not taken for a
 * folder and nothing is published to nowhere.
 */
export const storeAddressPattern = String.raw`^(?:(?:s3|gs)://[A-Za-z0-9._-]+(?:/[^\s?#{}]*)?|(?:\.{1,2}(?=[/\\]|$)|[/\\]|[A-Za-z]:[/\\])[^{}]*)$`;
const storeAddressDescription =
  's3://bucket/folder, gs://bucket/folder or a folder such as ./page, with no key in it';
const storeAddressSchema: SchemaObject = {
  type: 'string',
  pattern: storeAddressPattern,
  description: storeAddressDescription,
};

/** @returns what an editor shows about a store: what it is for, and the variables its key and region come from. */
function toStoreTitle(purpose: string, prefix: string): string {
  const names = ['ENDPOINT', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY', 'REGION'];
  return `${purpose}. The environment variables of an s3:// store: ${names.map((name) => `${prefix}_${name}`).join(', ')}`;
}

/** One address of a mailbox. */
const mailboxSchema: SchemaObject = {
  type: 'string',
  pattern: String.raw`^[^\s@{}]+@[^\s@{}]+$`,
  description: 'one email address',
};

/**
 * The schema of one sign-in provider: its own settings, the first of which are required, beside the app's.
 *
 * @param required - the provider's settings that must be there.
 * @param properties - every setting of the provider's own.
 * @returns the schema.
 */
function buildProviderSchema(
  required: readonly string[],
  properties: Readonly<Record<string, SchemaObject>>,
): SchemaObject {
  return {
    type: 'object',
    additionalProperties: false,
    required: [...required, 'clientId', 'clientSecret'],
    properties: {
      ...properties,
      clientId: textSchema,
      clientSecret: secretSchema,
      newMembers: {
        enum: Object.values(NewMemberRole),
        default: NewMemberRole.viewer,
        description: 'viewer or editor',
      },
    },
  };
}

/** The schema of `signIn` (design part 2 §9.2). */
const signInSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    google: buildProviderSchema(['domain'], { domain: textSchema }),
    github: buildProviderSchema(['organisation'], { organisation: textSchema, team: textSchema }),
    microsoft: buildProviderSchema(['tenantId'], { tenantId: textSchema }),
    oidc: buildProviderSchema(['name', 'issuer'], { name: textSchema, issuer: webAddressSchema }),
    emailLink: { type: 'boolean', description: 'true or false' },
  },
};

/**
 * The settings of `status.yml` with none of them required (F50, design appendix §B): what is left when the parts with a
 * fault are taken out.
 *
 * @remarks
 * Typed `SchemaObject`; compile it with `ajv.compile<IStatusConfig>`. Every object sets `additionalProperties: false`,
 * so a misspelt key is an error and never ignored (P1). A `description` is what a message says was expected.
 */
export const statusConfigPartsSchema: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    publicUrl: webAddressSchema,
    adminUrl: webAddressSchema,
    subscriberUrl: {
      ...webAddressSchema,
      title: 'Where subscribers confirm, change and leave; without it there is no sign-up by email',
    },
    publishTo: {
      ...storeAddressSchema,
      title: toStoreTitle('The store the public page is published to', 'STAINLEX_STATUS_S3'),
    },
    backupTo: {
      ...storeAddressSchema,
      title: toStoreTitle('The private store of the backups', 'STAINLEX_STATUS_BACKUP_S3'),
    },
    monitorHistory: {
      title: toStoreTitle("The store of the monitor's run history", 'STAINLEX_MONITOR_S3'),
      type: ['string', 'array'],
      pattern: storeAddressPattern,
      minItems: 1,
      uniqueItems: true,
      items: storeAddressSchema,
      description: `${storeAddressDescription}, or a list of them; a history in Cloudflare D1 has no status feed, so its monitor needs another --history`,
    },
    heartbeatUrl: secretSchema,
    trustedProxies: {
      type: 'integer',
      minimum: 0,
      default: 0,
      description: 'the number of proxies in front of the admin',
    },
    signIn: signInSchema,
    email: {
      type: 'object',
      additionalProperties: false,
      required: ['smtpUrl', 'from'],
      properties: {
        smtpUrl: secretSchema,
        from: textSchema,
        replyTo: { ...textSchema, title: 'Where the answer to a message goes' },
        perSecond: {
          type: 'integer',
          minimum: 1,
          default: 10,
          description: 'the most messages to subscribers in one second, 1 or more',
        },
        perDay: {
          type: 'integer',
          minimum: 1,
          description: 'how many messages your provider takes in a day, 1 or more',
        },
      },
    },
    teamAlerts: {
      type: 'object',
      additionalProperties: false,
      properties: {
        slackWebhook: secretSchema,
        email: {
          type: 'array',
          minItems: 1,
          uniqueItems: true,
          items: mailboxSchema,
          description: 'a list of email addresses',
        },
      },
    },
  },
};

/** The JSON Schema of `status.yml`, which `status schema` prints and the loader checks a file against. */
export const statusConfigSchema: SchemaObject = {
  ...statusConfigPartsSchema,
  required: ['publicUrl', 'adminUrl', 'publishTo'],
};
