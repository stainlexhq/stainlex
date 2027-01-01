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
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-parameter-locations-'));

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/**
 * A spec whose methods take parameters from several places: a card under a customer (two path
 * parameters), a limit that takes a path, a query and a body parameter, a search with a query and a
 * body, a list with a path and a query parameter, and a lookup with a header parameter.
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Locations API, version: 1.0.0 }',
  'paths:',
  '  /customers/{customer_id}/cards/{card_id}:',
  '    get:',
  '      parameters:',
  '        - { name: customer_id, in: path, required: true, schema: { type: string } }',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  '      responses:',
  "        '200':",
  '          description: The card.',
  '          content:',
  '            application/json:',
  "              schema: { $ref: '#/components/schemas/Card' }",
  '  /customers/{customer_id}/cards/{card_id}/limit:',
  '    post:',
  '      parameters:',
  '        - { name: customer_id, in: path, required: true, description: Unique identifier, schema: { type: string } }',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  '        - { name: dry_run, in: query, schema: { type: boolean } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [amount]',
  '              properties:',
  '                amount: { type: integer }',
  '                note: { type: string }',
  "      responses: { '204': { description: ok } }",
  '  /cards/search:',
  '    post:',
  '      parameters:',
  '        - { name: page, in: query, schema: { type: integer } }',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties:',
  '                term: { type: string }',
  "      responses: { '204': { description: ok } }",
  '  /customers/{customer_id}/cards/{card_id}/events:',
  '    get:',
  '      parameters:',
  '        - { name: customer_id, in: path, required: true, schema: { type: string } }',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  '        - { name: status, in: query, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /reports:',
  '    get:',
  '      parameters:',
  '        - { name: since, in: query, schema: { type: string, description: Only newer entries } }',
  '        - { name: until, in: query, description: Only older entries, schema: { type: string } }',
  '        - { name: legacy, in: query, deprecated: true, x-stainless-deprecation-message: Use scope, schema: { type: string } }',
  '        - { name: scope, in: query, schema: { $ref: "#/components/schemas/Scope" } }',
  "      responses: { '204': { description: ok } }",
  '  /drafts:',
  '    post:',
  '      parameters:',
  '        - { name: default, in: query, schema: { type: string } }',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema: { type: object, properties: { title: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  '  /boxes/{body}/items/{item_id}:',
  '    get:',
  '      parameters:',
  '        - { name: body, in: path, required: true, schema: { type: string } }',
  '        - { name: item_id, in: path, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /lookups:',
  '    get:',
  '      parameters:',
  '        - { name: anthropic-beta, in: header, schema: { type: array, items: { type: string } } }',
  '        - { name: limit, in: query, schema: { type: integer } }',
  "      responses: { '204': { description: ok } }",
  '  /traces:',
  '    get:',
  '      parameters:',
  '        - { name: x-trace-id, in: header, schema: { type: string, nullable: true } }',
  '        - { name: x-tenant, in: header, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /blobs:',
  '    get:',
  '      parameters:',
  '        - { name: x-blob, in: header, schema: {} }',
  '        - { name: x-meta, in: header, schema: { type: object, properties: { a: { type: string } } } }',
  '        - { name: x-list, in: header, schema: { type: array, items: { type: object, properties: { a: { type: string } } } } }',
  '        - { name: x-union, in: header, schema: { oneOf: [{ type: string }, { type: object, properties: { a: { type: string } } }] } }',
  "        - { name: x-alias, in: header, schema: { $ref: '#/components/schemas/Tag' } }",
  "      responses: { '204': { description: ok } }",
  '  /purges:',
  '    delete:',
  '      parameters:',
  '        - { name: x-trace-id, in: header, schema: { type: string } }',
  '        - { name: x-mode, in: header, required: true, schema: { type: string, enum: [fast], x-stainless-const: true } }',
  "      responses: { '200': { description: Purged., content: { application/json: {} } } }",
  '  /crumbs:',
  '    get:',
  '      parameters:',
  '        - { name: session, in: cookie, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  'components:',
  '  schemas:',
  '    Tag: { type: string }',
  '    Scope: { type: string, description: Where it applies }',
  '    Card:',
  '      type: object',
  '      properties:',
  '        id: { type: string }',
].join('\n');

/** The config binding every method of the spec. */
const configLines = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  customers:',
  '    subresources:',
  '      cards:',
  '        models: { card: Card }',
  '        methods:',
  '          retrieve: get /customers/{customer_id}/cards/{card_id}',
  '          set_limit: post /customers/{customer_id}/cards/{card_id}/limit',
  '          list_events: get /customers/{customer_id}/cards/{card_id}/events',
  '  cards:',
  '    methods:',
  '      search: post /cards/search',
  '      report: get /reports',
  '      lookup: get /lookups',
  '      trace: get /traces',
  '      purge: delete /purges',
  '',
];

