import { describe, expect, it } from 'vitest';

import type { IOpenApiSchema } from '../interfaces/i-openapi-schema.js';
import { openApiDefinitions } from './openapi-document.schema.js';

/**
 * Every key `IOpenApiSchema` declares. `satisfies` makes the compiler fail when the interface gains
 * a key this list lacks, so the comparison below always covers the whole interface.
 */
const interfaceKeys = {
  $ref: true,
  type: true,
  format: true,
  contentMediaType: true,
  nullable: true,
  description: true,
  enum: true,
  required: true,
  properties: true,
  items: true,
  additionalProperties: true,
  propertyNames: true,
  allOf: true,
  anyOf: true,
  oneOf: true,
  discriminator: true,
  title: true,
  const: true,
  minimum: true,
  maximum: true,
  exclusiveMinimum: true,
  exclusiveMaximum: true,
  minLength: true,
  maxLength: true,
  pattern: true,
  minItems: true,
  maxItems: true,
  uniqueItems: true,
  minProperties: true,
  maxProperties: true,
  not: true,
  readOnly: true,
  writeOnly: true,
  'x-stainless-variantName': true,
  'x-stainless-renameMap': true,
  'x-stainless-enum-deprecations': true,
  'x-stainless-const': true,
  'x-stainless-any': true,
  deprecated: true,
  'x-stainless-model': true,
  'x-stainless-skip': true,
  'x-stainless-model-skip': true,
  'x-stainless-model-only': true,
  'x-stainless-deprecation-message': true,
  'x-stainless-param': true,
  'x-enum-descriptions': true,
  default: true,
  example: true,
  examples: true,
  'x-stainless-override-schema': true,
  'x-stainless-empty-object': true,
  'x-stainless-nominal': true,
  'x-stainless-pagination-property': true,
  'x-stainless-naming': true,
  'x-stainless-typescript-use-array-suffix': true,
  'x-stainless-go-rename-response-model': true,
  'x-stainless-terraform-configurability': true,
  'x-stainless-collection-type': true,
  'x-stainless-terraform-always-send': true,
  'x-stainless-cli-data-alias': true,
} satisfies Record<keyof IOpenApiSchema, true>;

describe('the OpenAPI schema-object guard', () => {
  it('lists exactly the keys IOpenApiSchema declares, so the guard checks every key it narrows to', () => {
    const schemaDefinition: unknown = openApiDefinitions.schema;
    const guardedKeys =
      typeof schemaDefinition === 'object' &&
      schemaDefinition !== null &&
      'properties' in schemaDefinition &&
      typeof schemaDefinition.properties === 'object' &&
      schemaDefinition.properties !== null
        ? Object.keys(schemaDefinition.properties)
        : [];

    expect(guardedKeys.toSorted()).toEqual(Object.keys(interfaceKeys).toSorted());
  });
});
