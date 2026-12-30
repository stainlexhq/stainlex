import type { SchemaObject } from 'ajv';

import { openapi31Version } from '../constants/spec-version.constant.js';

/** A value of any JSON kind: an extension whose shape its read site checks (`IOpenApiSchema`). */
const anyJson: SchemaObject = {};

/** A non-negative integer, as every OpenAPI length and count is. */
const count: SchemaObject = { type: 'integer', minimum: 0 };

/**
 * The JSON Schema for an OpenAPI schema object, held by reference under `$defs/schema`.
 *
 * @remarks
 * Recursive, with `$ref` back to itself, which Ajv's `JSONSchemaType` cannot express. It is
 * therefore a plain `SchemaObject`, compiled as a type guard for `IOpenApiSchema`, and the two are
 * kept aligned by hand: every key of `IOpenApiSchema` is listed here, which
 * `openapi-document.schema.spec.ts` checks. Each OpenAPI key has the interface's type; each
 * extension is plain JSON, as the interface types it, and is checked where it is read.
 */
const schemaDefinition: SchemaObject = {
  type: 'object',
  properties: {
    $ref: { type: 'string' },
    type: { type: ['string', 'array'], items: { type: 'string' } },
    format: { type: 'string' },
    contentMediaType: { type: 'string' },
    nullable: { type: 'boolean' },
    description: { type: 'string' },
    enum: { type: 'array' },
    required: { type: 'array', items: { type: 'string' } },
    properties: { type: 'object', additionalProperties: { $ref: '#/$defs/schemaNode' } },
    items: { $ref: '#/$defs/schemaNode' },
    additionalProperties: { $ref: '#/$defs/schemaNode' },
    propertyNames: { $ref: '#/$defs/schemaNode' },
    allOf: { type: 'array', items: { $ref: '#/$defs/schemaNode' } },
    anyOf: { type: 'array', items: { $ref: '#/$defs/schemaNode' } },
    oneOf: { type: 'array', items: { $ref: '#/$defs/schemaNode' } },
    discriminator: { $ref: '#/$defs/discriminator' },
    title: { type: 'string' },
    const: anyJson,
    minimum: { type: 'number' },
    maximum: { type: 'number' },
    exclusiveMinimum: { type: ['boolean', 'number'] },
    exclusiveMaximum: { type: ['boolean', 'number'] },
    minLength: count,
    maxLength: count,
    pattern: { type: 'string' },
    minItems: count,
    maxItems: count,
    uniqueItems: { type: 'boolean' },
    minProperties: count,
    maxProperties: count,
    not: { $ref: '#/$defs/schemaNode' },
    readOnly: { type: 'boolean' },
    writeOnly: { type: 'boolean' },
    deprecated: { type: 'boolean' },
    default: anyJson,
    example: anyJson,
    examples: anyJson,
    'x-stainless-variantName': anyJson,
    'x-stainless-renameMap': anyJson,
    'x-stainless-enum-deprecations': anyJson,
    'x-stainless-const': anyJson,
    'x-stainless-any': anyJson,
    'x-stainless-model': anyJson,
    'x-stainless-skip': anyJson,
    'x-stainless-model-skip': anyJson,
    'x-stainless-model-only': anyJson,
    'x-stainless-deprecation-message': anyJson,
    'x-stainless-param': anyJson,
    'x-enum-descriptions': anyJson,
    'x-stainless-override-schema': anyJson,
    'x-stainless-empty-object': anyJson,
    'x-stainless-nominal': anyJson,
    'x-stainless-pagination-property': anyJson,
    'x-stainless-naming': anyJson,
    'x-stainless-typescript-use-array-suffix': anyJson,
    'x-stainless-go-rename-response-model': anyJson,
    'x-stainless-terraform-configurability': anyJson,
    'x-stainless-collection-type': anyJson,
    'x-stainless-terraform-always-send': anyJson,
    'x-stainless-cli-data-alias': anyJson,
  },
};

/** How a `oneOf` or `anyOf` picks its variant (`IOpenApiDiscriminator`). */
const discriminatorDefinition: SchemaObject = {
  type: 'object',
  properties: {
    propertyName: { type: 'string' },
    mapping: { type: 'object', additionalProperties: { type: 'string' } },
  },
};

