import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** Two Petstore shapes `init` proposes: a camelCase JSON body field and a map-of-integers response. */
const initShapesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/init-shapes/', import.meta.url),
);

/**
 * Lists a text's lines without their indentation.
 *
 * @param text - the text.
 * @returns the trimmed lines.
 */
function listTrimmedLines(text: string): string[] {
  return text.split('\n').map((line) => line.trim());
}

describe('the Petstore shapes init proposes (task 520-P-init)', () => {
  let model: ISdkModel;
  let byPath: ReadonlyMap<string, string>;

  beforeAll(async () => {
    model = await buildFixtureModel(initShapesFixtureDirectory, ['python']);
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    byPath = new Map(files.map(({ path, content }) => [path, content]));
  });

  it('refuses neither shape', () => {
    expect(
      createTestPythonModule()
        .pythonWriter.inspect(model)
        .shapes.map(({ description }) => description),
    ).toEqual([]);
  });

  it('camelCase body field: cases petId to pet_id in the signature and the body, and keeps the wire name on the params type (UNCONFIRMED: O cases a camelCase query parameter with PropertyInfo(alias=...), O types/arrival_and_departure_retrieve_params.py:13@b90fe1f; a body is sent through the same maybe_transform over its params type, H resources/workspaces/peers/peers.py:108-111@9be4f05)', () => {
    const resource = listTrimmedLines(byPath.get('src/acme/resources/orders.py') ?? '');
    const params = listTrimmedLines(byPath.get('src/acme/types/order_create_params.py') ?? '');

    expect(resource).toEqual(expect.arrayContaining(['pet_id: int,']));
    expect(resource.join('\n')).toContain('maybe_transform({"pet_id": pet_id, "id": id}');
    expect(resource.join('\n')).not.toContain('petId');
    expect(params).toEqual(
      expect.arrayContaining(['pet_id: Required[Annotated[int, PropertyInfo(alias="petId")]]']),
    );
  });

  it('map-of-integers response: writes Dict[str, int] as the method response alias (UNCONFIRMED: H writes a map response as a Dict alias, H types/workspaces/peer_working_representation_response.py:8@9be4f05, with the int annotation of a scalar)', () => {
    const alias = listTrimmedLines(byPath.get('src/acme/types/inventory_list_response.py') ?? '');

    expect(alias).toEqual(
      expect.arrayContaining(['InventoryListResponse: TypeAlias = Dict[str, int]']),
    );
  });
});
