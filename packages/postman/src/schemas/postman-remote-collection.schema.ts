import type { SchemaObject } from 'ajv';

import type { TPostmanAuthType } from '../interfaces/i-postman-auth.js';

/** The auth types of the Postman collection v2.1 schema, which `IPostmanAuth.type` lists: their settings are checked. */
const authTypes: readonly TPostmanAuthType[] = [
  'apikey',
  'awsv4',
  'basic',
  'bearer',
  'digest',
  'edgegrid',
  'hawk',
  'noauth',
  'oauth1',
  'oauth2',
  'ntlm',
];

/** A list of variables: each is keyed by `key`, which the merge compares. */
const variableListSchema: SchemaObject = {
  type: 'array',
  items: { type: 'object', properties: { key: { type: 'string' } } },
};

/** A list of saved responses: each is matched by `name` and keeps its `id`. */
const responseListSchema: SchemaObject = {
  type: 'array',
  items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
};

/** A list of scripts: each names when it runs. */
const eventListSchema: SchemaObject = {
  type: 'array',
  items: { type: 'object', required: ['listen'], properties: { listen: { type: 'string' } } },
};

/**
 * An auth block in the `IPostmanAuth` shape, or `null`: a `type`, and a known type's settings as a variable list.
 *
 * @remarks
 * `type` is any string, not the v2.1 list: a team's own request or folder may use an auth the app offers beyond it
 * (JWT Bearer, ASAP), and push carries it over as it is rather than failing every push (fix round 2).
 */
const authSchema: SchemaObject = {
  type: ['object', 'null'],
  required: ['type'],
  properties: {
    type: { type: 'string' },
    ...Object.fromEntries(authTypes.map((authType) => [authType, variableListSchema])),
  },
};

/** The URL of a remote request: the path the merge keys it by. */
const remoteUrlSchema: SchemaObject = {
  type: 'object',
  properties: { path: { type: 'array', items: { type: 'string' } } },
};

/** The request of a remote item: its verb and URL key it, the rest is compared and carried over as it is. */
const remoteRequestSchema: SchemaObject = {
  type: 'object',
  properties: { method: { type: 'string' }, url: remoteUrlSchema, auth: authSchema },
};

/** Where the root schema keeps the item schema, for a folder's children to refer to. */
const remoteItemPointer = '#/properties/item/items';

/** One remote item, a folder or a request; a folder's children are checked by a `$ref` back to the root's item schema. */
const remoteItemSchema: SchemaObject = {
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string', minLength: 1 },
    name: { type: 'string' },
    variable: variableListSchema,
    event: eventListSchema,
    item: { type: 'array', items: { $ref: remoteItemPointer } },
    request: remoteRequestSchema,
    response: responseListSchema,
    auth: authSchema,
  },
};

/** The remote collection's `info`. */
const remoteInfoSchema: SchemaObject = {
  type: 'object',
  required: ['_postman_id', 'name'],
  properties: {
    _postman_id: { type: 'string', minLength: 1 },
    uid: { type: 'string' },
    name: { type: 'string' },
    schema: { type: 'string' },
    updatedAt: { type: 'string' },
  },
};

/**
 * The schema of the `collection` `GET /collections/{id}` returns, narrowed to what push's merge reads (design 2,
 * §5.1, §6). Extra properties are allowed and kept; compile it with `ajv.compile<IPostmanRemoteCollection>`.
 *
 * @remarks
 * Typed `SchemaObject`, not `JSONSchemaType`, which cannot type the `JsonValue` fields (descriptions, headers,
 * bodies) the merge carries over, as in the `monitor` package. The fields the merge reads are checked for their kind:
 * IDs and names, the verb and path, each variable's `key`, each response's `id` and `name`, each script's `listen`,
 * and the auth in the `IPostmanAuth` shape (any `type` string). A description, a header or a body is any JSON
 * value. A request or URL Postman returns as a plain string is refused (UNCONFIRMED whether Postman ever does;
 * checked at task 1416).
 */
export const postmanRemoteCollectionSchema: SchemaObject = {
  type: 'object',
  required: ['info', 'item'],
  properties: {
    info: remoteInfoSchema,
    item: { type: 'array', items: remoteItemSchema },
    event: eventListSchema,
    variable: variableListSchema,
    auth: authSchema,
  },
};
