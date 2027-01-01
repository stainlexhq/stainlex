import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { createStubServer, importGeneratedClient } from './stub-server.spec-support.js';
import {
  compileStrictly,
  type ICompileOutcome,
} from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-request-placement-'));

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/**
 * A spec whose methods send an array body whole, take a query or body field positionally, rename a
 * query parameter, send a body with no schema whole, send a `+json` body under its own media type, and
 * delete with a schemaless JSON response; and the shapes still refused: properties beside
 * `additionalProperties`, a response media type TypeScript is left out of, and an array body beside a query.
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Items API, version: 1.0.0 }',
  'paths:',
  '  /items/batch:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  "            schema: { type: array, items: { $ref: '#/components/schemas/Item' } }",
  "      responses: { '204': { description: ok } }",
  '  /items:',
  '    get:',
  '      parameters:',
  '        - { name: cursor, in: query, schema: { type: string } }',
  '        - { name: limit, in: query, schema: { type: integer } }',
  "      responses: { '204': { description: ok } }",
  '  /items/search:',
  '    get:',
  '      parameters:',
  '        - { name: q, in: query, x-stainless-param: query_text, schema: { type: string } }',
  '        - { name: limit, in: query, schema: { type: integer } }',
  "      responses: { '204': { description: ok } }",
  '  /items/tags:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [name]',
  '              properties: { name: { type: string }, colour: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /items/{item_id}:',
  '    delete:',
  '      parameters:',
  '        - { name: item_id, in: path, required: true, schema: { type: string } }',
  "      responses: { '200': { description: Deleted., content: { application/json: {} } } }",
  '  /items/bare:',
  '    post:',
  '      requestBody: { content: { application/json: {} } }',
  "      responses: { '204': { description: ok } }",
  '  /items/extras:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema: { type: object, properties: { id: { type: string } }, additionalProperties: true }',
  "      responses: { '204': { description: ok } }",
  '  /items/amend:',
  '    patch:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/merge-patch+json:',
  '            schema: { type: object, properties: { name: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  '  /items/{item_id}/{sub_id}/pair:',
  '    delete:',
  '      parameters:',
  '        - { name: item_id, in: path, required: true, schema: { type: string } }',
  '        - { name: sub_id, in: path, required: true, schema: { type: string } }',
  '      requestBody: { required: true, content: { application/json: {} } }',
  "      responses: { '204': { description: ok } }",
  '  /items/report:',
  '    get:',
  '      responses:',
  "        '200':",
  '          description: The report.',
  '          content:',
  '            application/json:',
  '              x-stainless-only: [python]',
  "              schema: { $ref: '#/components/schemas/Item' }",
  '  /items/dry-batch:',
  '    post:',
  '      parameters:',
  '        - { name: dry_run, in: query, schema: { type: boolean } }',
  '      requestBody:',
  '        content: { application/json: { schema: { type: array, items: { type: string } } } }',
  "      responses: { '204': { description: ok } }",
  '  /items/map:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema: { type: object, additionalProperties: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /items/union:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties: { note: { type: string } }',
  "              oneOf: [{ $ref: '#/components/schemas/Item' }, { type: object, properties: { code: { type: string } } }]",
  "      responses: { '204': { description: ok } }",
  '  /items/notes:',
  '    get:',
  '      parameters:',
  '        - { name: since, in: query, schema: { type: string } }',
  '        - { name: topic, in: query, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /items/open:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content: { application/json: { schema: { type: object } } }',
  "      responses: { '204': { description: ok } }",
  '  /items/ping:',
  '    post:',
  '      requestBody:',
  '        content: { application/json: { schema: { type: object, x-stainless-empty-object: true } } }',
  "      responses: { '204': { description: ok } }",
  '  /items/closed:',
  '    post:',
  '      requestBody:',
  '        content: { application/json: { schema: { type: object, additionalProperties: false } } }',
  "      responses: { '204': { description: ok } }",
  '  /items/{item_id}/archive:',
  '    post:',
  '      parameters:',
  '        - { name: item_id, in: path, required: true, x-stainless-param: id, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /items/trace:',
  '    get:',
  '      parameters:',
  '        - { name: x-trace, in: header, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /items/clash:',
  '    get:',
  '      parameters:',
  '        - { name: q, in: query, x-stainless-param: limit, schema: { type: string } }',
  '        - { name: limit, in: query, schema: { type: integer } }',
  "      responses: { '204': { description: ok } }",
  '  /items/{item_id}/profile:',
  '    get:',
  '      parameters:',
  '        - { name: item_id, in: path, required: true, schema: { type: string } }',
  '      responses:',
  "        '200':",
  '          description: The profile.',
  "          content: { application/scim+json: { schema: { $ref: '#/components/schemas/Item' } } }",
  '  /items/lookup:',
  '    get:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema: { type: object, required: [name], properties: { name: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  '  /items/note:',
  '    patch:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema: { type: string, properties: { email: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  '  /cache/{key}:',
  '    delete:',
  '      parameters:',
  '        - { name: key, in: path, required: true, schema: { type: string } }',
  "      responses: { '200': { description: Purged., content: { application/json: {} } } }",
  'components:',
  '  schemas:',
  '    Item:',
  '      type: object',
  '      properties:',
  '        id: { type: string }',
].join('\n');

/** The config binding the methods TypeScript writes. */
const configLines = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  $client:',
  '    methods:',
  '      purge: delete /cache/{key}',
  '  items:',
  '    models: { item: Item }',
  '    methods:',
  '      create_batch: { endpoint: post /items/batch, body_param_name: items }',
  '      create_map: post /items/map',
  '      create_union: post /items/union',
  '      list_notes: { endpoint: get /items/notes, positional_params: [since] }',
  '      list: { endpoint: get /items, positional_params: [cursor] }',
  '      search: get /items/search',
  '      tag: { endpoint: post /items/tags, positional_params: [name] }',
  '      delete: delete /items/{item_id}',
  '      dry_batch: post /items/dry-batch',
  '      open: post /items/open',
  '      ping: post /items/ping',
  '      close: post /items/closed',
  '      archive: post /items/{item_id}/archive',
  '      profile: get /items/{item_id}/profile',
  '      lookup: get /items/lookup',
  '      note: patch /items/note',
  '      create_bare: post /items/bare',
  '      amend: patch /items/amend',
  '      delete_pair: delete /items/{item_id}/{sub_id}/pair',
];

