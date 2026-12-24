import type { IJsonObject } from '@stainlex/config';
import type { IOpenApiSchema, OpenApiSchemaNode } from '@stainlex/openapi';

/**
 * Tells whether a union entry is `{type: 'null'}`, or 3.1's `{type: ['null']}`: it makes the union
 * nullable rather than being a variant.
 *
 * @param entry - one `oneOf` or `anyOf` entry, as written, typed or as the extension scan reads it.
 * @returns `true` for a null entry; a `$ref` never is one.
 */
export const isNullSchema = (entry: OpenApiSchemaNode | IJsonObject): boolean => {
  if (typeof entry === 'boolean' || entry.$ref !== undefined) {
    return false;
  }
  const { type } = entry;
  return type === 'null' || (Array.isArray(type) && type.length === 1 && type[0] === 'null');
};

/**
 * Reads the description of a nullable inline schema's one variant, for a schema that has a
 * description of its own: `anyOf` or `oneOf` of exactly one inline schema (no `$ref`) and a null
 * entry (432-D). Without a description of its own, the variant's is not read: no pin shows it.
 *
 * @param schema - the property's schema, as written.
 * @returns the variant's description; `null` for any other schema, a variant without one, or a
 *   schema with no description of its own.
 */
export const readNullableVariantDescription = (schema: IOpenApiSchema): string | null => {
  const variants = (schema.anyOf ?? schema.oneOf ?? []).filter((entry) => !isNullSchema(entry));
  const [variant] = variants;
  if (schema.description === undefined || variants.length !== 1 || typeof variant !== 'object') {
    return null;
  }
  return variant.$ref === undefined ? (variant.description ?? null) : null;
};

/**
 * Finds the `$ref` of a nullable reference: an `anyOf` or `oneOf` of exactly one `$ref` and one
 * null entry.
 *
 * @param schema - the property's schema, as written.
 * @returns the reference; `null` for any other schema.
 */
export const findNullableReference = (schema: IOpenApiSchema): string | null =>
  findNullableEntryReference(schema.anyOf ?? schema.oneOf ?? []);

/**
 * Finds the `$ref` of a nullable reference from its `anyOf` or `oneOf` entries, typed or as the
 * spec walk reads them (`listOperationModelNames`): exactly one `$ref` and one null entry.
 *
 * @param entries - the union's entries.
 * @returns the reference; `null` for any other union.
 */
export const findNullableEntryReference = (
  entries: ReadonlyArray<OpenApiSchemaNode | IJsonObject>,
): string | null => {
  const references = entries.flatMap((entry) =>
    typeof entry !== 'boolean' && typeof entry.$ref === 'string' ? [entry.$ref] : [],
  );
  const nullCount = entries.filter((entry) => isNullSchema(entry)).length;
  const [reference] = references;
  return entries.length === 2 && nullCount === 1 && reference !== undefined ? reference : null;
};

/**
 * Tells whether a schema is itself nullable: `nullable: true`, a 3.1 `type` list holding `'null'`,
 * or a `oneOf` or `anyOf` with a null entry.
 *
 * @param schema - the schema, as the spec writes it.
 * @returns `true` for a nullable schema.
 * @remarks
 * A component that is itself nullable, and used only as object properties, is declared without
 * `null`, and each property takes it (parity round 5, task ants5; `nullable-component.constant.ts`): AN 0.85.0 writes `type BetaIterationsUsage = Array<…>` with
 * `iterations: BetaIterationsUsage | null` (`src/resources/beta/messages/messages.ts:1163,1572`),
 * hypeman-ts `interface GPUResourceStatus` with `gpu?: GPUResourceStatus | null`
 * (`src/resources/resources.ts:88,299`), anthropic-sdk-python 0.90.0 `BetaIterationsUsage =
 * List[…]` with `Optional[BetaIterationsUsage]`, and hypeman-go `api:"nullable"` at the use.
 */
export const isNullableSchema = (schema: IOpenApiSchema): boolean => {
  const { type } = schema;
  return (
    schema.nullable === true ||
    (Array.isArray(type) && type.includes('null')) ||
    [...(schema.oneOf ?? []), ...(schema.anyOf ?? [])].some(isNullSchema)
  );
};
