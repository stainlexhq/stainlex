import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule, KeyPathService } from '@stainlex/config';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  type IOpenApiPathItem,
  NodeRemoteDocumentFetcher,
} from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { ArrayFormat } from '../enums/array-format.enum.js';
import { NestedFormat } from '../enums/nested-format.enum.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IMethodBindingSource } from '../interfaces/i-method-binding-source.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import { ConfigKeyOrderService } from './config-key-order.service.js';
import { DefaultValueService } from './default-value.service.js';
import { EndpointAccountingService } from './endpoint-accounting.service.js';
import { EndpointShapeService } from './endpoint-shape.service.js';
import { BodyParameterService } from './body-parameter.service.js';
import { MediaTypeChoiceService } from './media-type-choice.service.js';
import { MethodParameterService } from './method-parameter.service.js';
import { ParameterSerialisationService } from './parameter-serialisation.service.js';
import { NamingOverrideExtensionService } from './naming-override-extension.service.js';
import { PropertyExtensionService } from './property-extension.service.js';
import { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import { SchemaExtensionService } from './schema-extension.service.js';
import { TargetAttributeService } from './target-attribute.service.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';
import {
  createTypeReferenceService,
  createUploadSchemaWalkService,
  defaultCasing,
} from './type-reference.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const configModule = createConfigModule(yamlSourceService);
const keyPathService = new KeyPathService();
const typeReferenceService = createTypeReferenceService(openapiModule);
const schemaDiagnosticService = new SchemaDiagnosticService(openapiModule.specPointerService);
const schemaExtensionService = new SchemaExtensionService(
  schemaDiagnosticService,
  new TargetAttributeService(),
  new NamingOverrideExtensionService(schemaDiagnosticService),
  openapiModule.referenceResolverService,
);
const propertyExtensionService = new PropertyExtensionService(
  schemaDiagnosticService,
  schemaExtensionService,
);
const methodParameterService = new MethodParameterService({
  typeReferenceService,
  keyPathService,
  propertyExtensionService,
  defaultValueService: new DefaultValueService(
    schemaDiagnosticService,
    typeReferenceService,
    openapiModule.specPointerService,
  ),
  specPointerService: openapiModule.specPointerService,
  bodyParameterService: new BodyParameterService(
    typeReferenceService,
    propertyExtensionService,
    openapiModule.specPointerService,
    schemaExtensionService,
  ),
  parameterSerialisationService: new ParameterSerialisationService(
    schemaDiagnosticService,
    typeReferenceService,
  ),
  schemaDiagnosticService,
});

/** A method with no config keys of its own, so the defaults apply. */
const defaultSource: IMethodBindingSource = {
  typePrefix: 'Account',
  methodTokens: ['resources', 'accounts', 'methods', 'retrieve'],
  declaration: {},
  annotationPointer: null,
};

/**
 * Builds a build context over a spec with no declared models, and the acme M0 config.
 *
 * @param specPath - the spec to load; the acme M0 spec by default.
 * @returns the context.
 */
async function loadContext(
  specPath = join(fixtureDirectory, 'openapi.yml'),
): Promise<ISdkModelBuildContext> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, 'stainless.yml'),
    collector,
  );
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
  if (spec === null || config === null) {
    throw new Error(`${specPath} or the acme config did not load`);
  }
  return {
    spec,
    configDocument,
    config,
    keyOrder: new ConfigKeyOrderService(keyPathService).index(configDocument.positions),
    endpointsByKey: new Map(),
    specMethodDeclarations: [],
    querySettings: {
      arrayFormat: ArrayFormat.comma,
      nestedFormat: NestedFormat.brackets,
      targetDefaults: [],
    },
    clientAuthHeaderNamesByEndpoint: new Map(),
    declaredModelNames: new Set(),
    claimedTypeNames: new Set(),
    claimedTypeNamesByFamily: new Map(),
    leftOutEndpointKeys: new Set<string>(),
    collector,
    reportedSchemaFindings: new Set(),
    modelNamesByReference: new Map(),
    modelNamesByLink: new Map(),
    modelNamesByDuplicatePointer: new Map(),
    propertyOnlyNullableReferences: new Set<string>(),
    isVariantTitleFirst: false,
    namingOverrideCarriers: new Map(),
    sharedTypes: null,
    ownModelPointer: null,
    direction: null,
    isMultipartBody: false,
    casing: defaultCasing,
    reservedTypeNames: [],
    generatedTargets: ['typescript'],
  };
}

