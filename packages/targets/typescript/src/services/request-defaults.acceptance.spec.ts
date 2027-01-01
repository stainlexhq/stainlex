import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-request-defaults-'));
const stubServer = createStubServer();

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/**
 * A health check the client reads itself, a card create with a JSON body, an export, a read, and a
 * paginated history.
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Cards, version: 1.0.0 }',
  'paths:',
  '  /health:',
  '    get:',
  "      responses: { '204': { description: ok } }",
  '  /cards:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema: { type: object, properties: { name: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  '  /cards/export:',
  '    post:',
  "      responses: { '204': { description: ok } }",
  '  /cards/{card_id}:',
  '    get:',
  '      parameters:',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /cards/history:',
  '    get:',
  '      parameters:',
  '        - { name: after, in: query, schema: { type: string } }',
  '      responses:',
  "        '200':",
  '          description: ok',
  '          content:',
  '            application/json:',
  '              schema:',
  '                type: object',
  '                properties:',
  '                  data: { type: array, items: { type: object } }',
  '                  next_cursor: { type: string, nullable: true }',
  '                  has_more: { type: boolean }',
  '',
].join('\n');

/** Method defaults on a body method, a bodiless method, a paginated GET and a `$client` method. */
const configYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'client_settings:',
  '  idempotency: { header: Idempotency-Key }',
  'pagination:',
  '  - name: cursor_page',
  '    type: cursor',
  '    request:',
  '      after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
  '    response:',
  '      data: { type: array, x-stainless-pagination-property: { purpose: items } }',
  '      next_cursor:',
  '        type: string',
  '        x-stainless-pagination-property: { purpose: next_cursor_field }',
  '      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page } }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  $client:',
  '    methods:',
  '      health:',
  '        endpoint: get /health',
  '        default_request_options: { max_retries: 0 }',
  '  cards:',
  '    methods:',
  '      create:',
  '        endpoint: post /cards',
  '        default_request_options: { max_retries: 0 }',
  '      export:',
  '        endpoint: post /cards/export',
  '        default_request_options: { timeout: 2000, max_retries: 0 }',
  '      retrieve: get /cards/{card_id}',
  '      history:',
  '        endpoint: get /cards/history',
  '        paginated: cursor_page',
  '        default_request_options: { timeout: PT3S }',
  '',
].join('\n');

/** The per-call options these tests pass. */
interface IGeneratedRequestOptions {
  maxRetries?: number;
}

/** The `cards` resource of the generated client. */
interface IGeneratedCards {
  create(body: Record<string, string>, options?: IGeneratedRequestOptions): PromiseLike<unknown>;
  export(options?: IGeneratedRequestOptions): PromiseLike<unknown>;
  retrieve(cardID: string, options?: IGeneratedRequestOptions): PromiseLike<unknown>;
}

/** The generated client, through the methods these tests call. */
interface IGeneratedClient {
  cards: IGeneratedCards;
}

/** The part of the generated `src/client.ts` these tests import. */
interface IGeneratedClientModule {
  Acme: new (options: Record<string, string | number>) => IGeneratedClient;
}

/**
 * Builds the SDK model of the fixture through the real pipeline.
 *
 * @returns the SDK model.
 */
