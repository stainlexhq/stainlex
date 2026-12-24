import { describe, expect, it } from 'vitest';

import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** The config: one `things` resource whose `list` method the spec's operation binds. */
const thingsConfig = `organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  things:
    methods:
      list: get /things
      create: post /things
`;

/** A spec whose `get /things` has one query parameter and whose `post /things` has a body. */
const thingsSpec = `openapi: 3.1.0
info: { title: Things, version: 1.0.0 }
paths:
  /things:
    get:
      parameters:
        - { name: own, in: query, example: from-parameter, schema: { type: string, example: from-schema } }
        - { name: schemaOnly, in: query, schema: { type: string, example: from-schema } }
        - { name: first, in: query, schema: { type: string, examples: [one, two] } }
        - { name: none, in: query, schema: { type: string } }
      responses: { '204': { description: ok } }
    post:
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                bucket: { type: string, example: my-data-bucket }
                plain: { type: string }
                ref: { $ref: '#/components/schemas/BucketName' }
                own: { $ref: '#/components/schemas/BucketName', example: own-wins }
      responses: { '204': { description: ok } }
components:
  schemas:
    BucketName: { type: string, example: ref-bucket }
`;

describe('the example a parameter and a property carry (M2c task 123)', () => {
  it('reads the Parameter Object example, else the schema example, else the first of examples, else null', async () => {
    const { model } = await buildInlineSdkModel(thingsSpec, thingsConfig);
    const examples = model.resources[0]?.methods
      .find(({ name }) => name === 'list')
      ?.parameters.map(({ wireName, example }) => [wireName, example]);

    expect(examples).toEqual([
      ['first', 'one'],
      ['none', null],
      ['own', 'from-parameter'],
      ['schemaOnly', 'from-schema'],
    ]);
  });

  it('gives a body field its property’s example, through a $ref when it has none of its own', async () => {
    const { model } = await buildInlineSdkModel(thingsSpec, thingsConfig);
    const examples = model.resources[0]?.methods
      .find(({ name }) => name === 'create')
      ?.parameters.map(({ wireName, example }) => [wireName, example]);

    expect(examples).toEqual([
      ['bucket', 'my-data-bucket'],
      ['own', 'own-wins'],
      ['plain', null],
      ['ref', 'ref-bucket'],
    ]);
  });
});
