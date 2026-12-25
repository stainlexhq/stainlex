import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-query-style-'));
const stubServer = createStubServer();

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/** A listing with a deepObject `metadata` filter and a comma-separated `ids` array. */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Query API, version: 1.0.0 }',
  'paths:',
  '  /items:',
  '    get:',
  '      parameters:',
  '        - name: metadata',
  '          in: query',
  '          style: deepObject',
  '          explode: true',
  '          schema:',
  '            type: object',
  '            additionalProperties: { type: string }',
  '        - name: ids',
  '          in: query',
  '          schema: { type: array, items: { type: string } }',
  "      responses: { '204': { description: ok } }",
].join('\n');

const configYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  items:',
  '    methods:',
  '      list: get /items',
  '',
].join('\n');

/** A listing whose `filter` query parameter is serialised with `content`, not `style`. */
const contentSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Query API, version: 1.0.0 }',
  'paths:',
  '  /items:',
  '    get:',
  '      parameters:',
  '        - name: filter',
  '          in: query',
  '          content:',
  '            application/json:',
  '              schema: { type: object, additionalProperties: { type: string } }',
  "      responses: { '204': { description: ok } }",
].join('\n');

/** A listing whose `filter` query parameter is serialised with `content: text/plain`. */
const contentTextSpecYaml = contentSpecYaml.replace('application/json:', 'text/plain:');

/** A listing whose JSON-content `filter` query parameter has a default the SDK sends. */
const contentDefaultSpecYaml = contentSpecYaml
  .replace(
    '        - name: filter',
    '        - name: filter\n          x-stainless-useDefault: true',
  )
  .replace(
    'schema: { type: object, additionalProperties: { type: string } }',
    'schema: { type: object, additionalProperties: { type: integer }, default: { a: 1 } }',
  );

/** The config that makes the default-sending `filter` a positional argument of `items.list`. */
const contentDefaultPositionalConfigYaml = configYaml.replace(
  'list: get /items',
  'list: { endpoint: get /items, positional_params: [filter] }',
);

/** A spec whose one path parameter is serialised with `content` rather than `style`. */
const contentPathSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Query API, version: 1.0.0 }',
  'paths:',
  '  /items/{filter}:',
  '    get:',
  '      parameters:',
  '        - name: filter',
  '          in: path',
  '          required: true',
  '          content:',
  '            application/json:',
  '              schema: { type: string }',
  "      responses: { '204': { description: ok } }",
].join('\n');

/** The config that binds `items.retrieve` to the content-serialised path parameter's endpoint. */
const contentPathConfigYaml = configYaml.replace(
  'list: get /items',
  'retrieve: get /items/{filter}',
);

/** The config that sets `array_format: brackets`. */
const bracketsConfigYaml = configYaml.replace(
  'resources:',
  'query_settings: { array_format: brackets }\nresources:',
);

/** A listing whose one query parameter is `ids[]`, typed by the given schema (a YAML flow mapping). */
function bracketedSpecYaml(schema: string): string {
  return [
    'openapi: 3.0.3',
    'info: { title: Query API, version: 1.0.0 }',
    'paths:',
    '  /items:',
    '    get:',
    '      parameters:',
    "        - name: 'ids[]'",
    '          in: query',
    `          schema: ${schema}`,
    "      responses: { '204': { description: ok } }",
  ].join('\n');
}

/** The params the wire tests pass to `items.list`. */
interface IListParams {
  metadata?: Record<string, string>;
  ids?: string[] | string;
  filter?: Record<string, string | number>;
}

/** The part of the generated `src/client.ts` the wire tests import. */
interface IGeneratedClientModule {
  Acme: new (options: { baseURL: string; maxRetries: number }) => {
    items: { list: (params: IListParams) => Promise<unknown> };
  };
}

