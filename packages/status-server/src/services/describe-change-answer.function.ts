import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';

/** @returns the shape of a thing, with what only the answer of a call that changed it has. */
export function withProblem(schema: IOpenApiSchema): IOpenApiSchema {
  const publishing_problem: IOpenApiSchema = {
    type: ['string', 'null'],
    description:
      'Only in the answer of a call that changes the page: why readers do not get what was saved, and what helps. It speaks when the server runs on an old copy of the database, when a restored page waits for its owner, and when publishing has failed. Else it is `null`, and readers see the change in about a minute.',
    examples: [null],
  };
  return { ...schema, properties: { ...schema.properties, publishing_problem } };
}

/** @returns the shape of an incident, with how many people are told of the change that the call made. */
export function withPeopleTold(schema: IOpenApiSchema): IOpenApiSchema {
  const people_told: IOpenApiSchema = {
    type: ['integer', 'null'],
    description:
      'Only in the answer of a call that changes an incident: how many people get an email about the change, 0 for nobody. It is `null` while no status update goes out by email.',
    examples: [null],
  };
  return { ...schema, properties: { ...schema.properties, people_told } };
}
