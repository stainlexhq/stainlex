import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildPetstoreV3Model,
  requirePetstoreResource,
  writePetstoreResource,
} from '../test-support/python-petstore.spec-support.js';
import { createTestTypesServices } from './python-fixture.spec-support.js';

const { modelFileService, pythonLayoutService } = createTestTypesServices();

describe('the Petstore v3 gate shapes (M18 tasks 1432 and 1433)', () => {
  let petstore: ISdkModel;

  beforeAll(async () => {
    petstore = await buildPetstoreV3Model();
  });

  /**
   * No pinned Python SDK sends a scalar header (`python-output-observed-v1-5.md` §2): the merge is
   * A's list merge with the value itself (A resources/models.py:76-79@40155da; UNCONFIRMED, U-50).
   */
  it('pets.delete: sends the optional header api_key through strip_not_given, with no params module (UNCONFIRMED, U-50)', async () => {
    const location = requirePetstoreResource(petstore, 'pets', 'delete');
    const written = await writePetstoreResource(petstore, location);
    const [method] = location.resource.methods;

    expect(written).toMatchSnapshot();
    expect(written).toContain('        api_key: str | Omit = omit,');
    expect(written).toContain(
      [
        '        extra_headers = {',
        '            **strip_not_given({"api_key": api_key}),',
        '            **(extra_headers or {}),',
        '        }',
      ].join('\n'),
    );
    expect(
      method === undefined
        ? undefined
        : pythonLayoutService.findParamsTypeName(
            method,
            modelFileService.mapModelsByName(petstore),
          ),
    ).toBeNull();
  });
});
