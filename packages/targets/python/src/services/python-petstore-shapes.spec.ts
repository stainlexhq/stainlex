import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildPetstoreModel,
  requirePetstoreResource,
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

  it('guards the string path parameter of users.retrieve against an empty value as before', async () => {
    const written = await writePetstoreResource(
      petstore,
      requirePetstoreResource(petstore, 'users', 'retrieve'),
    );

    expect(written).toContain('        username: str,');
    expect(written).toContain('if not username:');
  });
});
