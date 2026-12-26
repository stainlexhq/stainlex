import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  InputHashService,
  NodeRemoteDocumentFetcher,
} from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { HttpMethod } from '../enums/http-method.enum.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { SecuritySchemeKind } from '../enums/security-scheme-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import type { ISdkModelSource } from '../interfaces/i-sdk-model-source.js';
import { createSdkModelModule } from '../sdk-model.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);

interface IBuildOutcome {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
}

/**
 * Loads, validates and resolves the acme M0 fixture, failing the test if any of that reports.
 *
 * @param configPath - the config to load; the fixture's own `stainlex.yml` by default.
 * @returns everything the SDK model is built from.
 */
async function loadSource(
  configPath = join(fixtureDirectory, 'stainlex.yml'),
): Promise<ISdkModelSource> {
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
  expect(collector.list()).toEqual([]);
  if (config === null || spec === null) {
    throw new Error('the acme M0 fixture did not load');
  }
  return {
    spec,
    configDocument,
    config,
    editions: configModule.editionService.resolve(config, collector, configDocument.positions),
    extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
    reservedTypeNames: [],
  };
}

/**
 * Builds the SDK model of the acme M0 fixture.
 *
 * @returns the model and every diagnostic the build raised.
 */
async function buildFixture(): Promise<IBuildOutcome> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const model = sdkModelBuilderService.build(await loadSource(), collector);
  return { model, diagnostics: collector.list() };
}

describe('the acme M0 fixture', () => {
  it('stainlex.yml raises no Config/NotYetHonoured and no Config/UndocumentedKey', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(
      join(fixtureDirectory, 'stainlex.yml'),
      collector,
    );

    configModule.unhonouredKeyReportService.report({
      document,
      enabledTargets: ['typescript'],
      shippedTargets: ['typescript'],
      collector,
    });

    expect(collector.list()).toEqual([]);
  });
});

