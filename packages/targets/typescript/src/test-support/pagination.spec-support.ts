import { mkdtempSync, writeFileSync } from 'node:fs';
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
import type { IOutputFile } from '@stainlex/writer-kit';
import { expect } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { cardsSpec } from './pagination-fixtures.spec-support.js';
import {
  createStubServer,
  importGeneratedClient,
  type IReceivedRequest,
  type StubHandler,
} from '../services/stub-server.spec-support.js';
import { compileStrictly } from './typescript-compile.spec-support.js';

export const context = {
  generatorVersion: '0.0.0-test',
  sdkJson: null,
  dependencyReleases: new Map(),
};
export const { yamlSourceService } = createSourcePositionsModule();
export const configModule = createConfigModule(yamlSourceService);
export const openapiModule = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
export const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
export const { typeScriptWriter } = createTypescriptModule(modelNamingService);
export const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-pagination-'));

/** One build: its SDK model, its findings and what the writer wrote. */
export interface IBuiltSdk {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
  files: readonly IOutputFile[];
}

/** The JSON body a search request sends. */
export interface ISearchBody {
  name?: string;
  cursor?: string;
}

/** One card, as the stub sends it. */
export interface ICard {
  id: string;
}

/** The page surface the tests drive. */
export interface IGeneratedPage {
  hasNextPage(): boolean;
  getNextPage(): Promise<IGeneratedPage>;
  getPaginatedItems(): ICard[];
  iterPages(): AsyncIterable<IGeneratedPage>;
  [Symbol.asyncIterator](): AsyncIterator<ICard>;
}

/** An unawaited list call: a promise of the first page that also iterates every item. */
export type GeneratedPagePromise = Promise<IGeneratedPage> & AsyncIterable<ICard>;

/** A list method of the generated client. */
export type GeneratedListMethod = (params?: Record<string, unknown>) => GeneratedPagePromise;

/** The generated client, as the tests reach its resources. */
export interface IGeneratedClient {
  cards: Record<string, GeneratedListMethod>;
}

/** The part of a generated `src/client.ts` these tests import. */
export interface IGeneratedClientModule {
  Acme: new (options: Record<string, unknown>) => IGeneratedClient;
}

export const stubServer = createStubServer();

/**
 * Writes the `stainless.yml` of the cards SDK.
 *
 * @param pagination - the `pagination` block's lines.
 * @param methods - the `cards` methods, each indented six spaces.
 * @param models - the `cards` resource's models, as the body of a flow mapping.
 * @param otherResources - the lines of the resources after `cards`, such as `$client` and its
 *   methods, each indented as it is in the file.
 * @returns the config text.
 */
function renderConfig(
  pagination: readonly string[],
  methods: readonly string[],
  models: string,
  otherResources: readonly string[],
): string {
  return [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'pagination:',
    ...pagination,
    'targets:',
    '  typescript: { package_name: acme }',
    'resources:',
    '  cards:',
    `    models: { ${models} }`,
    '    methods:',
    ...methods.map((method) => `      ${method}`),
    ...otherResources,
    '',
  ].join('\n');
}

/**
 * Builds the cards SDK with the given schemes and methods through the real pipeline, and writes it.
 *
 * @param pagination - the `pagination` block's lines.
 * @param methods - the `cards` methods, each indented six spaces.
 * @param models - the `cards` resource's models, as the body of a flow mapping.
 * @param otherResources - the lines of the resources after `cards`, such as `$client` and its
 *   methods, each indented as it is in the file.
 * @returns the SDK model, its findings and the written files (none when the build has errors).
 */
export async function buildSdk(
  pagination: readonly string[],
  methods: readonly string[],
  models = 'card: Card',
  otherResources: readonly string[] = [],
): Promise<IBuiltSdk> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, cardsSpec);
  writeFileSync(configPath, renderConfig(pagination, methods, models, otherResources));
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
    throw new Error('the pagination fixture did not load');
  }
  const model = sdkModelBuilderService.build(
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
  const diagnostics = collector.list();
  const hasErrors = diagnostics.some(({ severity }) => severity === DiagnosticSeverity.error);
  return {
    model,
    diagnostics,
    files: hasErrors ? [] : await typeScriptWriter.write(model, context),
  };
}

/**
 * Writes a generated SDK to a fresh directory and builds its client against the stub server, with
 * retries off so every request the stub sees is one the SDK meant to send.
 *
 * @param files - the writer's output.
 * @returns the client.
 */
export async function loadClient(files: readonly IOutputFile[]): Promise<IGeneratedClient> {
  const generated = await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory);
  return new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });
}

/** Builds an SDK, loads its client and resets the stub to answer with `stub`. */
export async function startSdk(
  pagination: readonly string[],
  methods: readonly string[],
  stubHandler: StubHandler,
): Promise<IGeneratedClient> {
  const { files } = await buildSdk(pagination, methods);
  stubServer.reset(stubHandler);
  return loadClient(files);
}

/**
 * Calls one list method of the generated client.
 *
 * @param client - the client.
 * @param name - the method's TypeScript name, for example `listCards`.
 * @param params - the params argument, if any.
 * @returns the unawaited page promise.
 */
export function callList(
  client: IGeneratedClient,
  name: string,
  params?: Record<string, unknown>,
): GeneratedPagePromise {
  const method = client.cards[name];
  if (method === undefined) {
    throw new Error(`cards.${name} was not generated`);
  }
  return params === undefined ? method.call(client.cards) : method.call(client.cards, params);
}

/** Collects every item an async iterable yields. */
export async function collect(items: AsyncIterable<ICard>): Promise<string[]> {
  const ids: string[] = [];
  for await (const item of items) {
    ids.push(item.id);
  }
  return ids;
}

/** The cards `card_<from>` to `card_<to>`. */
export function cards(from: number, to: number): ICard[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => ({
    id: `card_${from + index}`,
  }));
}

/** Reads one query parameter of a received request. */
export function queryOf(request: IReceivedRequest | undefined, name: string): string | null {
  return new URL(request?.url ?? '/', 'http://stub').searchParams.get(name);
}

/** Lists the generated cards resource file. */
export function cardsFileOf(files: readonly IOutputFile[]): string {
  return files.find(({ path }) => path === 'src/resources/cards.ts')?.content ?? '';
}

/** Asserts that a written SDK and its generated tests compile as both kinds of consumer (R35). */
export function expectCompiles(files: readonly IOutputFile[]): void {
  const outcome = compileStrictly(files, temporaryDirectory, 'acme');

  expect(outcome.output).toBe('');
  expect(outcome.status).toBe(0);
}
