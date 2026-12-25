import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { createSdkModelModule } from '../sdk-model.module.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-resource-mapping-'));
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
const fixtureConfigText = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8');

interface IBuildOutcome {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
  configPath: string;
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the acme M0 spec against the fixture config with its methods block replaced.
 *
 * @param fileName - the temporary config's file name.
 * @param methodLines - the `methods:` entries, already indented for the `accounts` resource.
 * @returns the model, the build's diagnostics and the temporary config's path.
 */
async function buildWithMethods(fileName: string, methodLines: string): Promise<IBuildOutcome> {
  const configPath = join(temporaryDirectory, fileName);
  const methodsBlock = /( {4}methods:\n)(?: {6}.*\n)+/;
  writeFileSync(configPath, fixtureConfigText.replace(methodsBlock, `$1${methodLines}`));
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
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
    throw new Error(`${fileName} did not load`);
  }
  const model = sdkModelBuilderService.build(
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
  return { model, diagnostics: collector.list(), configPath };
}

describe('ResourceMappingService', () => {
  it('a config method on get /nope raises Endpoint/NotFound', async () => {
    const { model, diagnostics, configPath } = await buildWithMethods(
      'nope.yml',
      '      retrieve: get /accounts/{account_id}\n      nope: get /nope\n',
    );

    const notFound = diagnostics.find((diagnostic) => diagnostic.code === 'Endpoint/NotFound');
    expect(notFound).toEqual({
      code: 'Endpoint/NotFound',
      severity: 'error',
      message: 'get /nope is not an endpoint in the spec.',
      location: {
        spec: null,
        config: {
          file: configPath,
          line: 12,
          column: 7,
          keyPath: 'resources.accounts.methods.nope',
        },
        surface: null,
      },
      target: null,
      fix: null,
    });
    expect(model.resources[0]?.methods.map((method) => method.name)).toEqual(['retrieve']);
    expect(model.configuredEndpointCount).toBe(1);
  });

  it('a shorthand that is not "<verb> <path>" raises Endpoint/NotHttp naming the expected form', async () => {
    const { diagnostics } = await buildWithMethods(
      'malformed.yml',
      '      retrieve: GET /accounts/{account_id}\n      create: post /accounts\n',
    );

    expect(
      diagnostics
        .filter((diagnostic) => diagnostic.code === 'Endpoint/NotHttp')
        .map((diagnostic) => diagnostic.message),
    ).toEqual([
      "GET /accounts/{account_id} is not an endpoint: a method is written '<verb> <path>', with a lowercase verb and a path beginning '/'.",
    ]);
  });

  it('keeps methods in config source order, never alphabetical', async () => {
    const { model } = await buildWithMethods(
      'order.yml',
      '      create: post /accounts\n      retrieve: get /accounts/{account_id}\n',
    );

    expect(model.resources[0]?.methods.map((method) => method.name)).toEqual([
      'create',
      'retrieve',
    ]);
  });

  it('binds an object-form method as it binds the shorthand (F6)', async () => {
    const { model, diagnostics } = await buildWithMethods(
      'object-form.yml',
      "      retrieve: { endpoint: 'get /accounts/{account_id}' }\n      create: post /accounts\n",
    );

    expect(model.resources[0]?.methods.map((method) => [method.name, method.path])).toEqual([
      ['retrieve', '/accounts/{account_id}'],
      ['create', '/accounts'],
    ]);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['Endpoint/NotConfigured']);
  });
});