describe('SdkModelBuilderService', () => {
  it('retrieve binds get /accounts/{account_id} with account_id positional', async () => {
    const { model } = await buildFixture();

    const retrieve = model.resources[0]?.methods[0];
    expect(model.resources.map((resource) => resource.name)).toEqual(['accounts']);
    expect(retrieve).toMatchObject({
      name: 'retrieve',
      httpMethod: HttpMethod.get,
      path: '/accounts/{account_id}',
    });
    expect(retrieve?.parameters).toEqual([
      {
        wireName: 'account_id',
        name: 'account_id',
        specPointer: '/paths/~1accounts~1{account_id}/get/parameters/0',
        location: ParameterLocation.path,
        type: {
          kind: TypeReferenceKind.primitive,
          primitive: PrimitiveKind.string,
          format: null,
          constraints: null,
          isNullable: false,
          isRecursionCut: false,
        },
        contentMediaType: null,
        isRequired: true,
        isPositional: true,
        defaultValue: null,
        isDefaultSent: false,
        paginationPurpose: null,
        excludedTargets: [],
        cliDataAliases: [],
        example: null,
        deprecation: null,
        isSoftRequired: false,
        isClientManaged: false,
        description: null,
      },
    ]);
  });

  it('get /internal/health raises Endpoint/NotConfigured and configuredEndpointCount is 2', async () => {
    const { model, diagnostics } = await buildFixture();

    expect(model.configuredEndpointCount).toBe(2);
    expect(diagnostics).toEqual([
      {
        code: 'Endpoint/NotConfigured',
        severity: DiagnosticSeverity.note,
        message:
          'get /internal/health is not bound to any method in the config, so no code is generated for it.',
        location: {
          spec: {
            file: join(fixtureDirectory, 'openapi.yml').replaceAll('\\', '/'),
            line: 46,
            column: 5,
            jsonPointer: '/paths/~1internal~1health/get',
          },
          config: null,
          surface: null,
        },
        target: null,
        fix: null,
      },
    ]);
  });

  it('retrieve and create both return the declared model Account', async () => {
    const { model } = await buildFixture();

    const accountReference = {
      kind: TypeReferenceKind.model,
      name: 'Account',
      isNullable: false,
      isEmptyObject: false,
    };
    expect(model.resources[0]?.methods.map((method) => method.responseType)).toEqual([
      accountReference,
      accountReference,
    ]);
    expect(model.models.map((definition) => [definition.name, definition.resourcePath])).toEqual([
      ['Account', ['accounts']],
    ]);
  });

  it('Account has id, name and nickname, all required, with nickname nullable', async () => {
    const { model } = await buildFixture();

    const string = {
      kind: TypeReferenceKind.primitive,
      primitive: PrimitiveKind.string,
      format: null,
      constraints: null,
      isRecursionCut: false,
    };
    expect(model.models[0]?.properties).toEqual([
      {
        wireName: 'id',
        specPointer: '/components/schemas/Account/properties/id',
        type: { ...string, isNullable: false },
        isRequired: true,
        description: null,
        paginationPurpose: null,
        excludedTargets: [],
        example: null,
        deprecation: null,
        terraform: null,
        defaultValue: null,
        cliDataAliases: [],
        isReadOnly: false,
        isWriteOnly: false,
      },
      {
        wireName: 'name',
        specPointer: '/components/schemas/Account/properties/name',
        type: { ...string, isNullable: false },
        isRequired: true,
        description: null,
        paginationPurpose: null,
        excludedTargets: [],
        example: null,
        deprecation: null,
        terraform: null,
        defaultValue: null,
        cliDataAliases: [],
        isReadOnly: false,
        isWriteOnly: false,
      },
      {
        wireName: 'nickname',
        specPointer: '/components/schemas/Account/properties/nickname',
        type: { ...string, isNullable: true },
        isRequired: true,
        description: null,
        paginationPurpose: null,
        excludedTargets: [],
        example: null,
        deprecation: null,
        terraform: null,
        defaultValue: null,
        cliDataAliases: [],
        isReadOnly: false,
        isWriteOnly: false,
      },
    ]);
  });

  it('create takes body name (required) and nickname (optional) in a params object', async () => {
    const { model } = await buildFixture();

    const create = model.resources[0]?.methods[1];
    expect(create?.name).toBe('create');
    expect(
      create?.parameters.map((parameter) => [
        parameter.wireName,
        parameter.location,
        parameter.isRequired,
        parameter.isPositional,
      ]),
    ).toEqual([
      ['name', ParameterLocation.body, true, false],
      ['nickname', ParameterLocation.body, false, false],
    ]);
  });

  it("resolveParamsTypeName('accounts','create') is AccountCreateParams; retrieve has paramsTypeName null", async () => {
    const { model } = await buildFixture();

    expect(model.resources[0]?.methods.map((method) => method.paramsTypeName)).toEqual([
      null,
      'AccountCreateParams',
    ]);
  });

  it('client is Acme, prefix ACME, option api_key reads ACME_API_KEY bound to BearerAuth, first environment production', async () => {
    const { model } = await buildFixture();

    expect(model.client).toMatchObject({
      className: 'Acme',
      environmentVariablePrefix: 'ACME',
      options: [
        {
          name: 'api_key',
          type: PrimitiveKind.string,
          environmentVariable: 'ACME_API_KEY',
          securitySchemeName: 'BearerAuth',
          isRequired: true,
        },
      ],
      securitySchemes: [{ name: 'BearerAuth', kind: SecuritySchemeKind.bearer }],
      environments: [{ name: 'production', baseUrl: 'https://api.acme.example' }],
    });
  });

  it.each([
    ['no edition', '', false],
    ['edition 2026-01-30', 'edition: 2026-01-30\n', true],
    [
      'edition 2026-01-30 with per_endpoint_security: false',
      'edition: 2026-01-30\nsettings: { per_endpoint_security: false }\n',
      false,
    ],
  ])('client.isPerEndpointSecurity under %s is %s', async (_label, configHead, expected) => {
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-builder-edition-'));
    const configPath = join(directory, 'stainlex.yml');
    writeFileSync(
      configPath,
      `${configHead}${readFileSync(join(fixtureDirectory, 'stainlex.yml'), 'utf8')}`,
    );

    const model = sdkModelBuilderService.build(
      await loadSource(configPath),
      new DiagnosticCollector(diagnosticCatalogue),
    );
    rmSync(directory, { recursive: true, force: true });

    expect(model.client.isPerEndpointSecurity).toBe(expected);
  });

  it('retry policy is 2 / 500 / 8000 and timeoutMs 60000', async () => {
    const { model } = await buildFixture();

    expect(model.client.retryPolicy).toEqual({
      maxRetries: 2,
      initialDelayMs: 500,
      maxDelayMs: 8000,
    });
    expect(model.client.timeoutMs).toBe(60000);
  });

  it('specHash and configHash are the MD5 of the raw fixture bytes', async () => {
    const { model } = await buildFixture();

    const inputHashService = new InputHashService();
    expect(model.specHash).toBe(
      inputHashService.md5Hex(readFileSync(join(fixtureDirectory, 'openapi.yml'))),
    );
    expect(model.configHash).toBe(
      inputHashService.md5Hex(readFileSync(join(fixtureDirectory, 'stainlex.yml'))),
    );
  });

  it('building twice yields deep-equal models with identical array order', async () => {
    const first = await buildFixture();
    const second = await buildFixture();

    expect(second.model).toEqual(first.model);
    expect(JSON.stringify(second.model)).toBe(JSON.stringify(first.model));
    expect(second.diagnostics).toEqual(first.diagnostics);
  });

  it('reports the extension findings of the spec to the collector', async () => {
    const source = await loadSource();
    const decoratedSpec = {
      ...source.spec,
      bundledDocument: { ...source.spec.bundledDocument, 'x-stainless-modle': true },
    };
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    sdkModelBuilderService.build({ ...source, spec: decoratedSpec }, collector);

    const extensionFindings = collector
      .list()
      .filter(({ code }) => code.startsWith('Config/') || code.startsWith('OAS/'));

    expect(extensionFindings.map(({ code, fix }) => [code, fix])).toEqual([
      ['Config/UndocumentedKey', 'Did you mean x-stainless-model?'],
    ]);
  });
});
