import type { IMethodModel, ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { GoSurface } from '../enums/go-surface.enum.js';
import { buildShapeModel, toShapeGoTarget } from '../test-support/go-shape-sdk.spec-support.js';
import { mergeRedeclaredFields } from './go-composed-body.constant.js';

/** A body that redeclares one field of the model it composes, each declaration with aliases. */
const spec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pets:
    post:
      requestBody:
        required: true
        content:
          application/json:
            schema:
              allOf:
                - $ref: '#/components/schemas/Base'
                - type: object
                  properties:
                    name: { type: string, x-stainless-cli-data-alias: [title, label] }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Base' } } } }
components:
  schemas:
    Base:
      type: object
      properties:
        name: { type: string, x-stainless-cli-data-alias: [label, caption] }
        tag: { type: string, x-stainless-cli-data-alias: mark }
`;

const config = `organization: { name: petstore }
environments: { production: https://api.petstore.example }
resources:
  pets:
    models: { base: Base }
    methods: { create: post /pets }
`;

describe('mergeRedeclaredFields', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildShapeModel(spec, `${config}${toShapeGoTarget(GoSurface.v2)}`);
  });

  it('keeps the CLI data aliases of a field it takes from a composed model (F30)', () => {
    const [declared] = model.resources[0]?.methods ?? [];
    const method = mergeRedeclaredFields(declared as IMethodModel, model.models);

    expect(method.paramsComposedModels).toEqual([]);
    expect(
      method.parameters.map(({ cliDataAliases, wireName }) => [wireName, cliDataAliases]),
    ).toEqual([
      ['name', ['title', 'label', 'caption']],
      ['tag', ['mark']],
    ]);
  });
});