/**
 * A schema in a nested position: the boolean schema of OpenAPI 3.1, or a schema object.
 *
 * @remarks
 * `if`/`then` rather than `anyOf`, so an invalid nested schema reports its own problems and not a
 * misleading "must be boolean" for the branch it was never meant to match.
 */
const schemaNodeDefinition: SchemaObject = {
  type: ['boolean', 'object'],
  if: { type: 'object' },
  then: { $ref: '#/$defs/schema' },
};

const mediaTypeMapDefinition: SchemaObject = {
  type: 'object',
  additionalProperties: {
    type: 'object',
    properties: { schema: { $ref: '#/$defs/schema' } },
  },
};

const parameterDefinition: SchemaObject = {
  type: 'object',
  properties: {
    $ref: { type: 'string' },
    name: { type: 'string' },
    in: { type: 'string' },
    required: { type: 'boolean' },
    description: { type: 'string' },
    schema: { $ref: '#/$defs/schema' },
    content: { $ref: '#/$defs/mediaTypeMap' },
  },
};

const requestBodyDefinition: SchemaObject = {
  type: 'object',
  properties: {
    $ref: { type: 'string' },
    description: { type: 'string' },
    required: { type: 'boolean' },
    content: { $ref: '#/$defs/mediaTypeMap' },
  },
};

const responseDefinition: SchemaObject = {
  type: 'object',
  properties: {
    $ref: { type: 'string' },
    description: { type: 'string' },
    content: { $ref: '#/$defs/mediaTypeMap' },
  },
};

const operationDefinition: SchemaObject = {
  type: 'object',
  properties: {
    operationId: { type: 'string' },
    summary: { type: 'string' },
    description: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    deprecated: { type: 'boolean' },
    parameters: { type: 'array', items: { $ref: '#/$defs/parameter' } },
    requestBody: { $ref: '#/$defs/requestBody' },
    responses: {
      type: 'object',
      patternProperties: { '^x-': {} },
      additionalProperties: { $ref: '#/$defs/response' },
    },
  },
};

const pathItemDefinition: SchemaObject = {
  type: 'object',
  properties: {
    parameters: { type: 'array', items: { $ref: '#/$defs/parameter' } },
    get: { $ref: '#/$defs/operation' },
    put: { $ref: '#/$defs/operation' },
    post: { $ref: '#/$defs/operation' },
    delete: { $ref: '#/$defs/operation' },
    options: { $ref: '#/$defs/operation' },
    head: { $ref: '#/$defs/operation' },
    patch: { $ref: '#/$defs/operation' },
    trace: { $ref: '#/$defs/operation' },
  },
};

const securitySchemeDefinition: SchemaObject = {
  type: 'object',
  if: { required: ['$ref'] },
  else: { required: ['type'] },
  properties: {
    $ref: { type: 'string' },
    type: { type: 'string' },
    description: { type: 'string' },
    scheme: { type: 'string' },
    bearerFormat: { type: 'string' },
    name: { type: 'string' },
    in: { type: 'string' },
  },
};

/**
 * Every definition the document schema refers to, shared with the schema-object guard.
 */
export const openApiDefinitions: SchemaObject = {
  schema: schemaDefinition,
  discriminator: discriminatorDefinition,
  schemaNode: schemaNodeDefinition,
  mediaTypeMap: mediaTypeMapDefinition,
  parameter: parameterDefinition,
  requestBody: requestBodyDefinition,
  response: responseDefinition,
  operation: operationDefinition,
  pathItem: pathItemDefinition,
  securityScheme: securitySchemeDefinition,
};

/**
 * The JSON Schema for the typed subset of an OpenAPI 3.0 or 3.1 document (`IOpenApiDocument`).
 *
 * @remarks
 * Open on purpose: keys outside the subset (`x-*`) are allowed, because the
 * subset grows feature by feature, and `x-` keys under `paths` and `responses` are extensions, not
 * paths or status codes. `webhooks` is checked only in a 3.1 document, where it is a plain map of
 * names to path items, so an `x-` name is a webhook like any other (F17); a 3.0 document has no
 * such field, so its `webhooks` is neither checked nor read. What it does check is that every key it does list has the type
 * `IOpenApiDocument` claims, which is what lets Ajv narrow the parsed `unknown` without a cast.
 * Unlike `JSONSchemaType`, a plain schema cannot be checked against the interface by the compiler,
 * so the two must change together.
 */