describe('ResourceMappingService media types', () => {
  const mediaTypesDirectory = fileURLToPath(
    new URL('../../../../test/fixtures/sdk-model/media-types/', import.meta.url),
  );

  /**
   * Builds the media-types fixture, whose endpoints take and return bodies in other media types
   * than JSON, or in shapes the SDK model does not describe.
   *
   * @returns every method of the fixture, as `resource.method` with the method.
   */
  async function buildMediaTypes(): Promise<Array<[string, IMethodModel]>> {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const configDocument = configModule.configLoaderService.load(
      join(mediaTypesDirectory, 'stainless.yml'),
      collector,
    );
    const config = configModule.configValidationService.validate(configDocument, collector);
    const spec = await openapiModule.specLoaderService.load(
      {
        specPaths: [join(mediaTypesDirectory, 'openapi.yml')],
        allowRemoteRefs: false,
        readPaths: [],
        transforms: [],
        configPositions: null,
      },
      collector,
    );
    if (config === null || spec === null) {
      throw new Error('the media-types fixture did not load');
    }
    const model = sdkModelBuilderService.build(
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
    return model.resources.flatMap((resource) =>
      resource.methods.map((method): [string, IMethodModel] => [
        `${resource.name}.${method.name}`,
        method,
      ]),
    );
  }

  it('records a non-JSON request body and success response instead of dropping them, and prefers JSON when offered', async () => {
    expect(
      (await buildMediaTypes()).map(([name, method]) => [
        name,
        method.requestMediaType,
        method.responseMediaType,
      ]),
    ).toEqual([
      ['files.upload', 'multipart/form-data', 'application/json'],
      ['files.content', null, 'application/octet-stream'],
      ['files.delete', null, null],
      ['notes.create', 'application/json', 'application/json'],
      ['notes.convert', 'application/xml', 'text/csv'],
      ['shapes.upload', 'multipart/form-data', 'application/json'],
      ['shapes.search', null, 'application/json'],
      ['shapes.batch', 'application/json', 'application/json'],
      ['shapes.lookup', 'application/json', 'application/json'],
    ]);
  });

  it('picks the first media type in code-unit order when JSON is not offered, whatever the spec order', async () => {
    const [, convert] = (await buildMediaTypes()).find(([name]) => name === 'notes.convert') ?? [];

    expect([convert?.requestMediaType, convert?.responseMediaType]).toEqual([
      'application/xml',
      'text/csv',
    ]);
  });

  it('follows $refs into components.requestBodies, responses and parameters, so none is unmodelled (ruling S6)', async () => {
    const methods = await buildMediaTypes();

    expect(methods.map(([name, method]) => [name, method.unmodelledShapes])).toEqual(
      methods.map(([name]) => [name, []]),
    );
    const [, search] = methods.find(([name]) => name === 'shapes.search') ?? [];
    expect(search?.parameters.map(({ wireName, specPointer }) => [wireName, specPointer])).toEqual([
      ['limit', '/components/parameters/Limit'],
    ]);
  });

  it('describes a JSON body that is not an object as one parameter named body', async () => {
    expect(
      (await buildMediaTypes())
        .filter(([name]) => name.startsWith('shapes.'))
        .map(([name, method]) => [name, method.bodyParameterName]),
    ).toEqual([
      ['shapes.upload', null],
      ['shapes.search', null],
      ['shapes.batch', 'body'],
      ['shapes.lookup', 'body'],
    ]);
  });
});

const exposureSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Cards, version: 1.0.0 }',
  'paths:',
  '  /cards:',
  '    get:',
  "      responses: { '204': { description: ok } }",
  '  /cards/{id}/events:',
  '    get:',
  '      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]',
  "      responses: { '204': { description: ok } }",
  '  /cards/{id}/notes:',
  '    get:',
  '      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]',
  "      responses: { '204': { description: ok } }",
  '',
].join('\n');

const exposureConfigYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  '  typescript: { package_name: acme }',
  'resources:',
  '  cards:',
  '    mcp: { tags: [payments] }',
  '    methods:',
  '      list:',
  '        endpoint: get /cards',
  '        mcp: { tags: [read], tool_name: list_cards, description: Lists cards. }',
  '    subresources:',
  '      events:',
  '        mcp: false',
  '        methods:',
  '          list: get /cards/{id}/events',
  '      notes:',
  '        mcp: true',
  '        methods:',
  '          list: get /cards/{id}/notes',
  '',
].join('\n');

/**
 * Finds a sub-resource of the `cards` resource of the exposure fixture.
 *
 * @param model - the built model.
 * @param name - the sub-resource's name.
 * @returns the sub-resource.
 */
function findCardsSubresource(model: ISdkModel, name: string): IResourceModel {
  const subresource = model.resources[0]?.subresources.find((candidate) => candidate.name === name);
  if (subresource === undefined) {
    throw new Error(`cards.${name} was not built`);
  }
  return subresource;
}

describe('ResourceMappingService MCP exposure (M8 task 708)', () => {
  it('carries mcp.tool_name and the resource tags to the method', async () => {
    const { model } = await buildInlineSdkModel(exposureSpecYaml, exposureConfigYaml);
    const cards = model.resources[0];

    expect(cards?.mcp).toEqual({ isExposed: true, tags: ['payments'] });
    expect(cards?.methods[0]?.mcp).toEqual({
      isExposed: true,
      tags: ['payments', 'read'],
      toolName: 'list_cards',
      description: 'Lists cards.',
    });
  });

  it('inherits mcp: false from the resource', async () => {
    const { model } = await buildInlineSdkModel(exposureSpecYaml, exposureConfigYaml);
    const events = findCardsSubresource(model, 'events');

    expect(events.mcp).toEqual({ isExposed: false, tags: ['payments'] });
    expect(events.methods[0]?.mcp).toEqual({
      isExposed: false,
      tags: ['payments'],
      toolName: null,
      description: null,
    });
  });

  it('keeps mcp: true resources exposed', async () => {
    const { model } = await buildInlineSdkModel(exposureSpecYaml, exposureConfigYaml);
    const notes = findCardsSubresource(model, 'notes');

    expect(notes.mcp).toEqual({ isExposed: true, tags: ['payments'] });
    expect(notes.methods[0]?.mcp).toEqual({
      isExposed: true,
      tags: ['payments'],
      toolName: null,
      description: null,
    });
  });
});
