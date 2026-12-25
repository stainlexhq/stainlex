import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  ResponseKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { topLevelFilePath } from '../constants/resource-file-paths.constant.js';
import { findWrittenStreaming } from '../constants/streaming-method.constant.js';
import { listWrittenWebhookMethods } from '../constants/webhook-method.constant.js';
import { createTypescriptModule } from '../typescript.module.js';
import { LiteralTypeService } from './literal-type.service.js';
import { streamedResponseKinds } from './method-type-declaration.service.js';
import { ResourceLayoutService } from './resource-layout.service.js';
import { typeByResponseKind } from './resource-method.service.js';

const fixturesDirectory = fileURLToPath(new URL('../../../../../test/fixtures/', import.meta.url));
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter, typeScriptNamingService } = createTypescriptModule(modelNamingService);
const { languageProfile } = typeScriptWriter;
// What the artefacts services were built from before the profile (artefacts.module.ts).
const resourceLayoutService = new ResourceLayoutService(typeScriptNamingService);
const literalTypeService = new LiteralTypeService();
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-language-profile-'));

/** A webhooks SDK: a verified and an unverified webhook-unwrap method (F17). */
const webhookSpecYaml = [
  'openapi: 3.1.0',
  'info: { title: Acme API, version: 1.0.0 }',
  'paths:',
  '  /health:',
  '    get:',
  "      responses: { '200': { description: OK } }",
  'webhooks:',
  '  cardCreated:',
  '    post:',
  '      requestBody:',
  "        content: { application/json: { schema: { $ref: '#/components/schemas/CardCreatedEvent' } } }",
  "      responses: { '200': { description: OK } }",
  'components:',
  '  schemas:',
  '    CardCreatedEvent:',
  '      type: object',
  '      required: [type]',
  '      properties: { type: { const: card.created } }',
  '',
].join('\n');

const webhookConfigYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'client_settings:',
  '  opts:',
  '    webhook_secret: { type: string, nullable: true, read_env: ACME_WEBHOOK_SECRET }',
  'targets:',
  '  typescript: { package_name: acme }',
  'resources:',
  '  $client:',
  '    methods:',
  '      health: get /health',
  '  webhooks:',
  '    methods:',
  '      unwrap: { type: webhook_unwrap, discriminator: type, webhook_key_opt: webhook_secret }',
  '      unsafe_unwrap: { type: webhook_unwrap, discriminator: type, webhook_key_opt: null }',
  '',
].join('\n');

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds an SDK model through the real pipeline.
 *
 * @param specPath - the spec, absolute.
 * @param configPath - the config, absolute.
 * @returns the SDK model.
 * @throws Error when the spec or the config does not load.
 */
