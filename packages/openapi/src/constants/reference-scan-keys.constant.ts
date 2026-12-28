/**
 * The keys whose value maps names the spec's author chose to nodes. The names are never read as
 * keywords, so a property named `default` is a schema, not a default value.
 */
export const namedNodeKeys: ReadonlySet<string> = new Set([
  'paths',
  'webhooks',
  'callbacks',
  'responses',
  'content',
  'headers',
  'links',
  'encoding',
  'examples',
  'variables',
  'schemas',
  'parameters',
  'requestBodies',
  'securitySchemes',
  'pathItems',
  'properties',
  'patternProperties',
  'dependentSchemas',
  '$defs',
  'definitions',
]);

/** The {@link namedNodeKeys} whose map may hold `x-` extensions beside the names. */
export const extensibleNodeKeys: ReadonlySet<string> = new Set(['paths', 'responses', 'callbacks']);

/** The keywords whose value is the author's data, so a `$ref` inside is a value, not a reference. */
export const literalValueKeys: ReadonlySet<string> = new Set([
  'example',
  'value',
  'default',
  'enum',
  'const',
]);
