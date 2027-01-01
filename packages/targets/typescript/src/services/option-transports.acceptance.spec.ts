import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import {
  createStubServer,
  type IReceivedRequest,
  importGeneratedClient,
} from './stub-server.spec-support.js';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-option-transports-'));
const stubServer = createStubServer();

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * An API with a bearer token, a listing that declares two headers the client sends itself
 * (`acme-version`, an option's `send_in_header`, and `x-source`, a default header), a create whose body requires a `tenant` of its own, an
 * archive whose body is a `reason` constant the SDK fills in, two reads under
 * `/accounts/{account_id}` (one where the account is the positional argument, and one where it is a
 * field of the params object), and a summary the client itself reads (`$client`). A card's limits
 * (a sub-resource of `cards`) answer in `application/vnd.limits+json`, so the method writes its own `Accept`, and take a
 * header the SDK fills in (`X-Mode`) and one the call may set (`X-Trace`).
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Transports, version: 1.0.0 }',
  'security: [{ BearerAuth: [] }]',
  'components:',
  '  securitySchemes:',
  '    BearerAuth: { type: http, scheme: bearer }',
  'paths:',
  '  /cards:',
  '    get:',
  '      parameters:',
  '        - { name: acme-version, in: header, schema: { type: string } }',
  '        - { name: x-source, in: header, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties: { name: { type: string }, tenant: { type: string } }',
  '              required: [tenant]',
  "      responses: { '204': { description: ok } }",
  '  /cards/{card_id}/archive:',
  '    post:',
  '      parameters:',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [reason]',
  '              properties:',
  '                reason: { type: string, enum: [manual], x-stainless-const: true }',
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
  '  /cards/{card_id}/limits:',
  '    get:',
  '      parameters:',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  '        - name: X-Mode',
  '          in: header',
  '          required: true',
  '          schema: { type: string, enum: [strict], x-stainless-const: true }',
  '        - { name: X-Trace, in: header, schema: { type: string } }',
  '      responses:',
  "        '200':",
  '          description: ok',
  '          content: { application/vnd.limits+json: { schema: { type: object } } }',
  '  /accounts/{account_id}/summary:',
  '    get:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/{account_id}:',
  '    get:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/{account_id}/cards/{card_id}:',
  '    get:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
].join('\n');

/**
 * The config: default headers, one option per transport location, and resource default headers on
 * `cards`, which its sub-resource `limits` inherits beside its own; `limits` also names `Accept` and
 * both of its method's header parameters.
 */
const configYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'client_settings:',
  '  default_headers:',
  '    Accept: application/vnd.acme+json',
  '    X-Beta: from-config',
  '    X-Source: config',
  '    X-Kept: kept',
  '    Authorization: from-config',
  '  opts:',
  '    api_key: { type: string, auth: { security_scheme: BearerAuth } }',
  '    acme_version: { type: string, default: v3, send_in_header: Acme-Version }',
  '    beta: { type: string, nullable: true, send_in_header: X-Beta }',
  '    trace: { type: string, nullable: true, send_as_query_param: trace }',
  '    tenant: { type: string, nullable: true, send_as_body_param: tenant }',
  '    account_id: { type: string, nullable: true, send_as_path_param: account_id }',
  '    reason: { type: string, nullable: true, send_as_body_param: reason }',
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
  '      account_summary: get /accounts/{account_id}/summary',
  '  cards:',
  '    default_request_options:',
  "      headers: { X-Cards: '1' }",
  '    methods:',
  '      list: get /cards',
  '      create: post /cards',
  '      archive: post /cards/{card_id}/archive',
  '      history: { endpoint: get /cards/history, paginated: cursor_page }',
  '    subresources:',
  '      limits:',
  '        default_request_options:',
  '          headers:',
  '            Accept: application/json',
  '            X-Mode: loose',
  '            X-Trace: from-resource',
  '        methods:',
  '          retrieve: get /cards/{card_id}/limits',
  '  accounts:',
  '    methods:',
  '      retrieve: get /accounts/{account_id}',
  '      retrieve_card: get /accounts/{account_id}/cards/{card_id}',
  '',
].join('\n');

/** A value these tests give a generated client option, a request header or a query member. */
type GeneratedValue = string | null | undefined;

