import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { createStubServer, importGeneratedClient } from './stub-server.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const fixtureRoot = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-path-types-'));
const stubServer = createStubServer();

/** The options the generated client takes. */
interface IGeneratedClientOptions {
  apiKey: string;
  baseURL: string;
  maxRetries: number;
}

/** The generated `identifiers` resource. */
interface IGeneratedIdentifiersResource {
  retrieve: (identifier: string) => Promise<unknown>;
}

/** The generated client the wire test calls. */
interface IGeneratedClient {
  identifiers: IGeneratedIdentifiersResource;
}

/** The part of the generated `src/client.ts` the wire test imports. */
interface IGeneratedClientModule {
  Pathtypes: new (options: IGeneratedClientOptions) => IGeneratedClient;
}

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the SDK model of a fixture of the `sdk-model` fixtures.
 *
 * @param directory - the fixture's directory under `sdk-model`.
 * @returns the SDK model.
 */
async function buildModel(directory: string): Promise<ISdkModel> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureRoot, directory, 'stainless.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureRoot, directory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the ${directory} fixture did not load`);
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
}

describe('path parameters that are nullable or have no type (F10)', () => {
  it('writes a nullable enum path parameter without null, and an untyped one as its text, and compiles', async () => {
    const model = await buildModel('path-parameter-types');
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const resource = files.find((file) => file.path === 'src/resources/things.ts')?.content;

    expect(resource).toContain("retrieve(kind: 'alpha' | 'beta',");
    expect(resource).toContain("kind: 'alpha' | 'beta';");
    expect(resource).toContain('byMode(mode: Mode,');
    expect(resource).toContain('encodeURIComponent(mode)');
    expect(resource).toContain('encodeURIComponent(count)');
    expect(resource).toContain('encodeURIComponent(String(ref))');
    expect(resource).not.toContain('| null');
    expect(compileStrictly(files, temporaryDirectory, 'pathtypes')).toEqual({
      status: 0,
      output: '',
    });
  });
});

describe('path parameters that are an array or an object (F19)', () => {
  it('refuses each, as pathParameterType owned by F19, so it never reaches encodeURIComponent', async () => {
    const model = await buildModel('refused-path-parameter-types');

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1things~1{ids}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_ids: path parameter ids is a list, which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_ids',
        userPhrase: 'list and object path parameters are not supported',
      },
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1filters~1{filter}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_filter: path parameter filter is an object, which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_filter',
        userPhrase: 'list and object path parameters are not supported',
      },
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1records~1{record}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_record: path parameter record is an object, which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_record',
        userPhrase: 'list and object path parameters are not supported',
      },
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1record-lists~1{records}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_records: path parameter records is a list, which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_records',
        userPhrase: 'list and object path parameters are not supported',
      },
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1eithers~1{either}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_either: path parameter either is an object, which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_either',
        userPhrase: 'list and object path parameters are not supported',
      },
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1choices~1{choice}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_choice: path parameter choice is an object, which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_choice',
        userPhrase: 'list and object path parameters are not supported',
      },
    ]);
  });
});

describe('a path parameter that is an allOf of scalars (F19)', () => {
  it('writes a scalar allOf path parameter, encoded with encodeURIComponent(identifier), and compiles', async () => {
    const model = await buildModel('path-parameter-types');
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const identifiers = files.find((file) => file.path === 'src/resources/identifiers.ts')?.content;
    const uuids = files.find((file) => file.path === 'src/resources/uuids.ts')?.content;

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(identifiers).toContain('encodeURIComponent(identifier)');
    expect(uuids).toContain('encodeURIComponent(uuid)');
    expect(compileStrictly(files, temporaryDirectory, 'pathtypes')).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a declared model that is a scalar allOf is a scalar path parameter', async () => {
    const model = await buildModel('path-parameter-types');
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const resource = files.find((file) => file.path === 'src/resources/things.ts')?.content;

    expect(resource).toContain('retrieveHandle(handle: Handle,');
    expect(resource).toContain('encodeURIComponent(handle)');
  });

  it('writes the scalar allOf as an intersection of its parts in the signature', async () => {
    const model = await buildModel('path-parameter-types');
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const text = (name: string): string =>
      files.find((file) => file.path === `src/resources/${name}.ts`)?.content ?? '';

    expect(text('identifiers')).toContain('retrieve(identifier: Identifier & string,');
    expect(text('uuids')).toContain('retrieve(uuid: Uuid & string,');
    expect(text('things')).toContain("byFlag(flag: ('on' | 'off') & string,");
    expect(text('optionals')).toContain('retrieve(optional: (string | null) & string,');
  });

  it('identifiers.retrieve sends GET /identifiers/<value> to the stub server', async () => {
    const model = await buildModel('path-parameter-types');
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    stubServer.reset(() => ({ body: {}, status: 204 }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Pathtypes({
      apiKey: 'test',
      baseURL: stubServer.baseUrl,
      maxRetries: 0,
    });

    await client.identifiers.retrieve('a b/c');

    expect(stubServer.received.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET /identifiers/a%20b%2Fc',
    ]);
  });
});

describe('a path parameter that is an allOf with no scalar value (F19)', () => {
  it('refuses mixed scalar kinds, a scalar with an object, and a list, as pathParameterType', async () => {
    const model = await buildModel('refused-composed-path-parameter-types');

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1mixtures~1{mixture}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_mixture: path parameter mixture is a composition no one value satisfies (its scalar parts are of different types), which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_mixture',
        userPhrase: 'list and object path parameters are not supported',
      },
      {
        kind: UnwritableShapeKind.unsatisfiableComposition,
        specPointer: '/paths/~1mixtures~1{mixture}/get/parameters/0',
        configKeyPath: null,
        owner: 'F35 (phase 2)',
        description:
          'parameter mixture of method things.by_mixture: its scalar parts are of different types, so no test value satisfies every part',
        userPhrase: 'an allOf asks for values no one test value satisfies',
      },
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1hybrids~1{hybrid}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_hybrid: path parameter hybrid is a composition no one value satisfies (a scalar is composed with an object, array, union or model part), which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_hybrid',
        userPhrase: 'list and object path parameters are not supported',
      },
      {
        kind: UnwritableShapeKind.pathParameterType,
        specPointer: '/paths/~1sequences~1{sequence}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method things.by_sequence: path parameter sequence is a list, which no URL segment carries without a serialisation Stainless does not document',
        subject: 'things.by_sequence',
        userPhrase: 'list and object path parameters are not supported',
      },
    ]);
  });
});