const endpointAccountingService = new EndpointAccountingService(
  openapiModule.specPointerService,
  keyPathService,
  new EndpointShapeService(
    openapiModule.specPointerService,
    openapiModule.referenceResolverService,
    schemaDiagnosticService,
    new MediaTypeChoiceService(
      new TargetAttributeService(),
      schemaDiagnosticService,
      openapiModule.specPointerService,
      createUploadSchemaWalkService(openapiModule),
    ),
  ),
);

/**
 * Lists the one endpoint of a path item, as the SDK model build lists it, over the context's spec.
 *
 * @param context - the build context, whose spec's components a `$ref` names.
 * @param path - the path template.
 * @param pathItem - the path item, with one operation.
 * @returns its endpoint.
 */
function toEndpoint(
  context: ISdkModelBuildContext,
  path: string,
  pathItem: IOpenApiPathItem,
): IEndpoint {
  const [endpoint] = endpointAccountingService.listEndpoints(
    {
      ...context.spec,
      document: { ...context.spec.document, paths: { [path]: pathItem } },
    },
    context.collector,
    context.generatedTargets,
  );
  if (endpoint === undefined) {
    throw new Error(`${path} has no operation`);
  }
  return endpoint;
}

/** The card path item: the operation overrides one path-item parameter; one `$ref` is dangling. */
const cardPathItem: IOpenApiPathItem = {
  parameters: [
    { name: 'account_id', in: 'path', required: true, schema: { type: 'string' } },
    { name: 'expand', in: 'query', schema: { type: 'string' } },
  ],
  get: {
    parameters: [
      { name: 'card_id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'expand', in: 'query', required: true, schema: { type: 'boolean' } },
      { $ref: '#/components/parameters/Nope' },
    ],
  },
};

describe('MethodParameterService', () => {
  it('makes only the last path placeholder positional, first, and lets the operation override the path item', async () => {
    const context = await loadContext();
    const { parameters } = methodParameterService.buildParameters(
      defaultSource,
      toEndpoint(context, '/accounts/{account_id}/cards/{card_id}', cardPathItem),
      context,
    );

    expect(
      parameters.map((parameter) => [
        parameter.wireName,
        parameter.location,
        parameter.isRequired,
        parameter.isPositional,
      ]),
    ).toEqual([
      ['card_id', ParameterLocation.path, true, true],
      ['account_id', ParameterLocation.path, true, false],
      ['expand', ParameterLocation.query, true, false],
    ]);
  });

  it('flattens a JSON object body into one body parameter per property', async () => {
    const context = await loadContext();
    const createEndpoint = context.spec.document.paths?.['/accounts']?.post;
    if (createEndpoint === undefined) {
      throw new Error('post /accounts is missing from the fixture');
    }

    const { parameters } = methodParameterService.buildParameters(
      defaultSource,
      toEndpoint(context, '/accounts', { post: createEndpoint }),
      context,
    );

    expect(parameters.map((parameter) => [parameter.wireName, parameter.isRequired])).toEqual([
      ['name', true],
      ['nickname', false],
    ]);
  });

  it('flattens a request body whose schema is an alias of another schema', async () => {
    const context = await loadContext(
      fileURLToPath(
        new URL('../../../../test/fixtures/sdk-model/reference-chain.yaml', import.meta.url),
      ),
    );
    const createOperation = context.spec.document.paths?.['/accounts']?.post;
    if (createOperation === undefined) {
      throw new Error('post /accounts is missing from the fixture');
    }

    const { parameters } = methodParameterService.buildParameters(
      defaultSource,
      toEndpoint(context, '/accounts', { post: createOperation }),
      context,
    );

    expect(
      parameters.map((parameter) => [parameter.wireName, parameter.location, parameter.isRequired]),
    ).toEqual([['name', ParameterLocation.body, true]]);
    expect(context.collector.list()).toEqual([]);
  });
});

/** A spec with two path parameters, a soft-required query parameter and an array body. */
const parameterSpecYaml = [
  'openapi: 3.0.3',
  'info: { title: Parameters API, version: 1.0.0 }',
  'paths:',
  '  /accounts/{account_id}/cards/{card_id}:',
  '    get:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  '        - { name: expand, in: query, schema: { type: string }, x-stainless-soft-required: true }',
  "      responses: { '204': { description: ok } }",
  '  /lookup/{code}:',
  '    get:',
  '      parameters:',
  '        - { name: code, in: query, schema: { type: string } }',
  '        - { name: code, in: path, required: true, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/composed:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              allOf:',
  '                - type: object',
  '                  properties:',
  '                    name: { type: string }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/batch:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema: { type: array, items: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/described:',
  '    get:',
  '      parameters:',
  '        - { name: own, in: query, description: From the parameter, schema: { type: string, description: From the schema } }',
  '        - { name: inline, in: query, schema: { type: string, description: From the schema } }',
  '        - { name: linked, in: query, schema: { $ref: "#/components/schemas/Tagged" } }',
  '        - { name: bare, in: query, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/declared:',
  '    get:',
  '      parameters:',
  '        - { name: declared, in: query, schema: { $ref: "#/components/schemas/Labelled" } }',
  '        - { name: undeclared, in: query, schema: { $ref: "#/components/schemas/Tagged" } }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/retired:',
  '    get:',
  '      parameters:',
  '        - { name: code, in: path, required: true, deprecated: true, schema: { type: string } }',
  '        - { name: legacy, in: query, deprecated: true, schema: { type: string } }',
  '        - { name: old, in: query, deprecated: true, x-stainless-deprecation-message: Use new, schema: { type: string } }',
  '        - { name: current, in: query, schema: { type: string } }',
  '        - { name: stray, in: query, x-stainless-deprecation-message: Use new, schema: { type: string, deprecated: true } }',
  '        - { name: both, in: query, deprecated: true, x-stainless-deprecation-message: Use the parameter, schema: { type: string, deprecated: true, x-stainless-deprecation-message: Use the schema } }',
  "      responses: { '204': { description: ok } }",
  'components:',
  '  schemas:',
  '    Tagged: { type: string, description: From the referenced schema }',
  '    Labelled: { type: object, description: Documents the model, properties: { id: { type: string } } }',
].join('\n');

/**
 * Builds the parameter spec against a config.
 *
 * @param settingsLines - the lines under `settings:`, indented two spaces; none for no settings.
 * @param methodLines - the lines under `resources.cards.methods:`, indented six spaces.
 * @returns the model and every finding.
 */
function buildWithMethods(
  settingsLines: readonly string[],
  methodLines: readonly string[],
): Promise<IInlineBuild> {
  const config = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    '  typescript: { package_name: acme }',
    ...(settingsLines.length === 0 ? [] : ['settings:', ...settingsLines]),
    'resources:',
    '  cards:',
    '    methods:',
    ...methodLines,
  ];
  return buildInlineSdkModel(parameterSpecYaml, `${config.join('\n')}\n`);
}