/** Builds the spec's SDK model through the real pipeline. */
async function buildModel(specText = specYaml, configText = configYaml): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specText);
  writeFileSync(configPath, configText);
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
    throw new Error('the query style spec did not load');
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

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe('query style in TypeScript (F19, D41)', () => {
  it('sends metadata[a]=1 for a deepObject parameter and ids=a,b for an array on the wire', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.items.list({ metadata: { a: '1', b: '2' }, ids: ['a', 'b'] });

    const [request] = stubServer.received;
    const query = new URL(request?.url ?? '', stubServer.baseUrl).searchParams;
    expect([...query.entries()]).toEqual([
      ['metadata[a]', '1'],
      ['metadata[b]', '2'],
      ['ids', 'a,b'],
    ]);
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a content: application/json query parameter sends filter=%7B%22a%22%3A1%7D', async () => {
    const files = await typeScriptWriter.write(await buildModel(contentSpecYaml), context);
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.items.list({ filter: { a: 1 } });
    await client.items.list({});

    const items = files.find(({ path }) => path === 'src/resources/items.ts')?.content ?? '';
    expect(items).toContain('filter: filter === undefined ? undefined : JSON.stringify(filter)');
    expect(stubServer.received.map(({ url }) => url)).toEqual([
      '/items?filter=%7B%22a%22%3A1%7D',
      '/items',
    ]);
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a content: application/json query parameter with a sent default sends the default stringified, bound and positional', async () => {
    for (const [configText, call] of [
      [configYaml, 'client.items.list({})'],
      [contentDefaultPositionalConfigYaml, 'client.items.list(undefined)'],
    ] as const) {
      const files = await typeScriptWriter.write(
        await buildModel(contentDefaultSpecYaml, configText),
        context,
      );
      stubServer.reset(() => ({ body: {} }));
      const generated = await importGeneratedClient<IGeneratedClientModule>(
        files,
        temporaryDirectory,
      );
      const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

      await (call === 'client.items.list({})'
        ? client.items.list({})
        : (client.items.list as (filter?: unknown) => Promise<unknown>)(undefined));
      await (call === 'client.items.list({})'
        ? client.items.list({ filter: { a: 2 } })
        : (client.items.list as (filter?: unknown) => Promise<unknown>)({ a: 2 }));

      const items = files.find(({ path }) => path === 'src/resources/items.ts')?.content ?? '';
      expect(items).toContain('filter: JSON.stringify(filter === undefined ? { a: 1 } : filter)');
      expect(stubServer.received.map(({ url }) => url)).toEqual([
        '/items?filter=%7B%22a%22%3A1%7D',
        '/items?filter=%7B%22a%22%3A2%7D',
      ]);
    }
  });

  it('array_format: repeat with nested_format: dots sends ids=a&ids=b&metadata.a=1 on the wire (Review Focus 3)', async () => {
    const repeatConfigYaml = configYaml.replace(
      'resources:',
      'query_settings: { array_format: repeat, nested_format: dots }\nresources:',
    );
    const files = await typeScriptWriter.write(
      await buildModel(
        specYaml.replace('          style: deepObject\n          explode: true\n', ''),
        repeatConfigYaml,
      ),
      context,
    );
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.items.list({ metadata: { a: '1 2' }, ids: ['a', 'b'] });

    expect(stubServer.received.map(({ url }) => url)).toEqual([
      '/items?metadata.a=1%202&ids=a&ids=b',
    ]);
  });

  it('a bracket-named ids[] under brackets is sent as ids[]=a&ids[]=b', async () => {
    const bracketSpecYaml = specYaml.replace('- name: ids', "- name: 'ids[]'");
    const files = await typeScriptWriter.write(
      await buildModel(bracketSpecYaml, bracketsConfigYaml),
      context,
    );
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.items.list({ ids: ['a', 'b'] });

    expect(stubServer.received.map(({ url }) => url)).toEqual(['/items?ids%5B%5D=a&ids%5B%5D=b']);
  });

  it('a string ids[] under brackets keeps its name and sends ids%5B%5D=x (OD-18)', async () => {
    const files = await typeScriptWriter.write(
      await buildModel(bracketedSpecYaml('{ type: string }'), bracketsConfigYaml),
      context,
    );
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.items.list({ ids: 'x' });

    expect(stubServer.received.map(({ url }) => url)).toEqual(['/items?ids%5B%5D=x']);
  });

  it('a $ref to a declared array component named ids[] under brackets sends ids%5B%5D=a (OD-18)', async () => {
    const files = await typeScriptWriter.write(
      await buildModel(
        `${bracketedSpecYaml("{ $ref: '#/components/schemas/IdList' }")}\ncomponents:\n  schemas:\n    IdList: { type: array, items: { type: string } }`,
        bracketsConfigYaml.replace('    methods:', '    models: { id_list: IdList }\n    methods:'),
      ),
      context,
    );
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.items.list({ ids: ['a'] });

    expect(stubServer.received.map(({ url }) => url)).toEqual(['/items?ids%5B%5D=a']);
  });

  it('a bracket-named ids[] under comma is the params field ids, sent as ids[] (F19 contract 3)', async () => {
    const bracketSpecYaml = specYaml.replace('- name: ids', "- name: 'ids[]'");
    const files = await typeScriptWriter.write(await buildModel(bracketSpecYaml), context);
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.items.list({ ids: ['a', 'b'] });

    expect(stubServer.received.map(({ url }) => url)).toEqual(['/items?ids%5B%5D=a%2Cb']);
  });

  it('ids beside an array ids[] under brackets is refused as duplicateParamsField (UNCONFIRMED corner)', async () => {
    const collidingSpecYaml = specYaml.replace(
      "      responses: { '204'",
      "        - { name: 'ids[]', in: query, schema: { type: array, items: { type: string } } }\n      responses: { '204'",
    );
    const model = await buildModel(collidingSpecYaml, bracketsConfigYaml);

    expect(typeScriptWriter.findUnwritableShapes(model).map(({ kind }) => kind)).toEqual([
      UnwritableShapeKind.duplicateParamsField,
    ]);
  });

  it('a content: text/plain query parameter stays refused', async () => {
    const model = await buildModel(contentTextSpecYaml);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([
      {
        kind: UnwritableShapeKind.contentSerialisedParameter,
        specPointer: '/paths/~1items/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method items.list: query parameter filter is serialised with content (text/plain), not style',
        subject: 'items.list',
        userPhrase: 'parameters serialised with content are not supported',
      },
    ]);
  });

  it('refuses a path parameter serialised with content rather than sending it percent-encoded', async () => {
    const model = await buildModel(contentPathSpecYaml, contentPathConfigYaml);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([
      {
        kind: UnwritableShapeKind.contentSerialisedParameter,
        specPointer: '/paths/~1items~1{filter}/get/parameters/0',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description:
          'method items.retrieve: path parameter filter is serialised with content (application/json), not style',
        subject: 'items.retrieve',
        userPhrase: 'parameters serialised with content are not supported',
      },
    ]);
  });

  it('refuses a content-serialised header the method sends, but not one the client sends on every request (OD-59)', async () => {
    const headerSpecYaml = contentSpecYaml.replace('in: query', 'in: header');
    const clientHeaderConfigYaml = configYaml.replace(
      'targets:',
      "client_settings: { default_headers: { Filter: '{}' } }\ntargets:",
    );

    const sentByMethod = await buildModel(headerSpecYaml);
    const sentByClient = await buildModel(headerSpecYaml, clientHeaderConfigYaml);

    expect(typeScriptWriter.findUnwritableShapes(sentByMethod).map(({ kind }) => kind)).toContain(
      UnwritableShapeKind.contentSerialisedParameter,
    );
    expect(typeScriptWriter.findUnwritableShapes(sentByClient)).toEqual([]);
  });
});
