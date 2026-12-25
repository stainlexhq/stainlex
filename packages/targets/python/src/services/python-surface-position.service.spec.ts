import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { surfacePositionsFilePath } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/**
 * A model both sides use (`Owner`, with its params twin `OwnerParam`), a closed enum both sides use
 * (`PetStatus`, one `Literal` alias), a response model, a method's params type and a `$shared`
 * model, which `types` re-exports.
 */
const openapi = `openapi: 3.0.3
info: { title: Acme, version: 1.0.0 }
paths:
  /pets:
    post:
      operationId: createPet
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                status: { $ref: '#/components/schemas/PetStatus' }
                owner: { $ref: '#/components/schemas/Owner' }
      responses:
        '200':
          description: ok
          content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } }
components:
  schemas:
    PetStatus: { type: string, enum: [available, sold] }
    Owner:
      type: object
      required: [id]
      properties: { id: { type: string } }
    Tag:
      type: object
      required: [label]
      properties: { label: { type: string } }
    Pet:
      type: object
      required: [id]
      properties:
        id: { type: string }
        status: { $ref: '#/components/schemas/PetStatus' }
        owner: { $ref: '#/components/schemas/Owner' }
        tag: { $ref: '#/components/schemas/Tag' }
`;

const config = `organization: { name: acme }
environments: { production: https://api.acme.invalid }
resources:
  $shared:
    models: { tag: Tag }
  pets:
    models: { pet: Pet, pet_status: PetStatus, owner: Owner }
    methods:
      create: post /pets
targets:
  python: { package_name: acme }
`;

describe('PythonSurfacePositionService (F41, design 3 §10.2)', () => {
  let directory: string;

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-python-positions-'));
    writeFileSync(join(directory, 'openapi.yml'), openapi);
    writeFileSync(join(directory, 'stainless.yml'), config);
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('records each types/ module at its package path and side: a twin as request, a two-sided closed enum as both, a $shared model under types', async () => {
    const model = await buildFixtureModel(directory, ['python']);
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const sidecar = files.find(({ path }) => path === surfacePositionsFilePath);

    expect(JSON.parse(sidecar?.content ?? '{}')).toEqual({
      'types.Owner': 'response',
      'types.OwnerParam': 'request',
      'types.Pet': 'response',
      'types.PetCreateParams': 'request',
      'types.PetStatus': 'both',
      'types.Tag': 'response',
    });
  });
});
