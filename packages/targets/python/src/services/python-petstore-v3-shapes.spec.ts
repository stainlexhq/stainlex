import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildPetstoreV3Model,
  requirePetstoreResource,
  writePetstoreParams,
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
   * A's list merge with the value itself (A resources/models.py:76-79@40155da; UNCONFIRMED, U-51).
   */
  it('pets.delete: sends the optional header api_key through strip_not_given, with no params module (UNCONFIRMED, U-51)', async () => {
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

  /**
   * No pinned Python SDK sends a raw `content=` body: the raw form already written is composed with
   * O's query form (O resources/arrival_and_departure.py:78-97@b90fe1f; UNCONFIRMED, U-52).
   */
  it('pets.upload_image: sends the octet-stream body as content= and additional_metadata in the query (UNCONFIRMED, U-52)', async () => {
    const location = requirePetstoreResource(petstore, 'pets', 'upload_image');
    const written = await writePetstoreResource(petstore, location);
    const params = await writePetstoreParams(petstore, location);

    expect(written).toMatchSnapshot();
    expect(params).toMatchSnapshot();
    expect(written).toContain('        image: FileContent,\n        *,');
    expect(written).toContain('content=read_file_content(image)');
    expect(written).toContain('content=await async_read_file_content(image)');
    expect(written).toContain(
      'extra_headers = {"Content-Type": "application/octet-stream", **(extra_headers or {})}',
    );
    expect(params).toContain(
      '    additional_metadata: Annotated[str, PropertyInfo(alias="additionalMetadata")]\n',
    );
  });

  /**
   * No pinned Python SDK has an array body sent whole with no path or header field beside it: it is
   * H's keyword form (H resources/workspaces/sessions/peers.py:112-153@9be4f05) with no params
   * module, transformed by its own annotation (UNCONFIRMED, U-53).
   */
  it('users.create_with_list: takes the array body as the keyword argument users, sent as body= by its own annotation, with no params module (UNCONFIRMED, U-53)', async () => {
    const location = requirePetstoreResource(petstore, 'users', 'create_with_list');
    const written = await writePetstoreResource(petstore, location);
    const [method] = location.resource.methods;

    expect(written).toMatchSnapshot();
    expect(written).toContain('        users: Iterable[UserParam] | Omit = omit,');
    expect(written).toContain('body=maybe_transform(users, Iterable[UserParam]),');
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
