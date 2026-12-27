import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The Go tests written beside the SDKs under test: support files, never shipped. */
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/**
 * A spec whose `Money` model is shared: the note response and the create body both use it, and
 * `Tag` holds a model of a resource.
 */
const sharedSpec = `openapi: 3.0.3
info: { title: Notes API, version: 1.0.0 }
paths:
  /notes:
    post:
      operationId: createNote
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [title]
              properties:
                title: { type: string }
                price: { $ref: '#/components/schemas/Money' }
      responses:
        '200':
          description: The note.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Note' }
components:
  schemas:
    Note:
      type: object
      required: [id]
      properties:
        id: { type: string }
        price: { $ref: '#/components/schemas/Money' }
        owner: { $ref: '#/components/schemas/Account' }
    Money:
      type: object
      description: An amount of money.
      required: [amount]
      properties:
        amount: { type: integer }
        currency:
          type: string
          description: The currency.
          enum: [gbp, eur]
    Account:
      type: object
      required: [id]
      properties:
        id: { type: string }
    Tag:
      type: object
      properties:
        note: { $ref: '#/components/schemas/Note' }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The config: `Money` is shared, `Tag` is shared and names a resource's model. */
const sharedConfig = `organization: { name: noteco }
environments:
  production: https://api.notes.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: NOTECO_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  $shared:
    models:
      money: Money
      account: Account
  notes:
    models:
      note: Note
    methods:
      create: post /notes
targets:
  go: { package_name: noteco, options: { go_module_path_override: example.invalid/noteco-go, enable_v2: true } }
`;

/** A spec whose `Cat` is shared and is a variant of the `Pet` union that the pets resource's `Zoo` holds. */
const unionSpec = `openapi: 3.0.3
info: { title: Pets API, version: 1.0.0 }
paths:
  /pets:
    get:
      operationId: getPet
      responses:
        '200':
          description: The zoo.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Zoo' }
components:
  schemas:
    Zoo:
      type: object
      properties:
        pet: { $ref: '#/components/schemas/Pet' }
    Pet:
      oneOf:
        - { $ref: '#/components/schemas/Cat' }
        - { $ref: '#/components/schemas/Dog' }
      discriminator:
        propertyName: type
        mapping:
          cat: '#/components/schemas/Cat'
          dog: '#/components/schemas/Dog'
    Cat:
      type: object
      required: [type]
      properties:
        type: { type: string, enum: [cat], x-stainless-const: true }
    Dog:
      type: object
      required: [type]
      properties:
        type: { type: string, enum: [dog], x-stainless-const: true }
`;

/** The pets config: `Cat` is shared, `Pet` and `Dog` are the pets resource's. */
const unionConfig = `organization: { name: petco }
environments:
  production: https://api.pets.invalid
resources:
  $shared:
    models:
      cat: Cat
  pets:
    models:
      zoo: Zoo
      pet: Pet
      dog: Dog
    methods:
      retrieve: get /pets
targets:
  go: { package_name: petco, options: { go_module_path_override: example.invalid/petco-go, enable_v2: true } }
`;

/**
 * Builds the model of the shared spec and a config.
 *
 * @param root - a scratch directory.
 * @param configYaml - the config.
 * @param specYaml - the spec; the shared spec by default.
 * @returns the model.
 */
async function buildSharedModel(
  root: string,
  configYaml: string,
  specYaml: string = sharedSpec,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(root, 'fixture-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainless.yml'), configYaml);
  return buildFixtureModel(directory, ['go']);
}

/**
 * Writes files under a directory.
 *
 * @param directory - the SDK's root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('shared/shared.go on v2 (M5b task 451)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-shared-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes a shared model once, refers to it as shared.<Name> and aliases it; the SDK builds and sends it',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildSharedModel(
        root,
        sharedConfig.replace('      note: Note\n', '      note: Note\n'),
      );
      const files = await goWriter.write(model, context);
      const directory = join(root, 'shared-v2');
      writeTree(directory, files);
      writeFileSync(
        join(directory, 'shared_test.go'),
        readFileSync(join(goTestsDirectory, 'shared_test.go'), 'utf8'),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const sharedSource = files.find((file) => file.path === 'shared/shared.go')?.content ?? '';
      expect(sharedSource.indexOf('type Account struct')).toBeGreaterThan(0);
      expect(sharedSource.indexOf('type Account struct')).toBeLessThan(
        sharedSource.indexOf('type Money struct'),
      );
      for (const path of ['shared/shared.go', 'aliases.go', 'note.go']) {
        expect(files.find((file) => file.path === path)?.content).toMatchSnapshot(path);
      }
      expect(await goWriter.write(model, context)).toEqual(files);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it('refuses a shared model that uses a model of a resource, naming it', async () => {
    const config = sharedConfig.replace(
      '      money: Money\n',
      '      money: Money\n      tag: { openapi_uri: Tag, force_generation: true }\n',
    );
    const model = await buildSharedModel(root, config);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'model Tag: uses the model Note, which is not shared (Model/SharedUsesUnshared)',
    ]);
  });

  it('refuses a shared open enum, naming the shape', async () => {
    const tierSchema = [
      '    Tier:',
      '      anyOf:',
      '        - { type: string }',
      '        - { type: string, enum: [free, pro], x-stainless-nominal: false }',
      '    Tag:',
      '',
    ].join('\n');
    const model = await buildSharedModel(
      root,
      sharedConfig.replace(
        '      account: Account\n',
        '      account: Account\n      tier: { openapi_uri: Tier, force_generation: true }\n',
      ),
      sharedSpec.replace('    Tag:\n', tierSchema),
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      expect.stringMatching(/^model Tier: a shared open enum \(no pin in A@80df704 or H@8dd4897/),
    ]);
  });

  it('refuses a union that has a shared model as a variant, naming it', async () => {
    const model = await buildSharedModel(root, unionConfig, unionSpec);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'model Pet: union variant Cat is a shared model',
    ]);
  });
});