export const openApiDocumentSchema: SchemaObject = {
  type: 'object',
  required: ['openapi', 'info'],
  properties: {
    openapi: { type: 'string' },
    info: {
      type: 'object',
      // `version` is required by OpenAPI but optional here: D28 reports its absence as a Warning.
      required: ['title'],
      properties: {
        title: { type: 'string' },
        version: { type: 'string' },
        description: { type: 'string' },
      },
    },
    paths: {
      type: 'object',
      patternProperties: { '^x-': {} },
      additionalProperties: { $ref: '#/$defs/pathItem' },
    },
    components: {
      type: 'object',
      properties: {
        schemas: { type: 'object', additionalProperties: { $ref: '#/$defs/schema' } },
        parameters: { type: 'object', additionalProperties: { $ref: '#/$defs/parameter' } },
        requestBodies: { type: 'object', additionalProperties: { $ref: '#/$defs/requestBody' } },
        responses: { type: 'object', additionalProperties: { $ref: '#/$defs/response' } },
        securitySchemes: {
          type: 'object',
          additionalProperties: { $ref: '#/$defs/securityScheme' },
        },
      },
    },
    servers: {
      type: 'array',
      items: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string' },
          description: { type: 'string' },
          variables: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              required: ['default'],
              properties: {
                default: { type: 'string' },
                enum: { type: 'array', items: { type: 'string' } },
                description: { type: 'string' },
              },
            },
          },
        },
      },
    },
    security: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  if: {
    required: ['openapi'],
    properties: { openapi: { type: 'string', pattern: openapi31Version.source } },
  },
  then: {
    properties: {
      webhooks: { type: 'object', additionalProperties: { $ref: '#/$defs/pathItem' } },
    },
  },
  $defs: openApiDefinitions,
};

/**
 * The JSON Schema for one schema object, used as a type guard when a `$ref` is resolved.
 */
export const openApiSchemaObjectSchema: SchemaObject = {
  $ref: '#/$defs/schema',
  $defs: openApiDefinitions,
};

/**
 * The JSON Schema for the version fields, read before anything else so that a Swagger file is told
 * so instead of being rejected for lacking `openapi`.
 */
export const versionProbeSchema: SchemaObject = {
  type: 'object',
  properties: {
    openapi: { type: ['string', 'number'] },
    swagger: { type: ['string', 'number'] },
    swaggerVersion: { type: ['string', 'number'] },
  },
};

/**
 * Wraps a definition so that a node reached by `$ref` must be of its kind: a bare `$ref` (a hop in a
 * chain) passes, and any other node must satisfy `identifies`. The shared definitions stay open,
 * because an inline node that lacks its identifying key is a finding of its own, not a wrong target.
 */
function buildKindGuard(definition: string, identifies: SchemaObject): SchemaObject {
  return {
    type: 'object',
    allOf: [{ $ref: `#/$defs/${definition}` }, { if: { required: ['$ref'] }, else: identifies }],
    $defs: openApiDefinitions,
  };
}

/** Keys only a schema object has, so a node holding one is not a response. */
const schemaOnlyKeys = ['type', 'properties', 'items', 'allOf', 'oneOf', 'anyOf'];

/**
 * The JSON Schema for one parameter object, used as a type guard when a `$ref` is resolved: `in`
 * identifies a parameter, which no schema has.
 */
export const openApiParameterObjectSchema: SchemaObject = buildKindGuard('parameter', {
  required: ['in'],
});

/**
 * The JSON Schema for one security scheme object, used as a type guard when a `$ref` is resolved:
 * `type` identifies a scheme, which no other component has.
 */
export const openApiSecuritySchemeObjectSchema: SchemaObject = buildKindGuard('securityScheme', {
  required: ['type'],
});

/**
 * The JSON Schema for one request body object, used as a type guard when a `$ref` is resolved:
 * `content` identifies a request body, which no schema has.
 */
export const openApiRequestBodyObjectSchema: SchemaObject = buildKindGuard('requestBody', {
  required: ['content'],
});

/**
 * The JSON Schema for one response object, used as a type guard when a `$ref` is resolved: `content`
 * or `description` and none of the keys only a schema has (a schema may carry a `description`).
 */
export const openApiResponseObjectSchema: SchemaObject = buildKindGuard('response', {
  anyOf: [{ required: ['content'] }, { required: ['description'] }],
  not: { anyOf: schemaOnlyKeys.map((key) => ({ required: [key] })) },
});
