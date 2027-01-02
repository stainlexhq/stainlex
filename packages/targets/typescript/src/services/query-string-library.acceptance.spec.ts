import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { createTypescriptModule } from '../typescript.module.js';
import { createStubServer, importGeneratedClient } from './stub-server.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-query-string-library-'));
const stubServer = createStubServer();

/** The runtime tree the vendored qs is shipped from. */
const runtimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/** The `internal/qs` files hypeman-ts `22f83f9d` ships (`src/internal/qs/`). */
const qsPaths = [
  'src/internal/qs/LICENSE.md',
  'src/internal/qs/README.md',
  'src/internal/qs/formats.ts',
  'src/internal/qs/index.ts',
  'src/internal/qs/stringify.ts',
  'src/internal/qs/types.ts',
  'src/internal/qs/utils.ts',
];

/**
 * A spec whose `GET /instances` takes a `deepObject` map `tags`, as hypeman's `listInstances` does
 * (hypeman `9f6b1712` openapi `/instances` `tags`), an array of strings and a scalar.
 */
const deepObjectSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Instances API, version: 1.0.0 }',
  'paths:',
  '  /instances:',
  '    get:',
  '      parameters:',
  '        - name: tags',
  '          in: query',
  '          style: deepObject',
  '          explode: true',
  "          schema: { $ref: '#/components/schemas/Tags' }",
  '        - { name: ids, in: query, schema: { type: array, items: { type: string } } }',
  '        - { name: limit, in: query, schema: { type: integer } }',
  "      responses: { '204': { description: ok } }",
  'components:',
  '  schemas:',
  '    Tags:',
  '      type: object',
  '      additionalProperties: { type: string }',
].join('\n');

/**
 * The same operation with only primitive query parameters (a scalar, an enum and an array of
 * strings), as anthropic-sdk-typescript 0.85.0 and believe-typescript `e335bef3` have.
 */
const primitiveSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Instances API, version: 1.0.0 }',
  'paths:',
  '  /instances:',
  '    get:',
  '      parameters:',
  '        - { name: state, in: query, schema: { type: string, enum: [Running, Stopped] } }',
  '        - { name: ids, in: query, schema: { type: array, items: { type: string } } }',
  '        - { name: limit, in: query, schema: { type: integer } }',
  "      responses: { '204': { description: ok } }",
].join('\n');

/** The same operation without the array: isaacus's kind of API, whose query holds plain values alone. */
const scalarSpecYaml = primitiveSpecYaml
  .split('\n')
  .filter((line) => !line.includes('name: ids'))
  .join('\n');

/** The config binding `instances.list`. */
const configYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  instances:',
  '    methods:',
  '      list: get /instances',
  '',
].join('\n');

/** The generated client, as the wire test reaches `instances.list`. */
interface IGeneratedClient {
  instances: { list: (params: object) => Promise<unknown> };
}

/** The part of the generated `src/client.ts` the wire test imports. */
interface IGeneratedClientModule {
  Acme: new (options: { baseURL: string; maxRetries: number }) => IGeneratedClient;
}

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds a spec's SDK model through the real pipeline.
 *
 * @param specYaml - the OpenAPI document.
 * @returns the SDK model.
 */
async function buildModel(specYaml: string): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, configYaml);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the instances spec did not load');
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

/** Finds one output file's content by path. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(
      `${path} was not written: ${files.map(({ path: written }) => written).join(', ')}`,
    );
  }
  return file.content;
}

/** Writes a spec's SDK, and sends one `instances.list` call to the stub server, returning its URL. */
async function sendList(files: readonly IOutputFile[], params: object): Promise<string> {
  stubServer.reset(() => ({ status: 204, body: null }));
  const generated = await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory);
  await new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 }).instances.list(params);
  return stubServer.received.at(-1)?.url ?? '';
}