/** The per-call options these tests pass. */
interface IGeneratedRequestOptions {
  headers?: Record<string, GeneratedValue>;
  query?: Record<string, GeneratedValue>;
}

/** The `cards.limits` sub-resource of the generated client. */
interface IGeneratedLimits {
  retrieve(cardId: string, params?: Record<string, string>): PromiseLike<unknown>;
}

/** The `cards` resource of the generated client. */
interface IGeneratedCards {
  limits: IGeneratedLimits;
  list(options?: IGeneratedRequestOptions): PromiseLike<unknown>;
  history(
    params?: Record<string, string>,
    options?: IGeneratedRequestOptions,
  ): PromiseLike<unknown>;
  create(body: Record<string, string>, options?: IGeneratedRequestOptions): PromiseLike<unknown>;
  archive(cardId: string): PromiseLike<unknown>;
}

/** The `accounts` resource of the generated client. */
interface IGeneratedAccounts {
  retrieve(accountID?: string): PromiseLike<unknown>;
  retrieveCard(cardId: string, params?: Record<string, string>): PromiseLike<unknown>;
}

/** The constructor options these tests pass: option values, and the default headers and query. */
type GeneratedClientOptions = Record<string, GeneratedValue | Record<string, GeneratedValue>>;

/** The generated client, through the resources these tests call. */
interface IGeneratedClient {
  cards: IGeneratedCards;
  accounts: IGeneratedAccounts;
  /** The `$client` method on `/accounts/{account_id}/summary`. */
  accountSummary(accountID?: string): PromiseLike<unknown>;
}

/** The part of the generated `src/client.ts` these tests import. */
interface IGeneratedClientModule {
  Acme: new (options: GeneratedClientOptions) => IGeneratedClient;
}

/** An SDK model and what its build reported. */
interface IBuiltModel {
  model: ISdkModel;
  findings: readonly IDiagnostic[];
}

/** An SDK model, what its build reported, and the files written from it. */
interface IBuiltSdk extends IBuiltModel {
  files: readonly IOutputFile[];
}

/**
 * Builds an SDK model through the real pipeline.
 *
 * @param config - the `stainless.yml` text; the transports config by default.
 * @param specText - the OpenAPI text; the transports spec by default.
 * @returns the SDK model and the findings.
 */
async function buildModel(
  config: string = configYaml,
  specText: string = specYaml,
): Promise<IBuiltModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specText);
  writeFileSync(configPath, config);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const validated = configModule.configValidationService.validate(configDocument, collector);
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
  if (validated === null || spec === null) {
    throw new Error('the transports fixture did not load');
  }
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config: validated,
      editions: configModule.editionService.resolve(validated, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
  return { model, findings: collector.list() };
}

let built: IBuiltSdk;
let Acme: IGeneratedClientModule['Acme'];

beforeAll(async () => {
  const transportsModel = await buildModel();
  built = {
    ...transportsModel,
    files: await typeScriptWriter.write(transportsModel.model, context),
  };
  expect(built.findings.filter(({ code }) => code === 'Config/NotYetHonoured')).toEqual([]);
  ({ Acme } = await importGeneratedClient<IGeneratedClientModule>(built.files, temporaryDirectory));
});

/**
 * Builds a client pointed at the stub server, with an API key and the options given.
 *
 * @param options - the constructor options besides the base URL and the API key.
 * @returns the client.
 */
function createClient(options: GeneratedClientOptions = {}): IGeneratedClient {
  stubServer.reset(() => ({ body: {} }));
  return new Acme({ apiKey: 'k', ...options, baseURL: stubServer.baseUrl });
}

/**
 * Reads one header of the first request the stub received.
 *
 * @param name - the lowercase header name.
 * @returns its value, or `undefined` when the request did not carry it.
 */
function readHeader(name: string): string | string[] | undefined {
  const [headers = {}] = stubServer.receivedHeaders;
  return headers[name];
}

/**
 * Reads the first request the stub received.
 *
 * @returns the request.
 */
function readRequest(): IReceivedRequest {
  const [request] = stubServer.received;
  if (request === undefined) {
    throw new Error('no request was received');
  }
  return request;
}

