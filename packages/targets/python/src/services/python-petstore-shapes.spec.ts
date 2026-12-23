import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildPetstoreModel,
  requirePetstoreResource,
  writePetstoreParams,
  writePetstoreResource,
} from '../test-support/python-petstore.spec-support.js';

describe('the Petstore shapes the Python writer lifted (M18 Python lane)', () => {
  let petstore: ISdkModel;

  beforeAll(async () => {
    petstore = await buildPetstoreModel();
  });

  it('writes pets.retrieve with an integer path parameter, filled by path_template and guarded by no empty-value check (P src/gcore/resources/fastedge/apps/apps.py:375-377,400-401@a64efa11, gcore-python app_id: int)', async () => {
    const written = await writePetstoreResource(
      petstore,
      requirePetstoreResource(petstore, 'pets', 'retrieve'),
    );

    expect(written).toContain('        pet_id: int,\n        *,');
    expect(written).toContain('path_template("/pet/{pet_id}", pet_id=pet_id)');
    expect(written).not.toContain('if not pet_id');
  });

  it('writes store.place_order with one PropertyInfo(alias, format) on the renamed date-time field (CP src/cloudflare/types/radar/annotation_list_params.py:59,77@528eb8e8)', async () => {
    const location = requirePetstoreResource(petstore, 'store', 'place_order');
    const params = await writePetstoreParams(petstore, location);
    const written = await writePetstoreResource(petstore, location);

    expect(params).toContain(
      '    ship_date: Annotated[Union[str, datetime], PropertyInfo(alias="shipDate", format="iso8601")]\n',
    );
    expect(params).toContain('    pet_id: Annotated[int, PropertyInfo(alias="petId")]\n');
    expect(written).toContain('        ship_date: Union[str, datetime] | Omit = omit,');
  });

  it('writes users.update with path_username and body_username, the body field aliased back to username (KP src/keycardai_api/resources/zones/secrets.py:50,57,88-89,92,100, types/zones/secret_create_params.py:30@522d6766)', async () => {
    const location = requirePetstoreResource(petstore, 'users', 'update');
    const params = await writePetstoreParams(petstore, location);
    const written = await writePetstoreResource(petstore, location);

    expect(params).toContain('    body_username: Annotated[str, PropertyInfo(alias="username")]\n');
    expect(written).toContain(
      '        path_username: str,\n        *,\n        body_username: str | Omit = omit,',
    );
    expect(written).toContain('        if not path_username:');
    expect(written).toContain(
      'path_template("/user/{path_username}", path_username=path_username)',
    );
    expect(written).toContain('"body_username": body_username,');
  });

  it('guards the string path parameter of users.retrieve against an empty value as before', async () => {
    const written = await writePetstoreResource(
      petstore,
      requirePetstoreResource(petstore, 'users', 'retrieve'),
    );

    expect(written).toContain('        username: str,');
    expect(written).toContain('if not username:');
  });
});
