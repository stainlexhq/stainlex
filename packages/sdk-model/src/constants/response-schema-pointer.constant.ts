import type { IOpenApiSchema, SpecPointerService } from '@stainlex/openapi';

/**
 * Points at a response's schema for the documentation, which types it when it is asked for (R76).
 *
 * @param schema - the schema as the response has it.
 * @param location - the pointer segments of where it is written.
 * @param specPointerService - writes the pointer.
 * @returns the JSON pointer: the target's when the schema is a `$ref` in this spec, so the responses that share a
 *   schema share its pointer.
 */
export const toResponseSchemaPointer = (
  schema: IOpenApiSchema,
  location: readonly string[],
  specPointerService: SpecPointerService,
): string =>
  schema.$ref?.startsWith('#') === true
    ? schema.$ref.slice(1)
    : specPointerService.format(location);
