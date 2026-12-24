import type { ISdkModel, TypeReference } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import {
  buildAcmeFixtureModel,
  mapOf,
  typeScriptWriter,
} from '../test-support/sdk-pipeline.spec-support.js';

describe('TypeScriptWriter: a paginated method declares its item, not its list body', () => {
  it('finds no unwritable shape in the list body, which is not declared', async () => {
    const model = await buildAcmeFixtureModel();
    const leafType = model.models[0]?.properties[0]?.type;
    if (leafType === undefined) {
      throw new Error('the acme Account model has no property');
    }
    const listBody = Array.from({ length: 300 }).reduce<TypeReference>(mapOf, leafType);
    const pagination = {
      schemeName: 'page',
      itemType: leafType,
      itemName: 'Item',
      hasPageAlias: true,
    };
    const paged: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'retrieve'
            ? { ...method, responseType: listBody, responseTypeName: 'ListBody', pagination }
            : method,
        ),
      })),
    };

    expect(typeScriptWriter.findUnwritableShapes(paged)).toEqual([]);
  });
});