describe('default headers and default query in TypeScript (F10 contract 7, D67)', () => {
  it('default_headers are sent, and a defaultHeaders option or a per-request value overrides them', async () => {
    await createClient().cards.list();
    expect([readHeader('x-source'), readHeader('x-kept')]).toEqual(['config', 'kept']);

    await createClient({ defaultHeaders: { 'X-Source': 'option' } }).cards.list();
    expect([readHeader('x-source'), readHeader('x-kept')]).toEqual(['option', 'kept']);

    await createClient({ defaultHeaders: { 'X-Source': 'option' } }).cards.list({
      headers: { 'X-Source': 'call' },
    });
    expect(readHeader('x-source')).toBe('call');
  });

  it('the D67 order: auth beats default_headers, and a defaultHeaders option beats auth', async () => {
    await createClient().cards.list();
    expect(readHeader('authorization')).toBe('Bearer k');

    await createClient({ defaultHeaders: { Authorization: 'from-option' } }).cards.list();
    expect(readHeader('authorization')).toBe('from-option');
  });

  it('defaultHeaders {X-A: null} per request removes X-A', async () => {
    await createClient({ defaultHeaders: { 'X-A': 'a' } }).cards.list();
    expect([readHeader('x-a'), readHeader('x-kept')]).toEqual(['a', 'kept']);

    await createClient({ defaultHeaders: { 'X-A': 'a' } }).cards.list({
      headers: { 'X-A': null, 'X-Kept': null },
    });

    expect([readHeader('x-a'), readHeader('x-kept')]).toEqual([undefined, undefined]);
  });

  it("defaultQuery {trace: '1'} is sent, and a per-request undefined removes it", async () => {
    await createClient({ defaultQuery: { trace: '1' } }).cards.list();
    expect(readRequest().url).toBe('/cards?trace=1');

    await createClient({ defaultQuery: { trace: '1' } }).cards.list({
      query: { trace: undefined },
    });
    expect(readRequest().url).toBe('/cards');
  });
});

describe('resource default headers in TypeScript (F10, M2a task 27, UNCONFIRMED)', () => {
  it("a resource's headers are sent, and a per-request value wins", async () => {
    await createClient().cards.list();
    expect(readHeader('x-cards')).toBe('1');

    await createClient().cards.list({ headers: { 'X-Cards': '2' } });
    expect(readHeader('x-cards')).toBe('2');

    await createClient({ defaultHeaders: { 'X-Cards': 'option' } }).cards.list();
    expect(readHeader('x-cards')).toBe('1');
  });

  it("a sub-resource inherits X-Cards, and its method's own Accept, constant and header argument win", async () => {
    await createClient().cards.limits.retrieve('c1');
    expect(['x-cards', 'x-trace', 'x-mode', 'accept'].map((name) => readHeader(name))).toEqual([
      '1',
      'from-resource',
      'strict',
      'application/vnd.limits+json',
    ]);

    await createClient().cards.limits.retrieve('c1', { 'X-Trace': 'from-call' });
    expect(readHeader('x-trace')).toBe('from-call');
  });

  it("a paginated method sends its resource's headers, and a per-request value wins", async () => {
    await createClient().cards.history();
    expect([readRequest().url, readHeader('x-cards')]).toEqual(['/cards/history', '1']);

    await createClient().cards.history({}, { headers: { 'X-Cards': '2' } });
    expect(readHeader('x-cards')).toBe('2');
  });

  it('a resource without default headers sends none of another resource', async () => {
    await createClient().accounts.retrieve('acc_1');
    expect(readHeader('x-cards')).toBeUndefined();
  });
});

