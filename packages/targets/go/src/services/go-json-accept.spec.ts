import { describe, expect, it } from 'vitest';

import { GoSurface } from '../enums/go-surface.enum.js';
import {
  buildShapeModel,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/** Two responses: one of a JSON type of its own, one of `application/json`. */
const spec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /users/{id}:
    get:
      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
      responses: { '200': { description: ok, content: { application/scim+json: { schema: { $ref: '#/components/schemas/User' } } } } }
    delete:
      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
      responses: { '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/User' } } } } }
components:
  schemas:
    User: { type: object, properties: { id: { type: string } } }
`;
const config = `organization: { name: petstore }
environments: { production: https://api.petstore.example }
resources:
  users:
    models: { user: User }
    methods: { retrieve: 'get /users/{id}', delete: 'delete /users/{id}' }
`;

describe('the Accept of a Go method whose response has a JSON type of its own (R-K)', () => {
  it.each([GoSurface.v1, GoSurface.v2])(
    'asks for the type the spec names on %s, and says nothing for application/json',
    async (surface) => {
      const model = await buildShapeModel(spec, `${config}${toShapeGoTarget(surface)}`);
      const files = await writeShapeSdk(createShapeWriter(), model);
      const source = files.find(({ path }) => path === 'user.go')?.content ?? '';

      expect(source.match(/option\.WithHeader\("Accept", "[^"]*"\)/gu)).toEqual([
        'option.WithHeader("Accept", "application/scim+json")',
      ]);
    },
  );
});