const stubServer = createStubServer();

/** A method of the generated client that takes positional arguments and a params object. */
type GeneratedMethod = (...args: unknown[]) => Promise<unknown>;

/** The generated client, as the wire tests reach its resources. */
interface IGeneratedClient {
  items: Record<
    | 'createBatch'
    | 'list'
    | 'search'
    | 'tag'
    | 'delete'
    | 'archive'
    | 'dryBatch'
    | 'profile'
    | 'lookup'
    | 'note'
    | 'createBare'
    | 'amend'
    | 'deletePair',
    GeneratedMethod
  >;
}

/** The part of the generated `src/client.ts` the wire tests import. */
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
 * Builds the spec's SDK model through the real pipeline.
 *
 * @param extraMethodLines - lines added under `resources.items.methods:`, indented six spaces.
 * @returns the SDK model.
 */
async function buildModel(extraMethodLines: readonly string[] = []): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, [...configLines, ...extraMethodLines, ''].join('\n'));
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
    throw new Error('the items spec did not load');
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

/**
 * Builds and writes the SDK, and returns a client pointed at the stub server, which answers every
 * request with an empty object.
 */
async function startClient(): Promise<IGeneratedClient> {
  const files = await typeScriptWriter.write(await buildModel(), context);
  stubServer.reset(() => ({ body: {} }));
  const generated = await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory);
  return new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });
}