describe('option transports in TypeScript (F10 contract 6, ruling N6, UNCONFIRMED)', () => {
  it('send_in_header sends the resolved value, and a null option or a per-request null sends nothing', async () => {
    await createClient().cards.list();
    expect([readHeader('acme-version'), readHeader('x-beta')]).toEqual(['v3', undefined]);
    expect(readHeader('accept')).toBe('*/*');
    await createClient().cards.history();
    expect(readHeader('accept')).toBe('application/vnd.acme+json');

    await createClient({ acmeVersion: 'v5', beta: 'on' }).cards.list();
    expect([readHeader('acme-version'), readHeader('x-beta')]).toEqual(['v5', 'on']);

    await createClient().cards.list({ headers: { 'Acme-Version': null } });
    expect(readHeader('acme-version')).toBeUndefined();
  });

  it('a header parameter named by a send_in_header or a default_headers key is left to the client (OD-59)', async () => {
    const cards = built.files.find(({ path }) => path === 'src/resources/cards/cards.ts');

    expect(cards?.content).toContain('list(options?: RequestOptions)');
    expect(cards?.content).not.toMatch(/acme-?version|x-?source/i);
    await createClient().cards.list();
    expect([readHeader('acme-version'), readHeader('x-source')]).toEqual(['v3', 'config']);
  });

  it('send_as_query_param sends the option first, then the defaultQuery option, then the call', async () => {
    await createClient({ trace: 't1' }).cards.list();
    expect(readRequest().url).toBe('/cards?trace=t1');

    await createClient({ trace: 't1', defaultQuery: { trace: 'd' } }).cards.list();
    expect(readRequest().url).toBe('/cards?trace=d');

    await createClient({ trace: 't1' }).cards.list({ query: { trace: undefined } });
    expect(readRequest().url).toBe('/cards');
    const client = built.files.find(({ path }) => path === 'src/client.ts')?.content ?? '';
    expect(client).toContain('trace: this.trace?.toString(),');
    expect(client).toContain(
      'protected defaultQuery(): Record<string, string | undefined> | undefined',
    );
  });

  it('send_as_body_param joins the JSON body, and a null option sends nothing', async () => {
    await createClient({ tenant: 'ten' }).cards.create({ name: 'n' });
    expect(readRequest().body).toEqual({ tenant: 'ten', name: 'n' });

    await createClient().cards.create({ name: 'n' });
    expect(readRequest().body).toEqual({ name: 'n' });
  });

  it('a body option never replaces a constant the SDK fills in, and the body still compiles', async () => {
    await createClient({ reason: 'other' }).cards.archive('card_1');

    expect(readRequest().body).toEqual({ reason: 'manual' });
  });

  it("a call's own body property wins", async () => {
    await createClient({ tenant: 'ten' }).cards.create({ name: 'n' });
    expect(readRequest().body).toEqual({ tenant: 'ten', name: 'n' });

    await createClient({ tenant: 'ten' }).cards.create({ name: 'n', tenant: 'own' });

    expect(readRequest().body).toEqual({ tenant: 'own', name: 'n' });
  });

  it('send_as_path_param fills a positional or params-field path parameter the call leaves out', async () => {
    await createClient({ accountID: 'acc_1' }).accounts.retrieve();
    expect(readRequest().url).toBe('/accounts/acc_1');

    await createClient({ accountID: 'acc_1' }).accounts.retrieve('acc/2');
    expect(readRequest().url).toBe('/accounts/acc%2F2');

    await createClient({ accountID: 'acc_1' }).accounts.retrieveCard('card_1');
    expect(readRequest().url).toBe('/accounts/acc_1/cards/card_1');

    await createClient({ accountID: 'acc_1' }).accounts.retrieveCard('card_1', {
      account_id: 'acc_3',
    });
    expect(readRequest().url).toBe('/accounts/acc_3/cards/card_1');
  });

  it('a $client method falls back to the path option, and throws AcmeError with neither', async () => {
    await createClient({ accountID: 'acc_1' }).accountSummary();
    expect(readRequest().url).toBe('/accounts/acc_1/summary');

    const client = createClient();
    let thrown: unknown = null;
    try {
      await client.accountSummary();
    } catch (error) {
      thrown = error;
    }
    expect(thrown instanceof Error ? thrown.constructor.name : thrown).toBe('AcmeError');
    expect(stubServer.received).toEqual([]);
  });

  it('a path transport with neither value throws and sends nothing', async () => {
    const client = createClient();
    let thrown: unknown = null;
    try {
      await client.accounts.retrieve();
    } catch (error) {
      thrown = error;
    }

    expect(thrown instanceof Error ? thrown.constructor.name : thrown).toBe('AcmeError');
    expect(() => client.accounts.retrieveCard('card_1')).toThrow(/account_id/);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(stubServer.received).toEqual([]);
  });

  it('the SDK compiles strictly, with its generated tests, and nothing is unwritable', () => {
    expect(typeScriptWriter.findUnwritableShapes(built.model)).toEqual([]);
    const outcome = compileStrictly(built.files, temporaryDirectory, packageName);

    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });
});