describe('the vendored qs for non-primitive query parameters in TypeScript (hypeman-ts H1-qs)', () => {
  it('hypeman-ts-22f83f9d H1-qs: an SDK with a deepObject query parameter ships internal/qs with its BSD-3 licence and README, as the pin does', async () => {
    const files = await typeScriptWriter.write(await buildModel(deepObjectSpecYaml), context);
    const paths = files.map(({ path }) => path);

    expect(paths.filter((path) => path.startsWith('src/internal/qs/')).sort()).toEqual(qsPaths);
    expect(paths).not.toContain('src/internal/utils/query-qs.ts');
    const licence = contentOf(files, 'src/internal/qs/LICENSE.md');
    expect(licence).toBe(
      readFileSync(join(runtimeDirectory, 'src/internal/qs/LICENSE.md'), 'utf8'),
    );
    expect(licence.split('\n', 1)[0]).toBe('BSD 3-Clause License');
    expect(licence).toContain('Copyright (c) 2014, Nathan LaFreniere and other');
    expect(contentOf(files, 'src/internal/qs/README.md')).toContain(
      'This is a vendored version of [neoqs](https://github.com/PuruVJ/neoqs)',
    );
  });

  it('hypeman-ts-22f83f9d H1-qs: its query.ts encodes through qs, its stringifyQuery test tests qs, and the SDK compiles strictly', async () => {
    const files = await typeScriptWriter.write(await buildModel(deepObjectSpecYaml), context);
    const query = contentOf(files, 'src/internal/utils/query.ts');

    expect(query).toContain("import * as qs from '../qs/stringify';");
    expect(query).toContain(
      "return qs.stringify(query, { arrayFormat: format.arrayFormat, allowDots: format.nestedFormat === 'dots' });",
    );
    expect(query).toContain("arrayFormat: 'comma',");
    expect(query).not.toContain('@stainlex-slot');
    expect(contentOf(files, 'tests/stringifyQuery.test.ts')).toContain('through the vendored qs');
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it("hypeman-ts-22f83f9d H1-qs: a request serialises its query as the pin does (`qs.stringify(query, { arrayFormat: 'comma' })`)", async () => {
    const files = await typeScriptWriter.write(await buildModel(deepObjectSpecYaml), context);

    const url = await sendList(files, {
      tags: { team: 'core', note: "it's (b)!" },
      ids: ['a', 'b'],
      limit: 2,
    });

    // qs escapes `'`, `(`, `)` and `!`, which `encodeURIComponent` (the runtime's own encoder) leaves.
    expect(url).toBe(
      '/instances?tags%5Bteam%5D=core&tags%5Bnote%5D=it%27s%20%28b%29%21&ids=a%2Cb&limit=2',
    );
  });

  it('hypeman-ts-22f83f9d H1-qs: an SDK with only primitive query parameters ships no internal/qs and keeps the runtime encoder and its test', async () => {
    const files = await typeScriptWriter.write(await buildModel(primitiveSpecYaml), context);
    const paths = files.map(({ path }) => path);

    expect(paths.filter((path) => path.includes('qs'))).toEqual([]);
    const queryTest = contentOf(files, 'tests/stringifyQuery.test.ts');
    expect(queryTest).toContain('// Unit tests of `stringifyQuery`, the encoder of every request');
    expect(queryTest).not.toContain('qs');
    const query = contentOf(files, 'src/internal/utils/query.ts');
    expect(query).not.toContain('qs');
    expect(query).toContain('const encodeQueryValue = ');
    expect(await sendList(files, { state: 'Running', ids: ['a', 'b'], limit: 2 })).toBe(
      '/instances?state=Running&ids=a%2Cb&limit=2',
    );
  });

  it('isaacus-typescript-3c85fd30 stringifyQuery: an SDK whose query parameters are plain values refuses an array, an object and a date, and still sends its own', async () => {
    const files = await typeScriptWriter.write(await buildModel(scalarSpecYaml), context);

    const query = contentOf(files, 'src/internal/utils/query.ts');
    expect(query).toContain('throw new AcmeError(');
    expect(query).not.toContain('encodeArray');
    expect(query).not.toContain('@stainlex-slot');
    expect(contentOf(files, 'tests/stringifyQuery.test.ts')).toContain('the scalar encoder');
    expect(files.map(({ path }) => path)).not.toContain('src/internal/utils/query-scalar.ts');
    expect(await sendList(files, { state: 'Running', limit: 2 })).toBe(
      '/instances?state=Running&limit=2',
    );
    for (const limit of [[], {}, new Date(0)]) {
      await expect(sendList(files, { limit })).rejects.toThrow(
        'Cannot stringify type object: the query parameter limit takes',
      );
    }
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });
});