const stubServer = createStubServer();

/** The params the wire tests pass, as the generated methods take them. */
type WireParams = Record<string, unknown>;

/** A method of the generated client that takes positional arguments and a params object. */
type GeneratedMethod = (...args: unknown[]) => Promise<unknown>;

/** The generated client, as the wire tests reach its resources. */
interface IGeneratedClient {
  cards: { search: GeneratedMethod; lookup: GeneratedMethod; trace: GeneratedMethod };
  customers: {
    cards: { retrieve: GeneratedMethod; setLimit: GeneratedMethod; listEvents: GeneratedMethod };
  };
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
 * Builds the SDK from the spec and the config, writes it, and returns a client pointed at the stub
 * server, which answers every request with a card.
 */
async function startClient(): Promise<IGeneratedClient> {
  const files = await typeScriptWriter.write(await buildModel(), context);
  stubServer.reset(() => ({ body: { id: 'k1' } }));
  const generated = await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory);
  return new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });
}

/**
 * Builds the spec's SDK model through the real pipeline.
 *
 * @param extraConfigLines - lines added under `resources:`, indented two spaces.
 * @returns the SDK model.
 */
async function buildModel(extraConfigLines: readonly string[] = []): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, [...configLines, ...extraConfigLines].join('\n'));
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
    throw new Error('the locations spec did not load');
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

