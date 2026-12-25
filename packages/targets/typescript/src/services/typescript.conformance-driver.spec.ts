import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  createSdkModelModule,
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import {
  ConformanceCallShape,
  type IConformanceMethodName,
  type IConformanceNameMap,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { MemberExclusionService } from './member-exclusion.service.js';
import { ParamsFieldNamingService } from './params-field-naming.service.js';
import { ResourceLayoutService } from './resource-layout.service.js';
import { TypeScriptConformanceDriver } from './typescript.conformance-driver.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m0/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptConformanceDriver } = createTypescriptModule(modelNamingService);
const templateDirectory = mkdtempSync(join(tmpdir(), 'stainlex-conformance-template-'));

afterAll(() => {
  rmSync(templateDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/**
 * Builds the SDK model of the acme M0 fixture through the real pipeline, so the name map is tested
 * against the option names, wire names and positional flags the SDK model really produces.
 *
 * @returns the fixture's SDK model.
 */
async function buildAcmeModel(): Promise<ISdkModel> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, 'stainlex.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the acme M0 fixture did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
      reservedTypeNames: [],
    },
    collector,
  );
}

/**
 * Finds one of the acme fixture's `accounts` methods.
 *
 * @param model - the acme SDK model.
 * @param name - the method key, for example `retrieve`.
 * @returns the method.
 */
function requireAccountsMethod(model: ISdkModel, name: string): IMethodModel {
  const method = model.resources
    .find((resource) => resource.name === 'accounts')
    ?.methods.find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`the acme fixture has no accounts.${name}`);
  }
  return method;
}

/**
 * Builds a resource with the given methods and sub-resources, copying the acme `accounts` resource.
 *
 * @param model - the acme SDK model.
 * @param name - the resource key.
 * @param parts - the methods and sub-resources it holds.
 * @returns the resource.
 */
function toResource(
  model: ISdkModel,
  name: string,
  parts: Pick<IResourceModel, 'methods' | 'subresources'>,
): IResourceModel {
  const [accounts] = model.resources;
  if (accounts === undefined) {
    throw new Error('the acme fixture has no resource');
  }
  return { ...accounts, name, ...parts };
}

/**
 * Finds one method's entry in a name map.
 *
 * @param nameMap - the name map.
 * @param neutral - the neutral target, for example `accounts.retrieve`.
 * @returns the entry.
 */
function requireMethodName(nameMap: IConformanceNameMap, neutral: string): IConformanceMethodName {
  const entry = nameMap.methods.find((candidate) => candidate.neutral === neutral);
  if (entry === undefined) {
    throw new Error(`the name map has no ${neutral}`);
  }
  return entry;
}

/** The call-shape fields of every HTTP method's entry. */
const requestShape = {
  callShape: ConformanceCallShape.request,
  hasRequestOptionsArgument: true,
  webSocketEntry: null,
  browserWebSocketEntry: null,
};

