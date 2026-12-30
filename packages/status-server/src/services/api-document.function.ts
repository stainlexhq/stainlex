import { apiAnswerSchemas, referToAnswer } from '../constants/api-answer-schemas.constant.js';
import { apiComponentDocs, apiGroupDocs } from '../constants/api-component-docs.constant.js';
import { apiDoctorDocs } from '../constants/api-doctor-docs.constant.js';
import { apiDraftDocs, apiIncidentDocs } from '../constants/api-incident-docs.constant.js';
import { apiLinkedPageDocs } from '../constants/api-linked-page-docs.constant.js';
import { apiPreviewDocs } from '../constants/api-preview-docs.constant.js';
import { apiRefusalWords } from '../constants/api-refusal-words.constant.js';
import { apiRules } from '../constants/api-rules.constant.js';
import { apiSubscriberDocs } from '../constants/api-subscriber-docs.constant.js';
import { requestRates } from '../constants/request-rates.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiCallDoc, IApiResourceDoc } from '../interfaces/i-api-call-doc.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import type {
  IOpenApiDocument,
  IOpenApiMedia,
  IOpenApiOperation,
  IOpenApiParameter,
  IOpenApiReference,
  IOpenApiRequestBody,
  IOpenApiResponse,
  IOpenApiSchema,
} from '../interfaces/i-open-api-document.js';

const resources: readonly IApiResourceDoc[] = [
  ...[apiComponentDocs, apiGroupDocs, apiIncidentDocs, apiDraftDocs],
  ...[apiSubscriberDocs, apiLinkedPageDocs, apiPreviewDocs, apiDoctorDocs],
];

/** What the document begins with. It holds no address and no name of anybody's page. */
const intro =
  'Reads and changes a status page: its components, incidents, planned downtime, drafts and subscribers, and the other status pages it lists. Paths, names and shapes are those of the Statuspage REST API v1, so a script written for that needs a new address and a new key.';

/** The path of every call begins with the page. */
const pagePath = '/v1/pages/{page_id}';

const pageParameter: IOpenApiParameter = {
  ...{ name: 'page_id', in: 'path', required: true, schema: { type: 'string' } },
  ...{
    description:
      'The id of the status page. Your admin has one page, so `-` stands for its id too.',
    example: 'PAGE_ID',
  },
};

