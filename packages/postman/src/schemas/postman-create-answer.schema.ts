import type { JSONSchemaType } from 'ajv';

import type { IPostmanCreateAnswerCollection } from '../interfaces/i-postman-create-answer.js';

/** The schema of the `collection` `POST /collections` returns, narrowed to its identifiers. */
export const postmanCreateAnswerSchema: JSONSchemaType<IPostmanCreateAnswerCollection> = {
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string', minLength: 1 },
    uid: { type: 'string', nullable: true },
  },
};