describe('whole bodies, non-path positionals and renamed parameters in TypeScript (F6, F8, F19)', () => {
  it('refuses nothing, and the SDK and its tests compile strictly', async () => {
    const model = await buildModel();
    const files = await typeScriptWriter.write(model, context);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('writes a map and a union body whole, an optional positional before required params as T | undefined, and a $client DELETE', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = contentOf(files, 'src/client.ts');

    expect(items).toContain(
      'createMap(body: Record<string, string>, options?: RequestOptions): APIPromise<void> {',
    );
    expect(items).toMatch(
      /createUnion\(\s*body: \{ note\?: string \} & \(ItemParam \| \{ code\?: string \}\),/,
    );
    expect(items).toMatch(
      /listNotes\(\s*since: string \| undefined,\s*query: ItemListNotesParams,/,
    );
    expect(client).toContain(
      "import { buildHeaders, type HeadersLike, type NullableHeaders } from './internal/headers';",
    );
    expect(client).toContain('purge(key: string, options?: RequestOptions): APIPromise<void> {');
  });

  it('an array body writes createBatch(items: Array<ItemParam>), Item being a response too (TS-2), and sends the array', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.createBatch([{ id: 'i1' }, { id: 'i2' }]);

    expect(items).toContain(
      'createBatch(items: Array<ItemParam>, options?: RequestOptions): APIPromise<void> {',
    );
    expect(items.replace(/\s+/g, ' ')).toContain(
      "return this._client.post('/items/batch', { body: items, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(items).not.toContain('ItemCreateBatchParams');
    expect(stubServer.received).toEqual([
      { method: 'POST', url: '/items/batch', body: [{ id: 'i1' }, { id: 'i2' }] },
    ]);
  });

  it('positional_params [cursor] on a query param writes list(cursor) and sends ?cursor=', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.list('c1', { limit: 5 });

    expect(items).toContain(
      'list(\n    cursor?: string,\n    query: ItemListParams | null | undefined = {},\n    options?: RequestOptions,\n  ): APIPromise<void> {',
    );
    expect(items.replace(/\s+/g, ' ')).toContain(
      "return this._client.get('/items', { query: { ...query, cursor }, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(items).toMatch(/export interface ItemListParams \{\n {2}limit\?: number;\n\}/);
    expect(stubServer.received).toEqual([
      { method: 'GET', url: '/items?limit=5&cursor=c1', body: null },
    ]);
  });

  it('positional_params [name] on a body field writes tag(name) and sends it in the body', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.tag('red', { colour: 'blue' });

    expect(items).toContain(
      'tag(name: string, body: ItemTagParams | null | undefined = {}, options?: RequestOptions): APIPromise<void> {',
    );
    expect(items.replace(/\s+/g, ' ')).toContain(
      "return this._client.post('/items/tags', { body: { ...body, name }, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(stubServer.received).toEqual([
      { method: 'POST', url: '/items/tags', body: { colour: 'blue', name: 'red' } },
    ]);
  });

  it('x-stainless-param renames a query field and sends it under its wire name (40-R1)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.search({ query_text: 'shoes', limit: 2 });

    expect(items).toMatch(
      /export interface ItemSearchParams \{\n {2}limit\?: number;\n\n {2}query_text\?: string;\n\}/,
    );
    expect(items).toContain('const { query_text: queryText, ...query } = params ?? {};');
    expect(items.replace(/\s+/g, ' ')).toContain(
      "return this._client.get('/items/search', { query: { ...query, q: queryText }, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(contentOf(files, 'tests/api-resources/items.test.ts')).toContain(
      "client.items.search({ limit: 0, query_text: 'query_text' })",
    );
    expect(stubServer.received).toEqual([
      { method: 'GET', url: '/items/search?limit=2&q=shoes', body: null },
    ]);
  });

  it('a schemaless JSON DELETE returns APIPromise<void> and sends Accept: */* (40-R2)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.delete('i1', { headers: { 'X-Trace': 't1' } });

    expect(items).toContain("import { buildHeaders } from '../internal/headers';");
    expect(items).toContain('delete(itemID: string, options?: RequestOptions): APIPromise<void> {');
    expect(items).toMatch(
      /return this\._client\.delete\(`\/items\/\$\{encodeURIComponent\(itemID\)\}`, \{\n {6}\.\.\.options,\n {6}headers: buildHeaders\(\[\{ Accept: '\*\/\*' \}, options\?\.headers\]\),\n {4}\}\);/,
    );
    expect(stubServer.received).toEqual([{ method: 'DELETE', url: '/items/i1', body: null }]);
    expect(stubServer.receivedHeaders[0]).toMatchObject({ accept: '*/*', 'x-trace': 't1' });
  });

  it('a response with no content is asked for with Accept: */*, on a DELETE and on any other verb, under the caller headers (F46 T3)', async () => {
    const client = await startClient();

    await client.items.deletePair('s1', { item_id: 'i1', body: { force: true } });
    await client.items.archive('i1', { headers: { 'X-Trace': 't1' } });
    await client.items.archive('i1', { headers: { Accept: 'text/plain' } });

    expect(stubServer.receivedHeaders).toMatchObject([
      { accept: '*/*' },
      { accept: '*/*', 'x-trace': 't1' },
      { accept: 'text/plain' },
    ]);
  });

  it('a success response sent as application/scim+json asks for it in Accept, under the caller headers (T12)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.profile('i1', { headers: { 'X-Trace': 't1' } });

    expect(items).toContain(
      "headers: buildHeaders([{ Accept: 'application/scim+json' }, options?.headers])",
    );
    expect(stubServer.receivedHeaders[0]).toMatchObject({
      accept: 'application/scim+json',
      'x-trace': 't1',
    });
  });

  it('a GET with a requestBody keeps its method, with no body in the signature, the request or the test (T14)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const itemsTest = contentOf(files, 'tests/api-resources/items.test.ts');
    const client = await startClient();

    await client.items.lookup();

    expect(items).toContain('lookup(options?: RequestOptions): APIPromise<void> {');
    expect(items.replace(/\s+/g, ' ')).toContain(
      "return this._client.get('/items/lookup', { ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(itemsTest).toContain('client.items.lookup()');
    expect(itemsTest).not.toContain('client.items.lookup({');
    expect(stubServer.received).toEqual([{ method: 'GET', url: '/items/lookup', body: null }]);
  });

  it('a type: string body that lists properties is typed, sent and tested as a string (T18)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const itemsTest = contentOf(files, 'tests/api-resources/items.test.ts');
    const client = await startClient();

    await client.items.note('hello');

    expect(items).toContain('note(body: string, options?: RequestOptions): APIPromise<void> {');
    expect(itemsTest).toMatch(/client\.items\.note\('[^']*'\)/);
    expect(stubServer.received).toEqual([{ method: 'PATCH', url: '/items/note', body: 'hello' }]);
  });

  it('a requestBody with content application/json and no schema writes create(body?: unknown) and sends it whole', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.createBare({ a: 1 });

    expect(items).toContain(
      'createBare(body?: unknown, options?: RequestOptions): APIPromise<void> {',
    );
    expect(items.replace(/\s+/g, ' ')).toContain(
      "'/items/bare', { body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), }",
    );
    expect(stubServer.received).toEqual([{ method: 'POST', url: '/items/bare', body: { a: 1 } }]);
  });

  it("a caller's own Content-Type wins over the merge-patch+json the method names", async () => {
    const client = await startClient();

    await client.items.amend({ name: 'n' }, { headers: { 'Content-Type': 'application/json' } });

    expect(stubServer.receivedHeaders[0]).toMatchObject({ 'content-type': 'application/json' });
  });

  it('a schema-less body beside a path params field is the params field body, sent whole (CF-M2c 1)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.deletePair('s1', { item_id: 'i1', body: { a: 1 } });

    expect(items).toMatch(/deletePair\(\s*subID: string,\s*params: ItemDeletePairParams,/);
    expect(items).toContain('const { item_id: itemID, body } = params;');
    expect(stubServer.received).toEqual([
      { method: 'DELETE', url: '/items/i1/s1/pair', body: { a: 1 } },
    ]);
  });

  it('properties beside additionalProperties stays jsonBodyWithoutFields, owner F19 (phase 2)', async () => {
    const model = await buildModel(['      create_extras: post /items/extras']);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.jsonBodyWithoutFields,
      ),
    ).toMatchObject({
      owner: 'F19 (phase 2)',
      specPointer: '/paths/~1items~1extras/post/requestBody',
      description:
        'method items.create_extras: JSON request body with properties or composed models beside additionalProperties; no params object carries it yet',
    });
  });

  it('a merge-patch+json body sends Content-Type: application/merge-patch+json, under the caller headers', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.amend({ name: 'n' }, { headers: { 'X-Trace': 't1' } });

    expect(items.replace(/\s+/g, ' ')).toContain(
      "headers: buildHeaders([ { 'Content-Type': 'application/merge-patch+json', Accept: '*/*' }, options?.headers, ])",
    );
    expect(stubServer.received).toEqual([
      { method: 'PATCH', url: '/items/amend', body: { name: 'n' } },
    ]);
    expect(stubServer.receivedHeaders[0]).toMatchObject({
      'content-type': 'application/merge-patch+json',
      'x-trace': 't1',
    });
  });

  it('a success media type x-stainless-only leaves TypeScript out of is refused, owner F15 (phase 2)', async () => {
    const model = await buildModel(['      report: get /items/report']);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.excludedResponseMediaType,
      ),
    ).toMatchObject({
      owner: 'F15 (phase 2)',
      description:
        'method items.report: x-stainless-only leaves TypeScript out of the application/json response, and reading another media type is not written yet',
    });
  });

  it('writes a whole body beside a query params argument as dryBatch(body, query) and sends both (T40-c)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.dryBatch(['a', 'b'], { dry_run: true });

    expect(items).toMatch(
      /dryBatch\(\s*body\?: Array<string>,\s*query: ItemDryBatchParams \| null \| undefined = \{\},\s*options\?: RequestOptions,\s*\): APIPromise<void> \{/,
    );
    expect(items.replace(/\s+/g, ' ')).toContain(
      "'/items/dry-batch', { query, body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), }",
    );
    expect(stubServer.received).toEqual([
      { method: 'POST', url: '/items/dry-batch?dry_run=true', body: ['a', 'b'] },
    ]);
  });

  it('writes a bare object body as a free-form map, and an empty or closed one as its named empty interface (T40-a, T40-b)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');

    expect(items).toContain(
      'open(body: Record<string, unknown>, options?: RequestOptions): APIPromise<void> {',
    );
    expect(items).toContain(
      'ping(body?: ItemPingParams, options?: RequestOptions): APIPromise<void> {',
    );
    expect(items).toContain(
      'close(body?: ItemCloseParams, options?: RequestOptions): APIPromise<void> {',
    );
    expect(items).toContain('export interface ItemPingParams {}');
    expect(items).toContain('export interface ItemCloseParams {}');
    expect(items.replace(/\s+/g, ' ')).toContain(
      "return this._client.post('/items/ping', { body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
  });

  it('names a renamed positional path parameter by its SDK name in the signature and the path (40-R1)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const items = contentOf(files, 'src/resources/items.ts');
    const client = await startClient();

    await client.items.archive('a/b');

    expect(items).toContain('archive(id: string, options?: RequestOptions): APIPromise<void> {');
    expect(items).toMatch(/`\/items\/\$\{encodeURIComponent\(id\)\}\/archive`/);
    expect(stubServer.received).toEqual([
      { method: 'POST', url: '/items/a%2Fb/archive', body: null },
    ]);
  });

  it('writes a positional header parameter as a local sent through buildHeaders', async () => {
    const files = await typeScriptWriter.write(
      await buildModel([
        '      trace: { endpoint: get /items/trace, positional_params: [x-trace] }',
      ]),
      context,
    );
    const items = contentOf(files, 'src/resources/items.ts');

    expect(items).toContain('trace(xTrace?: string, options?: RequestOptions): APIPromise<void> {');
    expect(items.replace(/\s+/g, ' ')).toContain(
      "headers: buildHeaders([ { ...(xTrace?.toString() != null ? { 'x-trace': xTrace?.toString() } : undefined), Accept: '*/*' }, options?.headers, ])",
    );
  });

  it('refuses a field renamed to another field name, which the params type would hold twice', async () => {
    const model = await buildModel(['      clash: get /items/clash']);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.duplicateParamsField,
      ),
    ).toMatchObject({
      owner: 'F21 (phase 2)',
      specPointer: '/paths/~1items~1clash/get/parameters/0',
      description:
        "method items.clash: parameters limit and q would both be the params field 'limit'",
    });
    expect(typeScriptWriter.findUnwritableShapes(model).map(({ kind }) => kind)).not.toContain(
      UnwritableShapeKind.unsafeLocalName,
    );
  });

  it('refuses a whole-body argument named options, which the method already uses', async () => {
    const model = await buildModel([
      '      create_options: { endpoint: post /items/batch, body_param_name: options }',
    ]);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.unsafeLocalName,
      ),
    ).toMatchObject({
      owner: 'F21 (phase 2)',
      description:
        "method items.create_options: parameter options would be the local 'options', which is reserved or already used in the method",
    });
  });
});