const repeatParameter: IOpenApiParameter = {
  ...{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string', maxLength: 255 } },
  description:
    'A word of your own for this one change. Sent again with the same word, it does nothing twice and answers with the first result.',
};

/** The name and the reason of each answer that says no, by its status. */
const refusals = {
  400: ['BadRequest', 'The call could not be read.'],
  401: ['Unauthorized', 'There is no key, or it has ended.'],
  403: [
    'Forbidden',
    'The key may not make this call, or the page was restored from a backup and no owner has confirmed it yet.',
  ],
  404: ['NotFound', 'The page, or what the address names, is not there.'],
  408: ['RequestTimeout', 'The body did not arrive in time.'],
  413: ['ContentTooLarge', 'The body is too large.'],
  422: ['UnprocessableContent', 'A value does not fit. Nothing was saved.'],
  429: ['TooManyRequests', 'The key made too many calls. Wait as long as `Retry-After` says.'],
  500: ['InternalServerError', 'Something went wrong on the server.'],
} as const;

type DocumentedRefusal = keyof typeof refusals;

const statuses = Object.keys(refusals).map((status) => Number(status) as DocumentedRefusal);

/** Those that only a call with a body can get. */
const bodyOnly: readonly number[] = [408, 413, 422];

/**
 * Finds the schema that a reference names.
 *
 * @param schema - a schema or a reference to one.
 * @returns the schema itself.
 */
export function resolveApiSchema(schema: IOpenApiSchema): IOpenApiSchema {
  const name = schema.$ref?.split('/').at(-1);
  const named: Readonly<Record<string, IOpenApiSchema>> = apiAnswerSchemas;
  return name === undefined ? schema : (named[name] ?? {});
}

/** The field that only the answer of a change has. */
const problemKey = 'publishing_problem';

/** The fields that only the answer of a change has, each with an example of a change that went well. */
const changeKeys: readonly string[] = [problemKey, 'people_told'];

/** What a change without an answer says in place of that field. */
const problemHeaders: IOpenApiResponse['headers'] = {
  [apiRules.problemHeader]: {
    description:
      'Only there when readers do not get what was saved: why, and what helps. The other changes say so in `publishing_problem`.',
    schema: { type: 'string' },
  },
};

/** @returns one value of a schema, made of the examples of its parts. Without the fields that only a change answers. */
function buildExample(schema: IOpenApiSchema): JsonValue {
  const { examples, properties, items } = resolveApiSchema(schema);
  if (examples !== undefined) {
    return examples[0] ?? null;
  }
  if (properties !== undefined) {
    return Object.fromEntries(
      Object.entries(properties)
        .filter(([key]) => !changeKeys.includes(key))
        .map(([key, part]) => [key, buildExample(part)]),
    );
  }
  return items === undefined ? null : [buildExample(items)];
}

/** @returns a body of an answer, with one example. */
function toMedia(schema: IOpenApiSchema, value = buildExample(schema)): IOpenApiMedia {
  return { schema, examples: { example: { summary: 'An example', value } } };
}

/** @returns what a call sends: the same as JSON and as a form. */
function toRequestBody({ body }: IApiCallDoc): { requestBody?: IOpenApiRequestBody } {
  if (body === undefined) {
    return {};
  }
  const examples = Object.fromEntries(
    Object.entries(body.examples).map(([summary, value]) => [
      summary.toLowerCase().replaceAll(' ', '-'),
      { summary, value },
    ]),
  );
  const media: IOpenApiMedia = { schema: body.schema, examples };
  return {
    requestBody: {
      required: body.isOptional !== true,
      content: { 'application/json': media, 'application/x-www-form-urlencoded': media },
    },
  };
}

/** @returns the answers that say no which this call can give. */
function listRefusals({
  body,
  otherRefusals = [],
}: IApiCallDoc): Record<string, IOpenApiReference> {
  const possible = statuses.filter(
    (status) => body !== undefined || !bodyOnly.includes(status) || otherRefusals.includes(status),
  );
  return Object.fromEntries(
    possible.map((status) => [
      String(status),
      { $ref: `#/components/responses/${refusals[status][0]}` },
    ]),
  );
}

/** Describes the answer of a call that did its work. */
function toAnswer(
  { schema, text: description }: IApiCallDoc['answer'],
  isChange: boolean,
): IOpenApiResponse {
  if (schema === undefined) return { description, headers: problemHeaders };
  const example = buildExample(schema);
  const answered = changeKeys.filter((key) => key in (resolveApiSchema(schema).properties ?? {}));
  const value = isChange
    ? { ...(example as IJsonObject), ...Object.fromEntries(answered.map((key) => [key, null])) }
    : example;
  return { description, content: { 'application/json': toMedia(schema, value) } };
}

function toOperation(call: IApiCallDoc, tag: string): IOpenApiOperation {
  const { answer, scope } = call;
  const isChange = scope !== RouteScope.read && call.method !== 'get';
  return {
    ...{ operationId: call.id, tags: [tag], summary: call.title, description: call.text },
    'x-key-scope': scope,
    parameters: [pageParameter, ...(call.parameters ?? []), ...(isChange ? [repeatParameter] : [])],
    ...toRequestBody(call),
    responses: { [String(answer.status)]: toAnswer(answer, isChange), ...listRefusals(call) },
  };
}

/** @returns the answer for a status that says no. */
function toRefusal(status: DocumentedRefusal): IOpenApiResponse {
  return {
    description: refusals[status][1],
    ...(status === 429
      ? {
          headers: {
            'Retry-After': {
              description: 'How many seconds to wait.',
              schema: { type: 'integer' },
            },
          },
        }
      : {}),
    content: {
      'application/json': toMedia(referToAnswer('Error'), { message: apiRefusalWords[status] }),
    },
  };
}

/** @returns the calls, by path and method. */
function buildPaths(): IOpenApiDocument['paths'] {
  const paths: Record<string, IOpenApiDocument['paths'][string]> = {};
  for (const { name, calls } of resources) {
    for (const call of calls) {
      const path = `${pagePath}${call.path}`;
      paths[path] = { ...paths[path], [call.method]: toOperation(call, name) };
    }
  }
  return paths;
}

/**
 * Builds the OpenAPI document of the API from what is written about each call (F50, D264). It is the same for every page, and
 * the only source of the screen "API", its download and the reference in the public docs.
 *
 * @returns the document.
 */
export function buildApiDocument(): IOpenApiDocument {
  const { maxRequests } = requestRates[RouteLimit.api];
  return {
    openapi: '3.1.0',
    info: {
      title: 'Status page API',
      version: '1.0.0',
      description: `${intro} A key may make ${String(maxRequests)} calls a minute.`,
    },
    servers: [
      {
        url: 'https://status-admin.example.com',
        description: 'Put the address of your admin here.',
      },
    ],
    security: [{ apiKey: [] }],
    tags: resources.map(({ name, text }) => ({ name, description: text })),
    paths: buildPaths(),
    components: {
      securitySchemes: {
        apiKey: {
          ...{ type: 'http', scheme: 'bearer' },
          description:
            'An API key, which an owner of the page makes. `Authorization: OAuth <key>`, as Statuspage has it, works too.',
        },
      },
      schemas: apiAnswerSchemas,
      responses: Object.fromEntries(
        statuses.map((status) => [refusals[status][0], toRefusal(status)]),
      ),
    },
  };
}