describe('option transports the TypeScript writer refuses (F10, UNCONFIRMED)', () => {
  it.each([
    ['integer', 'an integer option'],
    ['boolean', 'a boolean option'],
  ])(
    'a %s option filling a string path parameter is pathTransportTypeMismatch',
    async (type, phrase) => {
      const { model } = await buildModel(
        configYaml.replace(
          'account_id: { type: string, nullable: true, send_as_path_param: account_id }',
          `account_id: { type: ${type}, nullable: true, send_as_path_param: account_id }`,
        ),
      );

      const shapes = typeScriptWriter
        .findUnwritableShapes(model)
        .filter(({ kind }) => kind === UnwritableShapeKind.pathTransportTypeMismatch);
      expect(shapes.map(({ owner, configKeyPath }) => [owner, configKeyPath])).toEqual([
        ['F10 (phase 2)', 'client_settings.opts.account_id.send_as_path_param'],
      ]);
      expect(shapes[0]?.description).toContain(phrase);
    },
  );

  it('a send_as_path_param that no method has a path parameter for is a NotYetHonoured warning', async () => {
    const { findings } = await buildModel(
      configYaml.replace('send_as_path_param: account_id', 'send_as_path_param: acount_id'),
    );

    expect(
      findings
        .filter(({ code }) => code === 'Config/NotYetHonoured')
        .map(({ severity, location }) => [severity, location.config?.keyPath]),
    ).toEqual([[DiagnosticSeverity.warning, 'client_settings.opts.account_id.send_as_path_param']]);
  });
});

/**
 * A form-urlencoded body the call must give, one it may leave out, and a multipart upload, each with
 * a `tenant` property of its own.
 */
const formSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Forms, version: 1.0.0 }',
  'paths:',
  '  /forms:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/x-www-form-urlencoded:',
  '            schema:',
  '              type: object',
  '              required: [name]',
  '              properties: { name: { type: string }, tenant: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /forms/optional:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/x-www-form-urlencoded:',
  '            schema:',
  '              type: object',
  '              properties: { name: { type: string }, tenant: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /uploads:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          multipart/form-data:',
  '            schema:',
  '              type: object',
  '              required: [file]',
  '              properties: { file: { type: string, format: binary }, tenant: { type: string } }',
  "      responses: { '204': { description: ok } }",
].join('\n');

/** The config: one option, `tenant`, sent as a body property, and the three methods. */
const formConfigYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'client_settings:',
  '  opts:',
  '    tenant: { type: string, nullable: true, send_as_body_param: tenant }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  forms:',
  '    methods:',
  '      submit: post /forms',
  '      submit_optional: post /forms/optional',
  '      upload: post /uploads',
  '',
].join('\n');

/** The `init` argument of the `fetch` these tests give the generated client. */
interface ICapturedInit {
  body?: unknown;
}

/** The `forms` resource of the generated client. */
interface IGeneratedForms {
  submit(body: Record<string, string>): PromiseLike<unknown>;
}

/** The constructor options of the form client: the option, the base URL and a capturing `fetch`. */
interface IFormClientOptions {
  tenant: string;
  baseURL: string;
  maxRetries: number;
  fetch: (url: string, init: ICapturedInit) => Promise<Response>;
}

/** The generated client, through the `forms` resource. */
interface IGeneratedFormClient {
  forms: IGeneratedForms;
}

/** The part of the generated `src/client.ts` the form tests import. */
interface IGeneratedFormClientModule {
  Acme: new (options: IFormClientOptions) => IGeneratedFormClient;
}

/**
 * Collapses whitespace and drops trailing commas, so an assertion does not depend on how Prettier
 * wraps a call (the rule `file-uploads.acceptance.spec.ts` uses).
 *
 * @param text - the source.
 * @returns the source with each run of whitespace one space, and none inside a bracket's edge.
 */
function squash(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/,\s*([)\]}])/g, ' $1')
    .replace(/([([])\s+/g, '$1')
    .replace(/\s+([)\]])/g, '$1')
    .replace(/\s+}/g, ' }');
}