async function buildModel(): Promise<ISdkModel> {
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
    throw new Error('the request defaults fixture did not load');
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

/**
 * Reads one written file.
 *
 * @param path - the file's path in the SDK.
 * @returns its content.
 */
function readWritten(path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

let model: ISdkModel;
let files: readonly IOutputFile[];
let Acme: IGeneratedClientModule['Acme'];

beforeAll(async () => {
  await stubServer.start();
  model = await buildModel();
  files = await typeScriptWriter.write(model, context);
  ({ Acme } = await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory));
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe('method request defaults in TypeScript (F12 contract 2, M2-Q45, M2a task 28)', () => {
  it("a method's timeout 2000 is written before ...options", () => {
    const cards = readWritten('src/resources/cards.ts');

    expect(cards.replace(/\s+/g, ' ')).toContain(
      "return this._client.post('/cards/export', { timeout: 2000, maxRetries: 0, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
  });

  it('the params entries come first, and a method without defaults adds none', () => {
    const cards = readWritten('src/resources/cards.ts');

    expect(cards.replace(/\s+/g, ' ')).toContain(
      "return this._client.post('/cards', { body, maxRetries: 0, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(cards.replace(/\s+/g, ' ')).toContain(
      "encodeURIComponent(cardID)}`, { ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
  });

  it('a paginated GET passes its defaults to getAPIList', () => {
    expect(readWritten('src/resources/cards.ts')).toContain(
      "getAPIList('/cards/history', CursorPage<{}>, { query, timeout: 3000, ...options });",
    );
  });

  it('a $client method writes its defaults in client.ts', () => {
    expect(readWritten('src/client.ts').replace(/\s+/g, ' ')).toContain(
      "return this.get('/health', { maxRetries: 0, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
  });

  it('maxRetries 0 makes one attempt against a 503, and a per-request maxRetries 1 wins', async () => {
    const client = new Acme({ baseURL: stubServer.baseUrl });
    stubServer.reset(() => ({ status: 503, body: {} }));
    await expect(client.cards.export()).rejects.toThrow();
    expect(stubServer.received).toHaveLength(1);

    stubServer.reset(() => ({ status: 503, body: {} }));
    await expect(client.cards.export({ maxRetries: 1 })).rejects.toThrow();
    expect(stubServer.received).toHaveLength(2);
  });

  it('a method maxRetries 0 beats a constructor maxRetries 5: a 503 gets one attempt', async () => {
    const client = new Acme({ baseURL: stubServer.baseUrl, maxRetries: 5 });
    stubServer.reset(() => ({ status: 503, body: {} }));
    await expect(client.cards.export()).rejects.toThrow();
    expect(stubServer.received).toHaveLength(1);
  });

  it('a POST sends a stainless-node-retry key in Idempotency-Key, and a GET sends none (M2a task 29)', async () => {
    const client = new Acme({ baseURL: stubServer.baseUrl });
    stubServer.reset(() => ({ status: 204, body: {} }));
    await client.cards.create({ name: 'n' });
    await client.cards.retrieve('c_1');

    const [postHeaders, getHeaders] = stubServer.receivedHeaders;
    expect(postHeaders?.['idempotency-key']).toMatch(/^stainless-node-retry-[0-9a-f-]{36}$/);
    expect(getHeaders?.['idempotency-key']).toBeUndefined();
  });

  it("export's timeout 2000 sends X-Stainless-Timeout: 2, and retrieve, with no timeout of its own, sends none (ruling OD-42)", async () => {
    const client = new Acme({ baseURL: stubServer.baseUrl });
    stubServer.reset(() => ({ status: 204, body: {} }));
    await client.cards.export();
    await client.cards.retrieve('c_1');

    expect(stubServer.receivedHeaders.map((headers) => headers['x-stainless-timeout'])).toEqual([
      '2',
      undefined,
    ]);
    expect(stubServer.receivedHeaders.map((headers) => headers['x-stainless-retry-count'])).toEqual(
      ['0', '0'],
    );
  });

  it('User-Agent is Acme/JS 0.1.0-alpha.1, beside the six platform headers (F18 contract 9, M2a task 32)', async () => {
    const client = new Acme({ baseURL: stubServer.baseUrl });
    stubServer.reset(() => ({ status: 204, body: {} }));
    await client.cards.retrieve('c_1');

    const [headers] = stubServer.receivedHeaders;
    expect(headers?.['user-agent']).toBe('Acme/JS 0.1.0-alpha.1');
    expect(headers).toMatchObject({
      'x-stainless-lang': 'js',
      'x-stainless-package-version': '0.1.0-alpha.1',
      'x-stainless-runtime': 'node',
      'x-stainless-runtime-version': process.version,
    });
    expect(headers?.['x-stainless-os']).toMatch(
      /^(?:MacOS|Linux|Windows|FreeBSD|OpenBSD|Other:.+)$/,
    );
    expect(headers?.['x-stainless-arch']).toMatch(/^(?:x32|x64|arm|arm64|other:.+)$/);
  });

  it('the SDK compiles strictly, with its generated tests, and nothing is unwritable', () => {
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    const outcome = compileStrictly(files, temporaryDirectory, packageName);

    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });
});
