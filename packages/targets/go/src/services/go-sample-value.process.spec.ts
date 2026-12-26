import type { ISdkModel } from '@stainlex/sdk-model';
import { ModelNamingService } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/** Bodies that require a list, an enum and a model: as fields, as one model held whole, and as a list held whole. */
const spec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pets:
    post:
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } }
      responses: { '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } } }
  /pets/search:
    post:
      parameters:
        - { name: order, in: query, required: true, schema: { type: string, enum: [newest, oldest] } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [names, kind, size, owner, owners, labels, filter]
              properties:
                names: { type: array, items: { type: string } }
                kind: { $ref: '#/components/schemas/Kind' }
                size: { type: string, enum: [small, large] }
                owner: { $ref: '#/components/schemas/Owner' }
                owners: { type: array, items: { $ref: '#/components/schemas/Owner' } }
                labels: { type: object, additionalProperties: { type: string } }
                filter: {}
                nickname: { type: string }
      responses: { '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } } }
  /pets/import:
    post:
      requestBody:
        required: true
        content: { application/json: { schema: { type: array, items: { $ref: '#/components/schemas/Owner' } } } }
      responses: { '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } } }
  /pets/schedule:
    post:
      requestBody:
        required: true
        content:
          application/json:
            schema: { type: object, required: [at], properties: { at: { type: string, format: date-time } } }
      responses: { '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } } }
components:
  schemas:
    Kind: { type: string, enum: [cat, dog] }
    Address:
      type: object
      required: [city, floor]
      properties: { city: { type: string }, floor: { type: integer }, street: { type: string } }
    Owner:
      type: object
      required: [name, address, kinds]
      properties:
        name: { type: string }
        address: { $ref: '#/components/schemas/Address' }
        kinds: { type: array, items: { type: string } }
    Pet:
      type: object
      required: [name, photo_urls, kind, owner]
      properties:
        id: { type: string }
        name: { type: string }
        photo_urls: { type: array, items: { type: string } }
        kind: { $ref: '#/components/schemas/Kind' }
        owner: { $ref: '#/components/schemas/Owner' }
`;

const config = `organization: { name: petstore }
environments: { production: https://api.petstore.example }
resources:
  pets:
    models: { pet: Pet, owner: Owner, address: Address, kind: Kind }
    methods:
      create: post /pets
      search: post /pets/search
      import: { endpoint: post /pets/import, body_param_name: owners }
      schedule: post /pets/schedule
`;

describe.each([GoSurface.v1, GoSurface.v2])(
  'the Go samples of required lists, enums and models on %s (R-M)',
  (surface) => {
    const { codeSnippetService } = createGoModule(new ModelNamingService());
    let model: ISdkModel;

    beforeAll(async () => {
      model = await buildShapeModel(spec, `${config}${toShapeGoTarget(surface)}`);
    });

    /** Renders one method's sample. */
    const render = (name: string): ReturnType<typeof codeSnippetService.renderMethodSnippets> => {
      const method = model.resources[0]?.methods.find((candidate) => candidate.name === name);
      if (method === undefined) {
        throw new Error(`no method pets.${name}`);
      }
      return codeSnippetService.renderMethodSnippets(model, { resourcePath: ['pets'], method });
    };

    it('writes each value as the SDK takes it', () => {
      const calls = ['create', 'search', 'import'].map((name) => {
        const sample = render(name)?.defaultSnippet ?? '';
        return sample.slice(sample.indexOf('\tresponse, err'), sample.indexOf('\tif err'));
      });

      expect(calls.join('\n')).toMatchSnapshot();
    });

    it('leaves out a sample whose value it still cannot write, and says why', () => {
      const sample = render('schedule');

      expect(sample?.defaultSnippet).toBeNull();
      expect(sample?.warnings.map(({ description }) => description)).toEqual([
        expect.stringContaining('because at is a time.Time, which'),
      ]);
    });

    it(
      'writes samples that vet against the SDK, formatted as gofmt formats them',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        const files = await writeShapeSdk(createShapeWriter(), model);
        const samples = ['create', 'search', 'import'].map((name) => ({
          path: `samples/${name}/main.go`,
          content: `${render(name)?.defaultSnippet ?? ''}\n`,
        }));

        expect(files.length).toBeGreaterThan(0);
        await expect(
          checkShapeSdk([...files, ...samples], 'samples_test.go', 'package petstore_test\n'),
        ).resolves.toEqual([]);
      },
    );
  },
);