describe('parameters from several locations in TypeScript (F6, F19, F21)', () => {
  it('writes retrieve(cardID, { customer_id }) and requests the path from both', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/customers/cards.ts');

    expect(cards).toContain(
      'retrieve(cardID: string, params: CardRetrieveParams, options?: RequestOptions): APIPromise<Card> {',
    );
    expect(cards).toContain('const { customer_id: customerID } = params;');
    expect(cards).toMatch(
      /`\/customers\/\$\{encodeURIComponent\(customerID\)\}\/cards\/\$\{encodeURIComponent\(cardID\)\}`/,
    );
    expect(cards).toMatch(/export interface CardRetrieveParams \{\n {2}customer_id: string;\n\}/);
    expect(contentOf(files, 'tests/api-resources/customers/cards.test.ts')).toContain(
      "client.customers.cards.retrieve('card_id', { customer_id: 'customer_id' })",
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('sends a query beside a body as ?page and the body fields only', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain(
      'search(params: CardSearchParams | null | undefined = {}, options?: RequestOptions): APIPromise<void> {',
    );
    expect(cards).toContain('const { page, ...body } = params ?? {};');
    expect(cards.replace(/\s+/g, ' ')).toContain(
      "'/cards/search', { query: { page }, body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), }",
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('sends a query beside a path field as the rest of the params', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/customers/cards.ts');

    expect(cards).toContain('const { customer_id: customerID, ...query } = params;');
    expect(cards.replace(/\s+/g, ' ')).toContain(
      "{ query, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]) }",
    );
  });

  it('carries Path param, Query param and Body param prefixes when the fields mix locations', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/customers/cards.ts');
    const topLevelCards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain(
      'const { customer_id: customerID, dry_run: dryRun, ...body } = params;',
    );
    expect(cards.replace(/\s+/g, ' ')).toContain(
      "{ query: { dry_run: dryRun }, body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), }",
    );
    expect(cards).toContain('/**\n   * Path param\n   */\n  customer_id: string;');
    expect(cards).toContain('/**\n   * Query param\n   */\n  dry_run?: boolean;');
    expect(cards).toContain('/**\n   * Body param\n   */\n  amount: number;');
    expect(topLevelCards).toContain('/**\n   * Query param\n   */\n  page?: number;');
  });

  it('a mixed params field reads Path param: Unique identifier', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/customers/cards.ts');

    expect(cards).toContain(
      '/**\n   * Path param: Unique identifier\n   */\n  customer_id: string;',
    );
  });

  it('with no description it reads Path param', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/customers/cards.ts');

    expect(cards).toContain('/**\n   * Path param\n   */\n  customer_id: string;');
  });

  it('the params type tags a Parameter Object deprecated flag as it tags a schema deprecated flag', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain('/**\n   * @deprecated Use scope\n   */\n  legacy?: string;');
  });

  it('a query-only params field carries its description alone, through a $ref too', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain('/**\n   * Only newer entries\n   */\n  since?: string;');
    expect(cards).toContain('/**\n   * Only older entries\n   */\n  until?: string;');
    expect(cards).toContain('/**\n   * Where it applies\n   */\n  scope?: string;');
  });

  it('sends ?page=2 and the body fields only on the wire', async () => {
    const client = await startClient();
    const params: WireParams = { page: 2, term: 'visa' };

    await client.cards.search(params);

    expect(stubServer.received).toEqual([
      { method: 'POST', url: '/cards/search?page=2', body: { term: 'visa' } },
    ]);
  });

  it('requests /customers/c1/cards/k1 from both path parameters', async () => {
    const client = await startClient();

    await client.customers.cards.retrieve('k1', { customer_id: 'c1' });

    expect(stubServer.received).toEqual([
      { method: 'GET', url: '/customers/c1/cards/k1', body: null },
    ]);
  });

  it('sends the path, the query and the body of one params object each to its own place', async () => {
    const client = await startClient();

    await client.customers.cards.setLimit('k1', {
      customer_id: 'c1',
      dry_run: true,
      amount: 5,
      note: 'raise',
    });

    expect(stubServer.received).toEqual([
      {
        method: 'POST',
        url: '/customers/c1/cards/k1/limit?dry_run=true',
        body: { amount: 5, note: 'raise' },
      },
    ]);
  });

  it('an undocumented param on a POST reaches the body through the rest spread, and options.body replaces the body (F18 contract 4)', async () => {
    const client = await startClient();
    const params: WireParams = { customer_id: 'c1', amount: 5, undocumented: 'kept' };

    await client.customers.cards.setLimit('k1', params);
    await client.customers.cards.setLimit('k1', params, { body: { replaced: true } });

    expect(stubServer.received).toEqual([
      {
        method: 'POST',
        url: '/customers/c1/cards/k1/limit',
        body: { amount: 5, undocumented: 'kept' },
      },
      { method: 'POST', url: '/customers/c1/cards/k1/limit', body: { replaced: true } },
    ]);
  });

  it('an undocumented param on a GET reaches the query through the rest spread, and options.query replaces the query (F18 contract 4)', async () => {
    const client = await startClient();
    const params: WireParams = { customer_id: 'c1', status: 'open', undocumented: 'kept' };

    await client.customers.cards.listEvents('k1', params);
    await client.customers.cards.listEvents('k1', params, { query: { replaced: 'yes' } });

    expect(stubServer.received).toEqual([
      {
        method: 'GET',
        url: '/customers/c1/cards/k1/events?status=open&undocumented=kept',
        body: null,
      },
      { method: 'GET', url: '/customers/c1/cards/k1/events?replaced=yes', body: null },
    ]);
  });

  it('a header parameter anthropic-beta writes buildHeaders([{ ...(anthropicBeta?.toString() != null ? ... }, options?.headers])', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain("const { 'anthropic-beta': anthropicBeta, ...query } = params ?? {};");
    expect(cards.replace(/\s+/g, ' ')).toContain(
      "headers: buildHeaders([ { ...(anthropicBeta?.toString() != null ? { 'anthropic-beta': anthropicBeta?.toString() } : undefined), Accept: '*/*', }, options?.headers, ])",
    );
    expect(cards).toMatch(/import \{ buildHeaders \} from '\.\.\/internal\/headers';/);
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('writes a required header with the same spread form, named like a query name', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain("const { 'x-tenant': xTenant, 'x-trace-id': xTraceID } = params;");
    expect(cards).toContain(
      "...(xTenant?.toString() != null ? { 'x-tenant': xTenant?.toString() } : undefined)",
    );
  });

  it('the header field doc starts with Header param beside a query field, and a nullable header is non-nullable', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain("/**\n   * Header param\n   */\n  'anthropic-beta'?: Array<string>;");
    expect(cards).toContain("'x-trace-id'?: string;");
    expect(cards).not.toContain("'x-trace-id'?: string | null");
  });

  it('sends the header parameter on the wire, an array comma-joined', async () => {
    const client = await startClient();

    await client.cards.lookup({ 'anthropic-beta': ['a', 'b'], limit: 2 });

    expect(stubServer.received).toEqual([{ method: 'GET', url: '/lookups?limit=2', body: null }]);
    expect(stubServer.receivedHeaders[0]).toMatchObject({ 'anthropic-beta': 'a,b' });
  });

  it('options.headers overrides a header parameter at run time', async () => {
    const client = await startClient();

    await client.cards.lookup(
      { 'anthropic-beta': ['a'] },
      { headers: { 'anthropic-beta': 'from-options' } },
    );

    expect(stubServer.receivedHeaders[0]).toMatchObject({ 'anthropic-beta': 'from-options' });
  });

  it('writes the header parameters first and Accept after them in one buildHeaders object (AN beta/files.ts:87-91)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards.replace(/\s+/g, ' ')).toContain(
      "headers: buildHeaders([ { 'x-mode': 'fast', ...(xTraceID?.toString() != null ? { 'x-trace-id': xTraceID?.toString() } : undefined), Accept: '*/*', }, options?.headers, ])",
    );
  });

  it('fills an x-stainless-const header in as its literal, outside the params type and signature', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const cards = contentOf(files, 'src/resources/cards.ts');
    const paramsType = cards.slice(cards.indexOf('export interface CardPurgeParams'));

    expect(cards).toContain("'x-mode': 'fast'");
    expect(cards).not.toContain('xMode');
    expect(paramsType.slice(0, paramsType.indexOf('}'))).not.toContain('x-mode');
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('refuses a header parameter with no type or an object type, which toString() cannot send', async () => {
    const model = await buildModel(['  $client:', '    methods:', '      blob: get /blobs']);

    expect(
      typeScriptWriter
        .findUnwritableShapes(model)
        .filter(({ kind }) => kind === UnwritableShapeKind.headerParameterType)
        .map(({ owner, description }) => [owner, description]),
    ).toEqual([
      [
        'F19 (phase 2)',
        'method client.blob: header parameter x-blob has no type, which toString() cannot send',
      ],
      [
        'F19 (phase 2)',
        'method client.blob: header parameter x-list is an object, which toString() would send as [object Object]',
      ],
      [
        'F19 (phase 2)',
        'method client.blob: header parameter x-meta is an object, which toString() would send as [object Object]',
      ],
      [
        'F19 (phase 2)',
        'method client.blob: header parameter x-union is an object, which toString() would send as [object Object]',
      ],
    ]);
  });

  it('a cookie parameter stays refused as paramsLocation, owner F19 (phase 2)', async () => {
    const model = await buildModel(['  $client:', '    methods:', '      crumb: get /crumbs']);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.paramsLocation,
      ),
    ).toMatchObject({
      owner: 'F19 (phase 2)',
      description: 'method client.crumb: params sent in cookie',
    });
  });

  it('refuses a query field named default beside a body, which is no local name', async () => {
    const model = await buildModel(['  drafts:', '    methods:', '      create: post /drafts']);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.unsafeLocalName,
      ),
    ).toMatchObject({
      owner: 'F21 (phase 2)',
      specPointer: '/paths/~1drafts/post/parameters/0',
      description:
        "method drafts.create: parameter default would be the local 'default', which is reserved or already used in the method",
    });
  });

  it('refuses a path field named body, which would shadow the request body', async () => {
    const model = await buildModel([
      '  boxes:',
      '    methods:',
      '      retrieve_item: get /boxes/{body}/items/{item_id}',
    ]);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.unsafeLocalName,
      ),
    ).toMatchObject({
      owner: 'F21 (phase 2)',
      description:
        "method boxes.retrieve_item: parameter body would be the local 'body', which is reserved or already used in the method",
    });
  });

  it('refuses nothing for the path, query and body params of the other methods', async () => {
    const model = await buildModel();

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  });
});
