import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelNamingService, type ISdkModel } from '@stainlex/sdk-model';
import { surfacePositionsFilePath } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

/**
 * A request-only model `Account` with an inline enum, beside a response-only model `AccountHolder`
 * whose name `AccountHolderKind` (Account's enum) starts with: the position must come from the form
 * that declares a name, not from a name it happens to start with (task 1360 review, Important 1).
 */
const openapi = `openapi: 3.0.3
info: { title: Acme, version: 1.0.0 }
paths:
  /accounts:
    post:
      operationId: createAccount
      requestBody:
        required: true
        content:
          application/json:
            schema: { type: object, properties: { account: { $ref: '#/components/schemas/Account' } } }
      responses:
        '200':
          description: ok
          content: { application/json: { schema: { $ref: '#/components/schemas/AccountHolder' } } }
components:
  schemas:
    AccountStatus: { type: string, enum: [open, closed] }
    Account:
      type: object
      required: [name]
      properties:
        name: { type: string }
        holder_kind: { type: string, enum: [person, company] }
        status: { $ref: '#/components/schemas/AccountStatus' }
    AccountHolder:
      type: object
      required: [id]
      properties:
        id: { type: string }
        status: { $ref: '#/components/schemas/AccountStatus' }
        holder_address: { type: object, properties: { line1: { type: string } } }
        owner: { $ref: '#/components/schemas/Owner' }
    Owner:
      type: object
      required: [id]
      properties: { id: { type: string } }
`;

/**
 * The config, with the Go options of one surface.
 *
 * @param goOptions - extra entries of `targets.go.options`.
 * @returns the config text.
 */
function buildConfig(goOptions: string): string {
  return `organization: { name: acme }
environments: { production: https://api.acme.invalid }
resources:
  $shared:
    models: { owner: Owner }
  accounts:
    models: { account: Account, account_holder: AccountHolder, account_status: AccountStatus }
    methods:
      create: post /accounts
targets:
  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme-go${goOptions} } }
`;
}

describe('GoSurfacePositionService (F41, design 3 §10.2)', () => {
  const { goWriter } = createGoModule(new ModelNamingService());
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-positions-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the fixture's model on one Go surface and reads the sidecar the writer writes.
   *
   * @param name - the fixture directory's name.
   * @param goOptions - extra Go options.
   * @param spec - the OpenAPI text.
   * @returns the sidecar's entries.
   */
  async function readSidecar(
    name: string,
    goOptions: string,
    spec: string = openapi,
  ): Promise<Record<string, string>> {
    const directory = join(root, name);
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory);
    writeFileSync(join(directory, 'openapi.yml'), spec);
    writeFileSync(join(directory, 'stainless.yml'), buildConfig(goOptions));
    const model: ISdkModel = await buildFixtureModel(directory, ['go']);
    const files = await goWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const sidecar = files.find(({ path }) => path === surfacePositionsFilePath);
    if (sidecar === undefined) {
      throw new Error('the Go writer wrote no surface-positions sidecar');
    }
    return JSON.parse(sidecar.content) as Record<string, string>;
  }

  it('records each v1 form with its nested types and enum constants, never by a name prefix (`AccountHolderKind` is Account’s, not AccountHolder’s), and a $shared model in both packages, no service struct', async () => {
    const sidecar = await readSidecar('v1', '');

    expect(sidecar).toEqual({
      AccountHolder: 'response',
      AccountHolderHolderAddress: 'response',
      AccountHolderKind: 'request',
      AccountHolderKindCompany: 'request',
      AccountHolderKindPerson: 'request',
      AccountNewParams: 'request',
      AccountParam: 'request',
      AccountStatus: 'both',
      AccountStatusClosed: 'both',
      AccountStatusOpen: 'both',
      Owner: 'response',
      'shared.Owner': 'response',
    });
  });

  it('records the v2 forms the same way', async () => {
    const sidecar = await readSidecar(
      'v2',
      ', enable_v2: true',
      openapi.replace('        holder_kind: { type: string, enum: [person, company] }\n', ''),
    );

    expect(sidecar).toEqual({
      AccountHolder: 'response',
      AccountHolderHolderAddress: 'response',
      AccountNewParams: 'request',
      AccountParam: 'request',
      AccountStatus: 'both',
      AccountStatusClosed: 'both',
      AccountStatusOpen: 'both',
      Owner: 'response',
      'shared.Owner': 'response',
    });
  });
});