describe('TypeScriptConformanceDriver', () => {
  let acmeModel: ISdkModel;

  beforeAll(async () => {
    acmeModel = await buildAcmeModel();
  });

  it("acme m0 maps api_key to apiKey and accounts.retrieve to ['accounts', 'retrieve'] with positional ['account_id']", () => {
    const nameMap = typeScriptConformanceDriver.buildNameMap(acmeModel);

    expect(nameMap.clientOptions[0]).toEqual({ neutral: 'api_key', target: 'apiKey' });
    expect(nameMap.clientOptions.slice(1).map(({ neutral }) => neutral)).toEqual([
      'base_url',
      'environment',
      'timeout',
      'max_retries',
      'fetch_options',
      'default_headers',
      'default_query',
      'dangerously_allow_browser',
      'log_level',
    ]);
    expect(requireMethodName(nameMap, 'accounts.retrieve')).toEqual({
      neutral: 'accounts.retrieve',
      memberPath: ['accounts', 'retrieve'],
      positionalArguments: ['account_id'],
      hasParamsArgument: false,
      ...requestShape,
    });
    expect(requireMethodName(nameMap, 'accounts.create')).toEqual({
      neutral: 'accounts.create',
      memberPath: ['accounts', 'create'],
      positionalArguments: [],
      hasParamsArgument: true,
      ...requestShape,
    });
  });

  it('name-map entries carry callShape request', () => {
    const { methods } = typeScriptConformanceDriver.buildNameMap(acmeModel);

    expect(methods.length).toBeGreaterThan(0);
    for (const method of methods) {
      expect(method).toMatchObject(requestShape);
    }
  });

  it("messages.count_tokens maps to ['messages', 'countTokens']", () => {
    const countTokens = { ...requireAccountsMethod(acmeModel, 'create'), name: 'count_tokens' };
    const model: ISdkModel = {
      ...acmeModel,
      resources: [toResource(acmeModel, 'messages', { methods: [countTokens], subresources: [] })],
    };

    const nameMap = typeScriptConformanceDriver.buildNameMap(model);

    expect(requireMethodName(nameMap, 'messages.count_tokens').memberPath).toEqual([
      'messages',
      'countTokens',
    ]);
  });

  it('cards.transactions.list maps to the nested property path', () => {
    const list = { ...requireAccountsMethod(acmeModel, 'retrieve'), name: 'list' };
    const transactions = toResource(acmeModel, 'card_transactions', {
      methods: [list],
      subresources: [],
    });
    const model: ISdkModel = {
      ...acmeModel,
      resources: [
        toResource(acmeModel, 'cards', {
          methods: [],
          subresources: [{ ...transactions, name: 'transactions' }],
        }),
      ],
      client: { ...acmeModel.client, methods: [{ ...list, name: 'list_all' }] },
    };

    const nameMap = typeScriptConformanceDriver.buildNameMap(model);

    expect(nameMap.methods).toEqual([
      {
        neutral: 'cards.transactions.list',
        memberPath: ['cards', 'transactions', 'list'],
        positionalArguments: ['account_id'],
        hasParamsArgument: false,
        ...requestShape,
      },
      {
        neutral: 'list_all',
        memberPath: ['listAll'],
        positionalArguments: ['account_id'],
        hasParamsArgument: false,
        ...requestShape,
      },
    ]);
  });

  it('a model option wins over the built-in with the same neutral name', () => {
    const [apiKey] = acmeModel.client.options;
    if (apiKey === undefined) {
      throw new Error('the acme fixture has no client option');
    }
    const model: ISdkModel = {
      ...acmeModel,
      client: { ...acmeModel.client, options: [{ ...apiKey, name: 'timeout' }] },
    };

    const { clientOptions } = typeScriptConformanceDriver.buildNameMap(model);

    expect(clientOptions.map(({ neutral }) => neutral)).toEqual([
      'timeout',
      'base_url',
      'environment',
      'max_retries',
      'fetch_options',
      'default_headers',
      'default_query',
      'dangerously_allow_browser',
      'log_level',
    ]);
  });

  it('log_level maps to logLevel, the client option the runtime reads (M2a task 34)', () => {
    const { clientOptions } = typeScriptConformanceDriver.buildNameMap(acmeModel);

    expect(clientOptions).toContainEqual({ neutral: 'log_level', target: 'logLevel' });
  });

  it('idempotency_key maps to idempotencyKey, and reconnect to reconnect', () => {
    const nameMap = typeScriptConformanceDriver.buildNameMap(acmeModel);

    expect(nameMap.requestOptions).toEqual([
      { neutral: 'query', target: 'query' },
      { neutral: 'body', target: 'body' },
      { neutral: 'headers', target: 'headers' },
      { neutral: 'timeout', target: 'timeout' },
      { neutral: 'max_retries', target: 'maxRetries' },
      { neutral: 'fetch_options', target: 'fetchOptions' },
      { neutral: 'idempotency_key', target: 'idempotencyKey' },
      { neutral: 'reconnect', target: 'reconnect' },
    ]);
  });

  it('files() gives the same bytes twice, sorted, LF only, with no .spec.ts', () => {
    const files = typeScriptConformanceDriver.files(acmeModel);
    const paths = files.map(({ path }) => path);
    const contentByPath = new Map(files.map(({ path, content }) => [path, content]));

    expect(typeScriptConformanceDriver.files(acmeModel)).toEqual(files);
    expect(paths).toEqual([...paths].sort());
    expect(paths).toEqual(
      expect.arrayContaining([
        'build/package.json',
        'conformance/name-map.json',
        'conformance/src/driver.ts',
        'conformance/src/call-runner.ts',
        'conformance/src/interfaces/i-driver-input.ts',
        'conformance/tsconfig.json',
      ]),
    );
    expect(paths.filter((path) => path.endsWith('.spec.ts'))).toEqual([]);
    expect(paths.filter((path) => path.includes('mirrored-types'))).toEqual([]);
    expect(files.filter(({ content }) => content.includes('\r'))).toEqual([]);
    expect(contentByPath.get('conformance/name-map.json')).toBe(
      `${JSON.stringify(typeScriptConformanceDriver.buildNameMap(acmeModel), null, 2)}\n`,
    );
    expect(JSON.parse(contentByPath.get('build/package.json') ?? '{}')).toEqual({
      type: 'commonjs',
    });
    expect(JSON.parse(contentByPath.get('conformance/tsconfig.json') ?? '{}')).toEqual({
      extends: '../sdk/tsconfig.json',
      compilerOptions: {
        noEmit: false,
        outDir: '../build',
        rootDir: '..',
        module: 'commonjs',
        moduleResolution: 'node',
        declaration: false,
        declarationMap: false,
        sourceMap: false,
      },
      include: ['./src/**/*.ts', '../sdk/src/**/*.ts'],
    });
  });

  it('prepareCommands, runCommand and the variants are as pinned', () => {
    const directory = join('fixtures-root', 'basic');

    const resolveInstalledPath = (specifier: string): string => join('installed', specifier);

    expect(typeScriptConformanceDriver.sdkDirectoryName).toBe('sdk');
    expect(typeScriptConformanceDriver.runVariants).toEqual(['default']);
    expect(typeScriptConformanceDriver.buildVariants).toEqual([
      { name: 'default', targetOptions: {} },
    ]);
    expect(typeScriptConformanceDriver.prepareCommands(resolveInstalledPath)).toEqual([
      {
        command: 'typescript/bin/tsc',
        toolchain: ToolchainKind.nodePackage,
        args: [
          '-p',
          'conformance/tsconfig.json',
          '--typeRoots',
          join('installed', '@types'),
          '--types',
          'node',
        ],
      },
    ]);
    expect(typeScriptConformanceDriver.runCommand(directory)).toEqual({
      command: join(directory, 'build', 'conformance', 'src', 'driver.js'),
      toolchain: ToolchainKind.nodePackage,
      args: [],
    });
  });

  it('files() copies every .ts file of the template folder but its specs and mirrored-types/', () => {
    const template = {
      'driver.ts': 'export {};\r\n',
      'call-modes.ts': 'export const mode = 1;\n',
      'call-modes.spec.ts': 'export {};\n',
      'interfaces/i-call-mode.ts': 'export {};\n',
      'notes.md': '# notes\n',
      'fixture.json': '{}\n',
      'mirrored-types/tsconfig.json': '{}\n',
      'mirrored-types/mirrored-types.spec.ts': 'export {};\n',
    };
    for (const [path, content] of Object.entries(template)) {
      mkdirSync(join(templateDirectory, ...path.split('/').slice(0, -1)), { recursive: true });
      writeFileSync(join(templateDirectory, ...path.split('/')), content);
    }
    const typeScriptNamingService = new TypeScriptNamingService(modelNamingService);
    const driver = new TypeScriptConformanceDriver(
      typeScriptNamingService,
      new ResourceLayoutService(typeScriptNamingService),
      new MemberExclusionService(new ParamsFieldNamingService()),
      templateDirectory,
    );

    const templateFiles = driver
      .files(acmeModel)
      .filter(({ path }) => path.startsWith('conformance/src/'));

    expect(templateFiles).toEqual([
      { path: 'conformance/src/call-modes.ts', content: 'export const mode = 1;\n' },
      { path: 'conformance/src/driver.ts', content: 'export {};\n' },
      { path: 'conformance/src/interfaces/i-call-mode.ts', content: 'export {};\n' },
    ]);
  });
});
