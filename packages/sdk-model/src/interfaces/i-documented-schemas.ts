import type { IDocumentedSchema } from './i-documented-schema.js';
import type { TypeReference } from './i-type-reference.js';

/**
 * The spec's schemas only the documentation shows: the bodies of error responses and the envelopes of unwrapped
 * responses (F45, R68).
 *
 * @remarks
 * No SDK writes them, so no SDK build pays for them (R76): each is typed when it is first asked for, and once. A type
 * built here names every schema with parts of its own that it refers to, as a model reference, and never writes it out:
 * the name is a declared model's, or one {@link findSchema} knows.
 */
export interface IDocumentedSchemas {
  /**
   * Types the schema at a pointer, as a response sends it.
   *
   * @param schemaPointer - its JSON pointer, as an error response or an envelope gives it.
   * @returns the type; `null` when the spec has no schema there.
   */
  buildType(schemaPointer: string): TypeReference | null;

  /**
   * Finds what a schema that is no model of the SDK consists of.
   *
   * @param name - the name a type built here refers to it by.
   * @returns the schema, or `null` for a name this did not give, such as a declared model's.
   */
  findSchema(name: string): IDocumentedSchema | null;

  /**
   * Reads how a parameter's list or object is written into the request, when that is not OpenAPI's default way for its
   * place.
   *
   * @param parameterPointer - the parameter's JSON pointer.
   * @returns the keywords, such as `style: form, explode: false`; `null` for the default way, and for a parameter
   *   written with `content`.
   */
  readParameterStyle(parameterPointer: string): string | null;
}