/** Lists a built method's parameters as `[wireName, isPositional]`, in model order. */
function listPositional(build: IInlineBuild, methodName: string): Array<[string, boolean]> {
  const method = build.model.resources[0]?.methods.find(({ name }) => name === methodName);
  return (method?.parameters ?? []).map(({ wireName, isPositional }) => [wireName, isPositional]);
}

describe('MethodParameterService, from the config', () => {
  const cardEndpoint = 'get /accounts/{account_id}/cards/{card_id}';

  it('positional_params replaces the default and orders the positional arguments', async () => {
    const build = await buildWithMethods(
      [],
      [`      retrieve: { endpoint: "${cardEndpoint}", positional_params: [card_id, account_id] }`],
    );

    expect(listPositional(build, 'retrieve')).toEqual([
      ['card_id', true],
      ['account_id', true],
      ['expand', false],
    ]);
  });

  it('positional_params [nope] is Parameter/NotFound', async () => {
    const build = await buildWithMethods(
      [],
      [`      retrieve: { endpoint: "${cardEndpoint}", positional_params: [nope] }`],
    );

    expect(
      build.diagnostics
        .filter(({ code }) => code === 'Parameter/NotFound')
        .map(({ severity, location }) => [severity, location.config?.keyPath]),
    ).toEqual([['warning', 'resources.cards.methods.retrieve.positional_params[0]']]);
    expect(listPositional(build, 'retrieve')).toEqual([
      ['account_id', false],
      ['card_id', false],
      ['expand', false],
    ]);
  });

  it('a repeated positional_params name is read once, without Parameter/NotFound', async () => {
    const build = await buildWithMethods(
      [],
      [`      retrieve: { endpoint: "${cardEndpoint}", positional_params: [card_id, card_id] }`],
    );

    expect(build.diagnostics.map(({ code }) => code)).not.toContain('Parameter/NotFound');
    expect(listPositional(build, 'retrieve').filter(([, isPositional]) => isPositional)).toEqual([
      ['card_id', true],
    ]);
  });

  it('the default positional is the path parameter, not a query parameter of the same name', async () => {
    const build = await buildWithMethods([], ['      lookup: get /lookup/{code}']);

    const lookup = build.model.resources[0]?.methods[0];
    expect(
      lookup?.parameters.map(({ wireName, location, isPositional }) => [
        wireName,
        location,
        isPositional,
      ]),
    ).toEqual([
      ['code', ParameterLocation.path, true],
      ['code', ParameterLocation.query, false],
    ]);
  });

  it('a body composed with allOf is an object, flattened into its fields', async () => {
    const build = await buildWithMethods([], ['      create: post /accounts/composed']);

    const create = build.model.resources[0]?.methods[0];
    expect(create?.bodyParameterName).toBeNull();
    expect(create?.parameters.map(({ wireName, location }) => [wireName, location])).toEqual([
      ['name', ParameterLocation.body],
    ]);
    expect(build.diagnostics.map(({ code }) => code)).not.toContain('Method/BodyRootParamUnnamed');
  });

  it('settings.positional_params false leaves no positional argument, unless a method lists its own', async () => {
    const build = await buildWithMethods(
      ['  positional_params: false'],
      [
        `      retrieve: ${cardEndpoint}`,
        `      fetch: { endpoint: "${cardEndpoint}", positional_params: [card_id] }`,
      ],
    );

    expect(listPositional(build, 'retrieve').filter(([, isPositional]) => isPositional)).toEqual(
      [],
    );
    expect(listPositional(build, 'fetch').filter(([, isPositional]) => isPositional)).toEqual([
      ['card_id', true],
    ]);
  });

  it('x-stainless-soft-required marks a parameter soft-required, not required', async () => {
    const build = await buildWithMethods([], [`      retrieve: ${cardEndpoint}`]);

    const expand = build.model.resources[0]?.methods[0]?.parameters.find(
      ({ wireName }) => wireName === 'expand',
    );
    expect([expand?.isRequired, expand?.isSoftRequired]).toEqual([false, true]);
  });

  it('a parameter description is its own, else the schema node, else the schema its $ref chain ends at, else null (M2c task 114)', async () => {
    const build = await buildWithMethods([], ['      described: get /accounts/described']);

    const parameters = build.model.resources[0]?.methods[0]?.parameters ?? [];
    expect(parameters.map(({ wireName, description }) => [wireName, description])).toEqual([
      ['bare', null],
      ['inline', 'From the schema'],
      ['linked', 'From the referenced schema'],
      ['own', 'From the parameter'],
    ]);
  });

  it('a parameter that $refs a declared model carries no description, one that $refs an undeclared schema does (OD-71)', async () => {
    const build = await buildWithMethods(
      [],
      ['      declared: get /accounts/declared', '    models: { labelled: Labelled }'],
    );

    const parameters = build.model.resources[0]?.methods[0]?.parameters ?? [];
    expect(parameters.map(({ wireName, description }) => [wireName, description])).toEqual([
      ['declared', null],
      ['undeclared', 'From the referenced schema'],
    ]);
  });

  it('a deprecated query parameter has a deprecation', async () => {
    const build = await buildWithMethods([], ['      retired: get /accounts/retired']);

    const deprecations = new Map(
      (build.model.resources[0]?.methods[0]?.parameters ?? []).map(({ wireName, deprecation }) => [
        wireName,
        deprecation,
      ]),
    );

    expect(deprecations.get('legacy')).toEqual({ defaultMessage: '', byTarget: [] });
    expect(deprecations.get('current')).toBeNull();
    expect(deprecations.get('stray')).toEqual({ defaultMessage: '', byTarget: [] });
    expect(deprecations.get('code')).toBeNull();
  });

  it('its message comes from x-stainless-deprecation-message', async () => {
    const build = await buildWithMethods([], ['      retired: get /accounts/retired']);

    const old = build.model.resources[0]?.methods[0]?.parameters.find(
      ({ wireName }) => wireName === 'old',
    );

    expect(old?.deprecation).toEqual({ defaultMessage: 'Use new', byTarget: [] });
  });

  it('a deprecated parameter beside a deprecated schema uses the parameter own message', async () => {
    const build = await buildWithMethods([], ['      retired: get /accounts/retired']);

    const both = build.model.resources[0]?.methods[0]?.parameters.find(
      ({ wireName }) => wireName === 'both',
    );

    expect(both?.deprecation).toEqual({ defaultMessage: 'Use the parameter', byTarget: [] });
  });

  it('a deprecation message with no deprecated flag on a parameter is reported and ignored', async () => {
    const build = await buildWithMethods([], ['      retired: get /accounts/retired']);

    expect(build.diagnostics.map(({ code }) => code)).toContain(
      'Schema/DeprecationMessageWithoutDeprecation',
    );
  });

  it('a body that is not an object is one parameter named by body_param_name', async () => {
    const build = await buildWithMethods(
      [],
      ['      batch: { endpoint: post /accounts/batch, body_param_name: names }'],
    );

    const batch = build.model.resources[0]?.methods[0];
    expect(batch?.bodyParameterName).toBe('names');
    expect(
      batch?.parameters.map(({ wireName, location, isRequired, type }) => [
        wireName,
        location,
        isRequired,
        type.kind,
      ]),
    ).toEqual([['names', ParameterLocation.body, true, 'array']]);
    expect(batch?.unmodelledShapes).toEqual([]);
    expect(build.diagnostics.map(({ code }) => code)).not.toContain('Method/BodyRootParamUnnamed');
  });

  it('without body_param_name the body is named body, with Method/BodyRootParamUnnamed', async () => {
    const build = await buildWithMethods([], ['      batch: post /accounts/batch']);

    expect(build.model.resources[0]?.methods[0]?.bodyParameterName).toBe('body');
    expect(
      build.diagnostics
        .filter(({ code }) => code === 'Method/BodyRootParamUnnamed')
        .map(({ severity, location }) => [severity, location.config?.keyPath]),
    ).toEqual([['note', 'resources.cards.methods.batch']]);
  });

  it('body_param_name where the body is absent is not honoured', async () => {
    const build = await buildWithMethods(
      [],
      [`      retrieve: { endpoint: "${cardEndpoint}", body_param_name: names }`],
    );

    expect(build.model.resources[0]?.methods[0]?.bodyParameterName).toBeNull();
    expect(
      build.diagnostics
        .filter(({ code }) => code === 'Config/NotYetHonoured')
        .map(({ severity, location }) => [severity, location.config?.keyPath]),
    ).toEqual([['error', 'resources.cards.methods.retrieve.body_param_name']]);
  });
});