/** The text of a consumer's `Acme` client, which every consumer file below starts from. */
const consumerPreamble = [
  "import { Acme } from 'acme';",
  "import type { APIPromise } from 'acme/core/api-promise';",
  '',
  'type IsExact<Left, Right> = (<T>() => T extends Left ? 1 : 2) extends <T>() => T extends Right ? 1 : 2 ? true : false;',
  "const client = new Acme({ baseURL: 'http://localhost' });",
  '',
];

/**
 * Compiles the SDK beside one consumer file, which holds `consumerLines` after the preamble.
 *
 * @param consumerLines - the consumer's statements, which call `client.items`.
 * @returns tsc's outcome for the SDK, its generated tests and the consumer.
 */
async function compileWithConsumer(consumerLines: readonly string[]): Promise<ICompileOutcome> {
  const files = await typeScriptWriter.write(await buildModel(), context);
  const consumer: IOutputFile = {
    path: 'tests/items-consumer.ts',
    content: [...consumerPreamble, ...consumerLines, ''].join('\n'),
  };
  return compileStrictly([...files, consumer], temporaryDirectory, packageName);
}

describe('the items.open, items.ping and items.close methods type-check for a consumer (F21)', () => {
  it('client.items.ping() compiles and is APIPromise<void>', async () => {
    const outcome = await compileWithConsumer([
      'const pending = client.items.ping();',
      'const isVoidPromise: IsExact<typeof pending, APIPromise<void>> = true;',
      'export { isVoidPromise };',
    ]);

    expect(outcome).toEqual({ status: 0, output: '' });
  });

  it('client.items.open(42) does not compile, for its body is a Record<string, unknown>', async () => {
    const outcome = await compileWithConsumer(['client.items.open(42);']);

    expect(outcome.status).not.toBe(0);
    expect(outcome.output).toContain('tests/items-consumer.ts');
    expect(outcome.output).toContain(
      "TS2345: Argument of type 'number' is not assignable to parameter of type 'Record<string, unknown>'",
    );
  });

  it('client.items.open({ … }) compiles with a free-form body', async () => {
    const outcome = await compileWithConsumer(['client.items.open({ reason: 1, nested: {} });']);

    expect(outcome).toEqual({ status: 0, output: '' });
  });

  it('client.items.close({ … }) compiles with its params, and client.items.close(null) does not', async () => {
    const accepted = await compileWithConsumer([
      "import type { ItemCloseParams } from 'acme/resources/items';",
      'const params: ItemCloseParams = {};',
      'client.items.close(params);',
      'client.items.close({});',
      'client.items.close();',
    ]);
    const refused = await compileWithConsumer(['client.items.close(null);']);

    expect(accepted).toEqual({ status: 0, output: '' });
    expect(refused.status).not.toBe(0);
    expect(refused.output).toContain('tests/items-consumer.ts');
    expect(refused.output).toContain(
      "TS2345: Argument of type 'null' is not assignable to parameter of type 'ItemCloseParams | undefined'",
    );
  });
});
