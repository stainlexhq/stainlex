import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';

/**
 * Describes an object of an answer.
 *
 * @param description - what it is.
 * @param properties - its keys.
 * @returns the schema of an object whose keys are all there in every answer.
 */
export function describeWhole(
  description: string,
  properties: Readonly<Record<string, IOpenApiSchema>>,
): IOpenApiSchema {
  return { type: 'object', description, properties, required: Object.keys(properties) };
}

/**
 * Describes a text of an answer.
 *
 * @param description - what it says.
 * @param example - one such text.
 * @returns the schema.
 */
export function describeText(description: string, example: string): IOpenApiSchema {
  return { type: 'string', description, examples: [example] };
}