/** A path item with a nullable header, an optional path parameter and a nullable path parameter. */
const presencePathItem: IOpenApiPathItem = {
  get: {
    parameters: [
      { name: 'account_id', in: 'path', required: false, schema: { type: 'string' } },
      { name: 'card_id', in: 'path', required: true, schema: { type: 'string', nullable: true } },
      { name: 'x-trace-id', in: 'header', schema: { type: 'string', nullable: true } },
    ],
  },
};

describe('MethodParameterService, header and path presence (F19)', () => {
  it('types a nullable header as non-nullable and raises Parameter/HeaderIsNullable (Note) once', async () => {
    const context = await loadContext();
    const endpoint = toEndpoint(
      context,
      '/accounts/{account_id}/cards/{card_id}',
      presencePathItem,
    );

    const { parameters } = methodParameterService.buildParameters(defaultSource, endpoint, context);
    methodParameterService.buildParameters(defaultSource, endpoint, context);

    const header = parameters.find(({ location }) => location === ParameterLocation.header);
    expect(header?.type.isNullable).toBe(false);
    expect(header?.isRequired).toBe(false);
    expect(
      context.collector
        .list()
        .filter(({ code }) => code === 'Parameter/HeaderIsNullable')
        .map(({ severity }) => severity),
    ).toEqual([DiagnosticSeverity.note]);
  });

  it('raises Parameter/PathIsOptional (Note) for required: false and treats the parameter as required', async () => {
    const context = await loadContext();
    const endpoint = toEndpoint(
      context,
      '/accounts/{account_id}/cards/{card_id}',
      presencePathItem,
    );

    const { parameters } = methodParameterService.buildParameters(defaultSource, endpoint, context);

    expect(parameters.find(({ wireName }) => wireName === 'account_id')?.isRequired).toBe(true);
    expect(
      context.collector
        .list()
        .filter(({ code }) => code === 'Parameter/PathIsOptional')
        .map(({ severity }) => severity),
    ).toEqual([DiagnosticSeverity.note]);
  });

  it('raises Parameter/PathIsNullable (Note) and types the path parameter non-nullable', async () => {
    const context = await loadContext();
    const endpoint = toEndpoint(
      context,
      '/accounts/{account_id}/cards/{card_id}',
      presencePathItem,
    );

    const { parameters } = methodParameterService.buildParameters(defaultSource, endpoint, context);

    expect(parameters.find(({ wireName }) => wireName === 'card_id')?.type.isNullable).toBe(false);
    expect(
      context.collector
        .list()
        .filter(({ code }) => code === 'Parameter/PathIsNullable')
        .map(({ severity }) => severity),
    ).toEqual([DiagnosticSeverity.note]);
  });
});

