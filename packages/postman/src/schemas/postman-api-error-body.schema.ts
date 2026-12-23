import type { JSONSchemaType } from 'ajv';

import type { IPostmanApiErrorBody } from '../interfaces/i-postman-api-error-body.js';

/** The schema of a Postman API error body, narrowed to the error's `name` and `title`. */
export const postmanApiErrorBodySchema: JSONSchemaType<IPostmanApiErrorBody> = {
  type: 'object',
  required: [],
  properties: {
    error: {
      type: 'object',
      required: [],
      properties: {
        name: { type: 'string', nullable: true },
        title: { type: 'string', nullable: true },
      },
      nullable: true,
    },
  },
};