async function buildModel(specPath: string, configPath: string): Promise<ISdkModel> {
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
    throw new Error(`${configPath} did not load`);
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

/** Every resource of the model, depth first. */
function listAllResources(resources: readonly IResourceModel[]): IResourceModel[] {
  return resources.flatMap((resource) => [resource, ...listAllResources(resource.subresources)]);
}

/** Every method of the model: the client's, then each resource's. */
function listAllMethods(model: ISdkModel): IMethodModel[] {
  return [
    ...model.client.methods,
    ...listAllResources(model.resources).flatMap(({ methods }) => methods),
  ];
}

/**
 * Checks every profile member against what the artefacts services computed from the TypeScript
 * target directly, over every input the model offers.
 *
 * @param model - the SDK model.
 */
function expectSameAsTarget(model: ISdkModel): void {
  expectSameLayout(model);
  expectSameMethodAnswers(model);
  expectSameNames(model);
}

/**
 * Checks the layout members: the written resources, methods, models and model-only files.
 *
 * @param model - the SDK model.
 */
function expectSameLayout(model: ISdkModel): void {
  const { casing } = model;
  const writtenResources = languageProfile.listWrittenResources(model);
  expect(writtenResources.length).toBeGreaterThan(0);
  expect(writtenResources).toEqual(resourceLayoutService.listWrittenResources(model));
  for (const location of writtenResources) {
    expect(languageProfile.listWrittenModels(location.names, model)).toEqual(
      resourceLayoutService.listWrittenModels(location.names, model),
    );
    for (const method of languageProfile.listWrittenWebhookMethods(location.resource)) {
      expect(languageProfile.toWebhookEventTypeName(location.className, method, casing)).toBe(
        typeScriptNamingService.toWebhookEventTypeName(location.className, method, casing),
      );
    }
  }
  for (const resource of listAllResources(model.resources)) {
    expect(languageProfile.listWrittenMethods(resource.methods)).toEqual(
      resourceLayoutService.listWrittenMethods(resource.methods),
    );
    expect(languageProfile.listWrittenWebhookMethods(resource)).toEqual(
      listWrittenWebhookMethods(resource),
    );
  }
  const modelOnlyPaths = languageProfile.listModelOnlyResourcePaths(model);
  expect(modelOnlyPaths).toEqual(resourceLayoutService.listModelOnlyResourcePaths(model));
  for (const resourcePath of modelOnlyPaths) {
    expect(languageProfile.toModelOnlyFilePath(resourcePath)).toBe(
      resourceLayoutService.toModelOnlyFilePath(resourcePath),
    );
  }
}

/**
 * Checks the per-method members: streaming, response kinds, literals and page names.
 *
 * @param model - the SDK model.
 */
function expectSameMethodAnswers(model: ISdkModel): void {
  const { casing } = model;
  const methods = listAllMethods(model);
  expect(methods.length).toBeGreaterThan(0);
  for (const method of methods) {
    expect(languageProfile.findWrittenStreaming(method)).toBe(findWrittenStreaming(method));
    expect(languageProfile.isStreamedResponseKind(method.responseKind)).toBe(
      streamedResponseKinds.includes(method.responseKind),
    );
    expect(languageProfile.findResponseBodyTypeName(method.responseKind)).toBe(
      typeByResponseKind.get(method.responseKind) ?? null,
    );
    expect(languageProfile.toScalarLiteral(method.path)).toBe(
      literalTypeService.renderLiteral(method.path),
    );
    if (method.pagination !== null) {
      const { schemeName, itemType } = method.pagination;
      expect(languageProfile.toTypeName(schemeName, casing)).toBe(
        typeScriptNamingService.toPascalCase(schemeName, casing),
      );
      if (itemType.kind === TypeReferenceKind.model) {
        expect(languageProfile.toPageAliasName(itemType.name, schemeName, casing)).toBe(
          typeScriptNamingService.toPageAliasName(itemType.name, schemeName, casing),
        );
      }
    }
  }
}

/**
 * Checks the naming members over every resource, method, parameter and client option name.
 *
 * @param model - the SDK model.
 */
function expectSameNames(model: ISdkModel): void {
  const { casing } = model;
  const resources = listAllResources(model.resources);
  const methods = listAllMethods(model);
  const memberNames = [...resources.map(({ name }) => name), ...methods.map(({ name }) => name)];
  for (const name of memberNames) {
    expect(languageProfile.toMemberName(name, casing)).toBe(
      typeScriptNamingService.toCamelCase(name, casing),
    );
    expect(languageProfile.toTypeName(name, casing)).toBe(
      typeScriptNamingService.toPascalCase(name, casing),
    );
  }
  for (const { name, wireName } of methods.flatMap(({ parameters }) => parameters)) {
    expect(languageProfile.toArgumentName(name, casing)).toBe(
      typeScriptNamingService.toCamelCase(name, casing),
    );
    expect(languageProfile.toPropertyKey(wireName)).toBe(
      typeScriptNamingService.toPropertyKey(wireName),
    );
  }
  for (const { name } of model.client.options) {
    expect(languageProfile.toClientOptionName(name, casing)).toBe(
      typeScriptNamingService.toCamelCase(name, casing),
    );
    expect(languageProfile.toTitleWords(name, casing)).toBe(
      typeScriptNamingService.toTitleWords(name, casing),
    );
  }
}

describe('TypeScriptLanguageProfile', () => {
  let readmeModel: ISdkModel;
  let acmeModel: ISdkModel;
  let webhookModel: ISdkModel;

  beforeAll(async () => {
    readmeModel = await buildModel(
      join(fixturesDirectory, 'readme/openapi.yml'),
      join(fixturesDirectory, 'readme/stainlex.yml'),
    );
    acmeModel = await buildModel(
      join(fixturesDirectory, 'acme/m1/openapi/models.yaml'),
      join(fixturesDirectory, 'acme/m1/stainlex.yml'),
    );
    const specPath = join(temporaryDirectory, 'openapi.yml');
    const configPath = join(temporaryDirectory, 'stainless.yml');
    writeFileSync(specPath, webhookSpecYaml);
    writeFileSync(configPath, webhookConfigYaml);
    webhookModel = await buildModel(specPath, configPath);
  });

  it('is the writer’s profile, for the typescript target', () => {
    expect(languageProfile.target).toBe(typeScriptWriter.target);
    expect(languageProfile.clientMethodsFilePath).toBe(topLevelFilePath);
  });

  it('answers as the TypeScript target did on the readme fixture: streaming, a page, an option', () => {
    expectSameAsTarget(readmeModel);
    const streamingMethods = listAllMethods(readmeModel).filter(
      (method) => languageProfile.findWrittenStreaming(method) !== null,
    );
    expect(streamingMethods.map(({ name }) => name)).toEqual(['create']);
    expect(languageProfile.toClientOptionName('api_key', readmeModel.casing)).toBe('apiKey');
    expect(languageProfile.toTypeName('cursor_id_page', readmeModel.casing)).toBe('CursorIDPage');
  });

  it('answers as the TypeScript target did on the acme M1 fixture: $shared and nested resources', () => {
    expectSameAsTarget(acmeModel);
    expect(languageProfile.listModelOnlyResourcePaths(acmeModel)).toContainEqual(['$shared']);
    expect(languageProfile.toModelOnlyFilePath(['$shared'])).toBe('src/resources/shared.ts');
  });

  it('answers as the TypeScript target did on webhook-unwrap methods', () => {
    expectSameAsTarget(webhookModel);
    const webhooks = languageProfile.listWrittenResources(webhookModel).at(0);
    if (webhooks === undefined) {
      throw new Error('the webhooks resource is not written');
    }
    const names = languageProfile
      .listWrittenWebhookMethods(webhooks.resource)
      .map((method) =>
        languageProfile.toWebhookEventTypeName('Webhooks', method, webhookModel.casing),
      );
    expect(names).toEqual(['WebhooksUnwrapEvent', 'WebhooksUnsafeUnwrapEvent']);
  });

  it('refuses the option names the client already uses and keeps the free ones', () => {
    expect(languageProfile.isClientOptionNameFree('api_key', ['api_key'])).toBe(true);
    expect(languageProfile.isClientOptionNameFree('auth', ['auth'])).toBe(true);
    expect(languageProfile.isClientOptionNameFree('petstore_auth', ['petstore_auth'])).toBe(false);
    for (const name of [
      'timeout',
      'fetch',
      'logger',
      'opts',
      'console',
      'environment',
      'base_url',
    ]) {
      expect(languageProfile.isClientOptionNameFree(name, [])).toBe(false);
    }
  });

  it('writes literals and keys as the writer does', () => {
    expect(languageProfile.toScalarLiteral("it's")).toBe(literalTypeService.renderLiteral("it's"));
    expect(languageProfile.toPropertyKey('content-type')).toBe("'content-type'");
    expect(languageProfile.toPropertyKey('label')).toBe('label');
  });

  it('reads every response kind and names a page alias as the writer does', () => {
    for (const responseKind of Object.values(ResponseKind)) {
      expect(languageProfile.isStreamedResponseKind(responseKind)).toBe(
        streamedResponseKinds.includes(responseKind),
      );
      expect(languageProfile.findResponseBodyTypeName(responseKind)).toBe(
        typeByResponseKind.get(responseKind) ?? null,
      );
    }
    expect(languageProfile.isStreamedResponseKind(ResponseKind.sse)).toBe(true);
    expect(languageProfile.isStreamedResponseKind(ResponseKind.json)).toBe(false);
    expect(languageProfile.findResponseBodyTypeName(ResponseKind.binary)).toBe('Response');
    expect(languageProfile.findResponseBodyTypeName(ResponseKind.json)).toBeNull();
    const pageAliasName = languageProfile.toPageAliasName('Card', 'page', readmeModel.casing);
    expect(pageAliasName).toBe(
      typeScriptNamingService.toPageAliasName('Card', 'page', readmeModel.casing),
    );
    expect(pageAliasName).toBe('CardsPage');
  });

  it('says which guessed names an SDK can have (review I6, M4)', () => {
    expect(languageProfile.isClientNameWritable('Accounts API')).toBe(true);
    expect(languageProfile.isClientNameWritable('123 Go!')).toBe(false);
    expect(languageProfile.isClientNameWritable('日本語')).toBe(false);
    expect(languageProfile.isClientNameWritable('Promise')).toBe(false);
    expect(languageProfile.isPackageNameWritable('accounts')).toBe(true);
    expect(languageProfile.isPackageNameWritable('')).toBe(false);
    expect(languageProfile.isPackageNameWritable('events')).toBe(false);
  });
});
