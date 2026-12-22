import { Ajv, type SchemaObject, type ValidateFunction } from 'ajv';

import type { IRunscopeBucket } from '../interfaces/i-runscope-bucket.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeExportFile } from '../interfaces/i-runscope-export-file.js';
import type { IRunscopeSchedule } from '../interfaces/i-runscope-schedule.js';
import type { IRunscopeTestExport } from '../interfaces/i-runscope-test-export.js';
import type { IRunscopeTestSummary } from '../interfaces/i-runscope-test-summary.js';

/** A string. */
const text: SchemaObject = { type: 'string' };

/** An array of strings. */
const textList: SchemaObject = { type: 'array', items: text };

/** A string, or `null`, which a real export writes for an absent value (`description`, a variable `name`, `trigger_token`). */
const nullableText: SchemaObject = { type: ['string', 'null'] };

/** A map of name to an array of strings (headers, form, args); the value shape is UNCONFIRMED. */
const listMap: SchemaObject = { type: 'object', additionalProperties: textList };

/** A step's `headers`: each value an array of strings, or one string, as some real exports write it. */
const headerMap: SchemaObject = {
  type: 'object',
  additionalProperties: { type: ['string', 'array'], items: text },
};

/** A map of name to a string (`initial_variables`). */
const textMap: SchemaObject = { type: 'object', additionalProperties: text };

/**
 * @param isLenient - `true` allows keys the interfaces do not list; `false` refuses them, which is how the reader
 *   finds them (each refusal names the key).
 * @param properties - the keys the object lists.
 * @param required - the keys that must be present.
 * @returns the schema of an object.
 */
const objectSchema = (
  isLenient: boolean,
  properties: Record<string, SchemaObject>,
  required: string[] = [],
): SchemaObject => ({ type: 'object', required, properties, additionalProperties: isLenient });

/**
 * @param isLenient - see `objectSchema`.
 * @returns the schema of an `auth` object (`IRunscopeAuth`); every key is UNCONFIRMED (`shape:step.auth`).
 */
const authSchema = (isLenient: boolean): SchemaObject =>
  objectSchema(isLenient, {
    auth_type: text,
    username: text,
    password: text,
    consumer_key: text,
    consumer_secret: text,
    token_secret: text,
    signature_method: text,
    access_token: text,
  });

/**
 * @param isLenient - see `objectSchema`.
 * @returns the schema of `scripts` and `before_scripts`: each entry is the script text, as a real export writes it,
 *   or a `{ value }` object, as the example gist writes it (`IRunscopeScript`).
 */
const scriptListSchema = (isLenient: boolean): SchemaObject => ({
  type: 'array',
  items: { anyOf: [text, objectSchema(isLenient, { value: text }, ['value'])] },
});

/**
 * @param isLenient - see `objectSchema`.
 * @param isEmbedded - `true` for a step inside a condition: it lists no `steps`, as a condition holds no condition.
 * @returns the schema of one step (`IRunscopeStep`).
 */
const stepSchema = (isLenient: boolean, isEmbedded = false): SchemaObject =>
  objectSchema(
    isLenient,
    {
      step_type: text,
      method: text,
      url: text,
      note: text,
      body: text,
      form: listMap,
      multipart_form: {
        type: ['array', 'null'],
        items: objectSchema(isLenient, { name: text, value: text }),
      },
      args: { ...listMap, type: ['object', 'null'] },
      auth: authSchema(isLenient),
      'auth.username': text,
      'auth.password': text,
      headers: headerMap,
      fragment: text,
      skipped: { type: 'boolean' },
      duration: { type: 'number' },
      left_value: text,
      comparison: text,
      right_value: nullableText,
      ...(!isEmbedded && { steps: { type: 'array', items: stepSchema(isLenient, true) } }),
      variables: {
        type: 'array',
        items: objectSchema(isLenient, { source: text, property: text, name: nullableText }, [
          'source',
          'name',
        ]),
      },
      assertions: {
        type: 'array',
        items: objectSchema(
          isLenient,
          {
            source: text,
            comparison: text,
            property: text,
            value: { type: ['string', 'number', 'null'] },
          },
          ['source', 'comparison'],
        ),
      },
      scripts: scriptListSchema(isLenient),
      before_scripts: scriptListSchema(isLenient),
      test_uuid: text,
      bucket_key: text,
      environment_uuid: text,
      use_parent_environment: { type: 'boolean' },
      params: { type: 'array' },
      trigger_token: nullableText,
    },
    ['step_type'],
  );

/**
 * @param isLenient - see `objectSchema`.
 * @returns the schema of a Runscope test export (raw 10 section 1.4).
 */
const testExportSchema = (isLenient: boolean): SchemaObject =>
  objectSchema(
    isLenient,
    {
      id: text,
      name: text,
      version: { type: ['string', 'number'] },
      exported_at: { type: 'number' },
      description: nullableText,
      trigger_url: text,
      steps: { type: 'array', items: stepSchema(isLenient) },
    },
    ['name', 'steps'],
  );

/**
 * @param isLenient - see `objectSchema`.
 * @returns the schema of a Runscope environment (raw 10 section 1.2). Its export shape is UNCONFIRMED, so the one key
 *   required is `initial_variables`, the key appendix F.1 step 1 names.
 */