/** Three header parameters: two the client sends on every request, one the caller passes. */
const clientHeaderPathItem: IOpenApiPathItem = {
  get: {
    parameters: [
      { name: 'account_id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'card_id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'anthropic-version', in: 'header', schema: { type: 'string' } },
      { name: 'x-tenant', in: 'header', schema: { type: 'string' } },
      { name: 'anthropic-beta', in: 'header', schema: { type: 'string' } },
      { name: 'anthropic-version', in: 'query', schema: { type: 'string' } },
    ],
  },
};

describe('MethodParameterService, headers the client sends (OD-59)', () => {
  it('marks a header named by a default_headers key or an option send_in_header client-managed, in any case, and nothing else', async () => {
    const loaded = await loadContext();
    const clientSettings = loaded.config.client_settings;
    const context: ISdkModelBuildContext = {
      ...loaded,
      config: {
        ...loaded.config,
        client_settings: {
          ...clientSettings,
          default_headers: { 'Anthropic-Version': '2023-06-01' },
          opts: { ...clientSettings?.opts, tenant: { type: 'string', send_in_header: 'X-Tenant' } },
        },
      },
    };
    const endpoint = toEndpoint(
      context,
      '/accounts/{account_id}/cards/{card_id}',
      clientHeaderPathItem,
    );

    const { parameters } = methodParameterService.buildParameters(defaultSource, endpoint, context);

    expect(
      parameters.map(({ location, wireName, isClientManaged }) => [
        location,
        wireName,
        isClientManaged,
      ]),
    ).toEqual([
      [ParameterLocation.path, 'card_id', false],
      [ParameterLocation.path, 'account_id', false],
      [ParameterLocation.header, 'anthropic-version', true],
      [ParameterLocation.header, 'x-tenant', true],
      [ParameterLocation.header, 'anthropic-beta', false],
      [ParameterLocation.query, 'anthropic-version', false],
    ]);
  });

  it('marks no header client-managed when the client sends none', async () => {
    const context = await loadContext();
    const endpoint = toEndpoint(
      context,
      '/accounts/{account_id}/cards/{card_id}',
      clientHeaderPathItem,
    );

    const { parameters } = methodParameterService.buildParameters(defaultSource, endpoint, context);

    expect(parameters.filter(({ isClientManaged }) => isClientManaged)).toEqual([]);
  });
});