describe('body options in form and multipart bodies (F10 contract 6, F15, UNCONFIRMED)', () => {
  let formFiles: readonly IOutputFile[];

  beforeAll(async () => {
    const { model } = await buildModel(formConfigYaml, formSpecYaml);
    formFiles = await typeScriptWriter.write(model, context);
  });

  /** The squashed text of the generated `forms` resource. */
  function readFormsResource(): string {
    const file = formFiles.find(({ path }) => path === 'src/resources/forms.ts');
    if (file === undefined) {
      throw new Error('src/resources/forms.ts was not written');
    }
    return squash(file.content);
  }

  it('a form body the call must give starts with the body options, then goes through stringifyQuery', () => {
    const resource = readFormsResource();

    expect(resource).toContain(
      'body: stringifyQuery({ ...{ tenant: this._client.tenant ?? undefined }, ...body }, queryFormat)',
    );
    expect(resource).toContain(
      "import { queryFormat, stringifyQuery } from '../internal/utils/query';",
    );
  });

  it('a form body the call may leave out spreads it as it is, with no ?? {}', () => {
    const resource = readFormsResource();

    const formBody =
      'body: stringifyQuery({ ...{ tenant: this._client.tenant ?? undefined }, ...body }, queryFormat)';

    expect(resource).toContain('body: FormSubmitOptionalParams | null | undefined = {}');
    expect(resource.split(formBody)).toHaveLength(3);
    expect(resource).not.toContain('?? {}');
  });

  it('a multipart body starts with the body options inside multipartFormRequestOptions', () => {
    expect(readFormsResource()).toContain(
      "multipartFormRequestOptions({ body: { ...{ tenant: this._client.tenant ?? undefined }, ...body }, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]) }, this._client)",
    );
  });

  it("sends tenant=t&name=n on the wire, and the call's own tenant wins", async () => {
    const { Acme: FormClient } = await importGeneratedClient<IGeneratedFormClientModule>(
      formFiles,
      temporaryDirectory,
    );
    const sent: unknown[] = [];
    const client = new FormClient({
      tenant: 't',
      baseURL: 'http://127.0.0.1:9',
      maxRetries: 0,
      fetch: (_url, init): Promise<Response> => {
        sent.push(init.body);
        return Promise.resolve(new Response(null, { status: 204 }));
      },
    });

    await client.forms.submit({ name: 'n' });
    await client.forms.submit({ name: 'n', tenant: 'own' });

    expect(sent).toEqual(['tenant=t&name=n', 'tenant=own&name=n']);
  });

  it('the form SDK compiles strictly, with its generated tests', () => {
    const outcome = compileStrictly(formFiles, temporaryDirectory, packageName);

    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });

  it('a body option on a binary or text body is a KeyNotApplicable warning, never dropped silently (P1, N6)', async () => {
    const wholeBodies = [
      '  /raw:',
      '    put:',
      '      requestBody:',
      '        required: true',
      '        content: { application/octet-stream: { schema: { type: string, format: binary } } }',
      "      responses: { '204': { description: ok } }",
      '  /notes:',
      '    put:',
      '      requestBody:',
      '        required: true',
      '        content: { text/plain: { schema: { type: string } } }',
      "      responses: { '204': { description: ok } }",
    ];
    const { findings } = await buildModel(
      formConfigYaml.replace(
        '      upload: post /uploads',
        [
          '      upload: post /uploads',
          '      put_raw: put /raw',
          '      write_note: put /notes',
        ].join('\n'),
      ),
      [formSpecYaml, ...wholeBodies].join('\n'),
    );
    const notApplicable = findings.filter(({ code }) => code === 'Config/KeyNotApplicable');

    expect(
      notApplicable.map(({ severity, location }) => [severity, location.config?.keyPath]),
    ).toEqual([[DiagnosticSeverity.warning, 'client_settings.opts.tenant.send_as_body_param']]);
    expect(notApplicable[0]?.message).toContain('put /raw, put /notes');
  });

  it('a body option with only object bodies raises no KeyNotApplicable', async () => {
    const { findings } = await buildModel(formConfigYaml, formSpecYaml);

    expect(findings.filter(({ code }) => code === 'Config/KeyNotApplicable')).toEqual([]);
  });
});