const environmentSchema = (isLenient: boolean): SchemaObject =>
  objectSchema(
    isLenient,
    {
      id: text,
      name: text,
      initial_variables: textMap,
      script: text,
      script_library: textList,
      pre_request_scripts: textList,
      post_response_scripts: textList,
      retry_on_failure: { type: 'boolean' },
      stop_on_failure: { type: 'boolean' },
      verify_ssl: { type: 'boolean' },
      preserve_cookies: { type: 'boolean' },
      parent_environment_id: text,
      headers: listMap,
      auth: authSchema(isLenient),
      client_certificate: objectSchema(isLenient, { certificate: text, private_key: text }),
      regions: textList,
      remote_agents: { type: 'array', items: objectSchema(isLenient, { uuid: text }) },
      emails: objectSchema(isLenient, {
        notify_on: text,
        notify_threshold: { type: 'number' },
        notify_all: { type: 'boolean' },
        recipients: {
          type: 'array',
          items: objectSchema(isLenient, { id: text, name: text, email: text }),
        },
      }),
      webhooks: textList,
      integrations: {
        type: 'array',
        items: objectSchema(isLenient, {
          id: text,
          description: text,
          integration_type: text,
          webhook_url: text,
        }),
      },
    },
    ['initial_variables'],
  );

/**
 * @param isLenient - see `objectSchema`.
 * @returns the schema of a Runscope schedule (`IRunscopeSchedule`). Every key is UNCONFIRMED (`shape:schedules`);
 *   one of `interval` and `cron` is required, which tells a schedule list from a test list.
 */
const scheduleSchema = (isLenient: boolean): SchemaObject => ({
  ...objectSchema(isLenient, {
    schedule_uuid: text,
    environment_id: text,
    note: text,
    interval: text,
    cron: text,
  }),
  anyOf: [{ required: ['interval'] }, { required: ['cron'] }],
});

/** The test export schema, extra fields allowed. */
const lenientTestExport = testExportSchema(true);

/** The environment schema, extra fields allowed. */
const lenientEnvironment = environmentSchema(true);

/** A list of schedules, extra fields allowed. */
const lenientScheduleList: SchemaObject = { type: 'array', items: scheduleSchema(true) };

/** The API's bucket body; its keys are UNCONFIRMED (`IRunscopeBucket`). */
const runscopeBucketSchema: SchemaObject = {
  type: 'object',
  required: ['key'],
  properties: { key: text, name: text },
};

/** One entry of the API's test list; its keys are UNCONFIRMED (`IRunscopeTestSummary`). */
const runscopeTestSummarySchema: SchemaObject = {
  type: 'object',
  required: ['id'],
  properties: { id: text, name: text },
};

/** `verbose` keeps each error's data, so the reader can pass over an unlisted key that holds nothing. */
const ajv = new Ajv({ allErrors: true, allowUnionTypes: true, verbose: true });

/**
 * Narrows a parsed export file: a test export, an array of them, an environment, or an array of schedules
 * (`IRunscopeExportFile`).
 */
export const validateRunscopeExportFile: ValidateFunction<IRunscopeExportFile> =
  ajv.compile<IRunscopeExportFile>({
    anyOf: [
      { type: 'array', items: lenientTestExport },
      lenientTestExport,
      lenientEnvironment,
      lenientScheduleList,
    ],
  });

/**
 * Validate a record with `additionalProperties: false`, so `errors` lists each unlisted key. For a test export.
 */
export const validateStrictRunscopeTestExport: ValidateFunction = ajv.compile(
  testExportSchema(false),
);

/** As `validateStrictRunscopeTestExport`, for an array of test exports. */
export const validateStrictRunscopeTestExportList: ValidateFunction = ajv.compile({
  type: 'array',
  items: testExportSchema(false),
});

/** As `validateStrictRunscopeTestExport`, for an environment. */
export const validateStrictRunscopeEnvironment: ValidateFunction = ajv.compile(
  environmentSchema(false),
);

/** As `validateStrictRunscopeTestExport`, for an array of schedules. */
export const validateStrictRunscopeScheduleList: ValidateFunction = ajv.compile({
  type: 'array',
  items: scheduleSchema(false),
});

/** Narrows a test's detail from the API (`IRunscopeTestExport`). */
export const validateRunscopeTestExport: ValidateFunction<IRunscopeTestExport> =
  ajv.compile<IRunscopeTestExport>(lenientTestExport);

/** Narrows the API's list of environments of a bucket (`IRunscopeEnvironment[]`). */
export const validateRunscopeEnvironmentList: ValidateFunction<IRunscopeEnvironment[]> =
  ajv.compile<IRunscopeEnvironment[]>({ type: 'array', items: lenientEnvironment });

/** Narrows the API's bucket body (`IRunscopeBucket`). */
export const validateRunscopeBucket: ValidateFunction<IRunscopeBucket> =
  ajv.compile<IRunscopeBucket>(runscopeBucketSchema);

/** Narrows the API's list of a bucket's tests (`IRunscopeTestSummary[]`). */
export const validateRunscopeTestSummaryList: ValidateFunction<IRunscopeTestSummary[]> =
  ajv.compile<IRunscopeTestSummary[]>({ type: 'array', items: runscopeTestSummarySchema });

/** Narrows the API's list of a test's schedules (`IRunscopeSchedule[]`). */
export const validateRunscopeScheduleList: ValidateFunction<IRunscopeSchedule[]> =
  ajv.compile<IRunscopeSchedule[]>(lenientScheduleList);