describe('MethodParameterService, bracket-named query parameters (F19 contract 3)', () => {
  /** The pointer of the `n`th parameter of `get /items`. */
  const parameterPointer = (index: number): string => `/paths/~1items/get/parameters/${index}`;

  /** An array query parameter of the given wire name. */
  const arrayQuery = (name: string): string =>
    `{ name: '${name}', in: query, schema: { type: array, items: { type: string } } }`;

  /** The `items` resource's own config lines by default: one `list` method. */
  const listMethodLines = ['    methods:', '      list: get /items'];

  /**
   * Builds `get /items` with the given parameters (YAML flow mappings) under the given
   * `array_format`, or none, with any extra top-level spec lines (`components`) and the `items`
   * resource's own config lines.
   */
  function buildItems(
    parameterLines: readonly string[],
    arrayFormat?: string,
    specTailLines: readonly string[] = [],
    itemsLines: readonly string[] = listMethodLines,
  ): Promise<IInlineBuild> {
    const specYaml = [
      'openapi: 3.1.0',
      'info: { title: Items API, version: 1.0.0 }',
      'paths:',
      '  /items:',
      '    get:',
      '      parameters:',
      ...parameterLines.map((line) => `        - ${line}`),
      "      responses: { '204': { description: ok } }",
      ...specTailLines,
    ].join('\n');
    const configYaml = [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      ...(arrayFormat === undefined ? [] : [`query_settings: { array_format: ${arrayFormat} }`]),
      'resources:',
      '  items:',
      ...itemsLines,
      '',
    ].join('\n');
    return buildInlineSdkModel(specYaml, configYaml);
  }

  /** Lists each parameter of `items.list` as its SDK name and wire name. */
  function listNames(build: IInlineBuild): Array<[string, string]> {
    return (build.model.resources[0]?.methods[0]?.parameters ?? []).map(({ name, wireName }) => [
      name,
      wireName,
    ]);
  }

  /** Lists each bracket finding as code, severity and spec pointer. */
  function listBracketFindings(build: IInlineBuild): Array<[string, string, string | undefined]> {
    return build.diagnostics
      .filter(({ code }) => code.includes('Brackets'))
      .map(({ code, severity, location }) => [code, severity, location.spec?.jsonPointer]);
  }

  it('ids[] under brackets is named ids and raises one Parameter/NameHasBrackets (Note)', async () => {
    const build = await buildItems([arrayQuery('ids[]')], 'brackets');

    expect(listNames(build)).toEqual([['ids', 'ids']]);
    expect(listBracketFindings(build)).toEqual([
      ['Parameter/NameHasBrackets', 'note', `${parameterPointer(0)}/name`],
    ]);
  });

  it('ids[] beside tags under brackets raises Parameter/MissingBrackets (Error) at tags', async () => {
    const build = await buildItems([arrayQuery('ids[]'), arrayQuery('tags')], 'brackets');

    expect(listNames(build)).toEqual([
      ['ids', 'ids'],
      ['tags', 'tags'],
    ]);
    expect(listBracketFindings(build)).toEqual([
      ['Parameter/MissingBrackets', 'error', `${parameterPointer(1)}/name`],
      ['Parameter/NameHasBrackets', 'note', `${parameterPointer(0)}/name`],
    ]);
  });

  it('tags alone under brackets raises nothing: there is no bracketed name to differ from', async () => {
    const build = await buildItems([arrayQuery('tags')], 'brackets');

    expect(listBracketFindings(build)).toEqual([]);
  });

  it('ids[] under comma raises Parameter/BracketsFormatNotSet (Warning), and the wire name stays ids[]', async () => {
    const build = await buildItems([arrayQuery('ids[]')]);

    expect(listNames(build)).toEqual([['ids', 'ids[]']]);
    expect(listBracketFindings(build)).toEqual([
      ['Parameter/BracketsFormatNotSet', 'warning', `${parameterPointer(0)}/name`],
    ]);
  });

  it('a string ids[] under brackets keeps its wire name ids[]: the runtime adds [] to arrays only (OD-18)', async () => {
    const build = await buildItems(
      ["{ name: 'ids[]', in: query, schema: { type: string } }", arrayQuery('tags')],
      'brackets',
    );

    expect(listNames(build)).toEqual([
      ['ids', 'ids[]'],
      ['tags', 'tags'],
    ]);
    expect(listBracketFindings(build)).toEqual([
      ['Parameter/NameHasBrackets', 'note', `${parameterPointer(0)}/name`],
    ]);
  });

  it('a $ref to a declared array component named ids[] under brackets is sent as ids (OD-18)', async () => {
    const build = await buildItems(
      [
        "{ name: 'ids[]', in: query, schema: { $ref: '#/components/schemas/IdList' } }",
        "{ name: tags, in: query, schema: { $ref: '#/components/schemas/IdList' } }",
      ],
      'brackets',
      ['components:', '  schemas:', '    IdList: { type: array, items: { type: string } }'],
      ['    models: { id_list: IdList }', ...listMethodLines],
    );

    expect(listNames(build)).toEqual([
      ['ids', 'ids'],
      ['tags', 'tags'],
    ]);
    expect(listBracketFindings(build)).toEqual([
      ['Parameter/MissingBrackets', 'error', `${parameterPointer(1)}/name`],
      ['Parameter/NameHasBrackets', 'note', `${parameterPointer(0)}/name`],
    ]);
  });

  it('a union of a string and an array named ids[] under brackets keeps its wire name (OD-18)', async () => {
    const build = await buildItems(
      [
        "{ name: 'ids[]', in: query, schema: { oneOf: [{ type: string }, { type: array, items: { type: string } }] } }",
      ],
      'brackets',
    );

    expect(listNames(build)).toEqual([['ids', 'ids[]']]);
  });

  it('a union of arrays and null named ids[] under brackets is sent as ids (OD-18)', async () => {
    const build = await buildItems(
      [
        "{ name: 'ids[]', in: query, schema: { anyOf: [{ type: array, items: { type: string } }, { type: 'null' }] } }",
      ],
      'brackets',
    );

    expect(listNames(build)).toEqual([['ids', 'ids']]);
  });

  it('positional_params names ids[] as the spec writes it, under brackets and comma alike', async () => {
    for (const arrayFormat of ['brackets', 'comma']) {
      const build = await buildItems(
        [arrayQuery('ids[]')],
        arrayFormat,
        [],
        ['    methods:', "      list: { endpoint: get /items, positional_params: ['ids[]'] }"],
      );

      expect(
        build.diagnostics.filter(({ code }) => code === 'Parameter/NotFound'),
        arrayFormat,
      ).toEqual([]);
      expect(build.model.resources[0]?.methods[0]?.parameters[0]?.isPositional, arrayFormat).toBe(
        true,
      );
    }
  });

  it('ids beside ids[] under brackets: both become ids, which the TypeScript writer refuses as duplicateParamsField (UNCONFIRMED)', async () => {
    const build = await buildItems([arrayQuery('ids'), arrayQuery('ids[]')], 'brackets');

    expect(listNames(build)).toEqual([
      ['ids', 'ids'],
      ['ids', 'ids'],
    ]);
  });

  it('an x-stainless-param name on ids[] still names the SDK field', async () => {
    const build = await buildItems(
      [
        "{ name: 'ids[]', in: query, x-stainless-param: id_list, schema: { type: array, items: { type: string } } }",
      ],
      'brackets',
    );

    expect(listNames(build)).toEqual([['id_list', 'ids']]);
  });
});
