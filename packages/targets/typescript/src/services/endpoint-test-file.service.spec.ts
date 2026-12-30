import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  createSdkModelModule,
  HttpMethod,
  ModelNamingService,
  ModelWireUse,
  type IMethodModel,
  type IModelDefinition,
  type IPrimitiveTypeReference,
  type IParameterModel,
  type IResourceModel,
  type ISdkModel,
  ParameterLocation,
  PrimitiveKind,
  ResponseKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import type { IEndpointTestScope } from '../interfaces/i-endpoint-test-scope.js';
import { EndpointTestFileService } from './endpoint-test-file.service.js';
import { EndpointTestSkipService } from './endpoint-test-skip.service.js';
import { ResourceLayoutService } from './resource-layout.service.js';
import {
  testComposedTypeService,
  testTypePositionService,
  testValueDeriverService,
  testValueParts as sharedTestValueParts,
  testValueService as sharedTestValueService,
} from './test-value.spec-support.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m0/', import.meta.url),
);

const text: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

const nodeModelReference: TypeReference = {
  kind: TypeReferenceKind.model,
  name: 'Node',
  isNullable: false,
  isEmptyObject: false,
};

/**
 * Builds the SDK model of the acme M0 fixture through the real pipeline, so the service is tested
 * against the wire names, positional flags and params type names the SDK model really produces.
 *
 * @returns the fixture's SDK model.
 */
async function loadAcmeModel(): Promise<ISdkModel> {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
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
 * Builds a parameter that travels in the given place and is not positional.
 */
function buildParameter(
  wireName: string,
  location: ParameterLocation,
  type: TypeReference,
  isRequired: boolean,
): IParameterModel {
  return {
    wireName,
    name: wireName,
    specPointer: '',
    location,
    type,
    contentMediaType: null,
    isRequired,
    isPositional: false,
    isSoftRequired: false,
    isClientManaged: false,
    description: null,
    example: null,
    defaultValue: null,
    isDefaultSent: false,
    paginationPurpose: null,
    deprecation: null,
    excludedTargets: [],
    cliDataAliases: [],
  };
}

/**
 * Builds a method over the given parameters.
 */
function buildMethod(
  name: string,
  parameters: readonly IParameterModel[],
  httpMethod: HttpMethod = HttpMethod.post,
): IMethodModel {
  return {
    name,
    specPointer: '',
    configKeyPath: null,
    httpMethod,
    path: `/${name}`,
    parameters,
    paramsTypeName: parameters.length === 0 ? null : 'ThingParams',
    bodyParameterName: null,
    isBodySpread: false,
    requestMediaType: null,
    requestEncoding: null,
    jsonEncodedParts: [],
    responseType: null,
    responseEnvelopePointer: null,
    responseEnvelopeProperty: null,
    isResponseEnvelopePropertyRequired: false,
    responseTypeName: null,
    responseMediaType: null,
    responseKind: ResponseKind.none,
    isRequestBodyRequired: false,
    isResponseSchemaMaybeString: false,
    streaming: null,
    unmodelledShapes: [],
    aliasOf: null,
    excludedTargets: [],
    deprecation: null,
    summary: null,
    description: null,
    isDocumented: true,
    snippets: [],
    responseStatuses: ['200'],
    errorResponses: [],
    otherResponses: [],
    securityAlternatives: [],
    examples: [],
    requestMediaTypes: [],
    responseMediaTypes: [],
    paramsComposedModels: [],
    bodyModelName: null,
    isBodyClosed: false,
    unconfiguredEventStream: null,
    paramsObjectConstraints: null,
    pagination: null,
    requestDefaults: null,
    skipTestReason: null,
    pythonSkipTestReason: null,
    goSkipTestReason: null,
    cliSkipTestReason: null,
    docsResponseProperty: null,
    cli: { isEnabled: true },
    mcp: { isExposed: true, tags: [], toolName: null, description: null },
  };
}

/**
 * Builds the acme model with the `thing_items` resource, holding the given methods, in place of
 * its resources.
 */
function buildThingsModel(
  methods: readonly IMethodModel[],
  models: readonly IModelDefinition[] = [],
): { model: ISdkModel; resource: IResourceModel } {
  const resource: IResourceModel = {
    name: 'thing_items',
    description: null,
    methods,
    webSocketMethod: null,
    subresources: [],
    excludedTargets: [],
    deprecation: null,
    isCustom: false,
    isDocumented: true,
    isStandaloneApi: false,
    webhookUnwrapMethods: [],
    mcp: { isExposed: true, tags: [] },
    defaultHeaders: [],
  };
  return { model: { ...acme, resources: [resource], models }, resource };
}

const acme = await loadAcmeModel();
const typeScriptNamingService = new TypeScriptNamingService(new ModelNamingService());
const resourceLayoutService = new ResourceLayoutService(typeScriptNamingService);

/**
 * Tests a top-level resource's methods where the writer would: at its location's test file, called
 * on its client property.
 */
function toScope(resource: IResourceModel, model: ISdkModel = acme): IEndpointTestScope {
  const [location] = resourceLayoutService.listWrittenResources({
    ...model,
    resources: [resource],
  });
  const testFilePath = location?.testFilePath ?? null;
  if (location === undefined || testFilePath === null) {
    throw new Error(`resource ${resource.name} has no test file`);
  }
  return {
    path: testFilePath,
    receiver: ['client', ...location.propertyPath].join('.'),
    title: `resource ${resource.name}`,
    methods: resource.methods,
    treeShakableResource: null,
  };
}

describe('EndpointTestFileService', () => {
  const service = new EndpointTestFileService({
    typeScriptNamingService,
    testValueFindingService: sharedTestValueParts.testValueFindingService,
    testValueService: sharedTestValueService,
    testValueDeriverService,
    typePositionService: testTypePositionService,
    composedTypeService: testComposedTypeService,
    endpointTestSkipService: new EndpointTestSkipService(),
  });
  const [accounts] = acme.resources;
  if (accounts === undefined) {
    throw new Error('the acme M0 fixture has the accounts resource');
  }
  const accountsFile = service.buildTestFile(toScope(accounts), acme);

  /**
   * Splits a test file into the text of each of its tests, dropping what precedes the first.
   */
  function splitTests(content: string): string[] {
    return content.split("test('").slice(1);
  }

  it('writes the resource tests to tests/api-resources/<kebab-name>.test.ts', () => {
    expect(accountsFile.path).toBe('tests/api-resources/accounts.test.ts');
    expect(
      service.buildTestFile(toScope({ ...accounts, name: 'account_holders' }), acme).path,
    ).toBe('tests/api-resources/account-holders.test.ts');
  });

  it('accounts.test.ts contains exactly 4 tests with those names', () => {
    const names = [...accountsFile.content.matchAll(/\btest\('([^']+)'/g)].map((match) => match[1]);

    expect(names).toEqual([
      'retrieve: only required params',
      'retrieve: required and optional params',
      'create: only required params',
      'create: required and optional params',
    ]);
  });

  it('imports the client by package name and builds it from the required options and the mock server address', () => {
    expect(accountsFile.content).toContain("import Acme from 'acme';");
    expect(accountsFile.content).toContain('const client = new Acme({');
    expect(accountsFile.content).toContain("apiKey: 'My API Key',");
    expect(accountsFile.content).toContain(
      "baseURL: process.env['TEST_API_BASE_URL'] ?? 'http://127.0.0.1:4010',",
    );
  });

  describe('test client options (P12-c, required_in_tests; M2c tasks 122 and 125)', () => {
    const [apiKey] = acme.client.options;
    if (apiKey === undefined) {
      throw new Error('the acme M0 fixture has the api_key option');
    }
    const nullableKey = { ...apiKey, isRequired: false, isSetInTestClient: false };

    /** Writes the accounts test file for a client with the given options. */
    const buildWithClient = (options: ISdkModel['client']['options']): string => {
      const model: ISdkModel = { ...acme, client: { ...acme.client, options } };
      return service.buildTestFile(toScope(accounts, model), model).content;
    };

    it('sets an option the SDK model marks as set in the test client', () => {
      expect(buildWithClient([{ ...nullableKey, isSetInTestClient: true }])).toContain(
        "apiKey: 'My API Key',",
      );
    });

    it('sets a non-string option to the unconstrained value of its type, not its example or default', () => {
      const retryBudget = {
        ...nullableKey,
        name: 'retry_budget',
        type: PrimitiveKind.integer,
        isSetInTestClient: true,
        example: 7,
        defaultValue: 3,
      };

      expect(buildWithClient([retryBudget])).toContain('retryBudget: 0,');
    });

    it('leaves out an option the SDK model does not mark as set in the test client', () => {
      expect(buildWithClient([nullableKey])).not.toContain('apiKey');
    });
  });

  it('calls a positional path parameter with its own name as the value', () => {
    expect(accountsFile.content).toContain("client.accounts.retrieve('account_id')");
  });

  it('sends only the required body fields in the first test and every field in the second', () => {
    const [, , onlyRequired = '', requiredAndOptional = ''] = splitTests(accountsFile.content);

    expect(onlyRequired).toContain("client.accounts.create({ name: 'name' })");
    expect(onlyRequired).not.toContain('nickname');
    expect(requiredAndOptional).toContain(
      "client.accounts.create({ name: 'name', nickname: 'nickname' })",
    );
  });

  it('asserts on the awaited response when the method has a JSON response', () => {
    expect(accountsFile.content).toContain('expect(response).toBeDefined();');
  });

  it('writes the same bytes on a second run', () => {
    expect(service.buildTestFile(toScope(accounts), acme)).toEqual(accountsFile);
  });

  it('calls a method with no required params with no argument, and sends the query when asked for all', () => {
    const limit = buildParameter(
      'limit',
      ParameterLocation.query,
      { ...text, primitive: PrimitiveKind.integer },
      false,
    );
    const { model, resource } = buildThingsModel([buildMethod('list', [limit], HttpMethod.get)]);
    const [onlyRequired = '', requiredAndOptional = ''] = splitTests(
      service.buildTestFile(toScope(resource, model), model).content,
    );

    expect(onlyRequired).toContain('client.thingItems.list()');
    expect(requiredAndOptional).toContain('client.thingItems.list({ limit: 0 })');
  });

  it('escapes a quote in a parameter name that becomes a string value', () => {
    const { model, resource } = buildThingsModel([
      buildMethod('make', [buildParameter("it's", ParameterLocation.body, text, true)]),
    ]);

    expect(service.buildTestFile(toScope(resource, model), model).content).toContain(
      String.raw`client.thingItems.make({ 'it\'s': 'it\'s' })`,
    );
  });

  it('derives deterministic values for booleans, arrays, objects and nullable fields', () => {
    const address: TypeReference = {
      kind: TypeReferenceKind.object,
      properties: [
        {
          wireName: 'city',
          specPointer: '',
          type: text,
          isRequired: true,
          description: null,
          paginationPurpose: null,
          excludedTargets: [],
          deprecation: null,
          terraform: null,
          defaultValue: null,
          cliDataAliases: [],
          isReadOnly: false,
          isWriteOnly: false,
          example: null,
        },
        {
          wireName: 'zip',
          specPointer: '',
          type: text,
          isRequired: false,
          description: null,
          paginationPurpose: null,
          excludedTargets: [],
          deprecation: null,
          terraform: null,
          defaultValue: null,
          cliDataAliases: [],
          isReadOnly: false,
          isWriteOnly: false,
          example: null,
        },
      ],
      additionalProperties: null,
      isClosed: false,
      composedModels: [],
      unmergedTypes: [],
      objectConstraints: null,
      isNullable: true,
      nestedName: null,
      description: null,
      isEmptyObject: false,
      namingOverrides: [],
      hasArraySuffix: false,
    };
    const { model, resource } = buildThingsModel([
      buildMethod('make', [
        buildParameter(
          'active',
          ParameterLocation.body,
          { ...text, primitive: PrimitiveKind.boolean },
          true,
        ),
        buildParameter(
          'tags',
          ParameterLocation.body,
          {
            kind: TypeReferenceKind.array,
            items: text,
            minItems: null,
            maxItems: null,
            isNullable: false,
            namingOverrides: [],
          },
          true,
        ),
        buildParameter('address', ParameterLocation.body, address, true),
      ]),
    ]);
    const [onlyRequired = '', requiredAndOptional = ''] = splitTests(
      service.buildTestFile(toScope(resource, model), model).content,
    );

    expect(onlyRequired).toContain(
      "client.thingItems.make({ active: true, tags: ['tags'], address: { city: 'city' } })",
    );
    expect(requiredAndOptional).toContain("address: { city: 'city', zip: 'zip' } })");
  });

  it('fills a referenced model from its properties and stops at a model that contains itself', () => {
    const node: IModelDefinition = {
      name: 'Node',
      nameBeforeClassRename: null,
      configKeyPath: null,
      isReachedByMethod: true,
      isReachedByForcedModel: false,
      specPointer: '',
      resourcePath: ['thing_items'],
      isStandaloneApi: false,
      description: null,
      additionalProperties: null,
      isClosed: false,
      composedModels: [],
      unmergedTypes: [],
      objectConstraints: null,
      nonObjectType: null,
      aliasOf: null,
      deprecation: null,
      paramsModelName: null,
      excludedTargets: [],
      isForced: false,
      isParamsForced: false,
      keepsGoParamsName: false,
      namingOverrides: [],
      wireUse: ModelWireUse.response,
      properties: [
        {
          wireName: 'label',
          specPointer: '',
          type: text,
          isRequired: true,
          description: null,
          paginationPurpose: null,
          excludedTargets: [],
          deprecation: null,
          terraform: null,
          defaultValue: null,
          cliDataAliases: [],
          isReadOnly: false,
          isWriteOnly: false,
          example: null,
        },
        {
          wireName: 'parent',
          specPointer: '',
          type: nodeModelReference,
          isRequired: false,
          description: null,
          paginationPurpose: null,
          excludedTargets: [],
          deprecation: null,
          terraform: null,
          defaultValue: null,
          cliDataAliases: [],
          isReadOnly: false,
          isWriteOnly: false,
          example: null,
        },
      ],
    };
    const { model, resource } = buildThingsModel(
      [
        buildMethod('make', [
          buildParameter('node', ParameterLocation.body, nodeModelReference, true),
        ]),
      ],
      [node],
    );
    const [onlyRequired = '', requiredAndOptional = ''] = splitTests(
      service.buildTestFile(toScope(resource, model), model).content,
    );

    expect(onlyRequired).toContain("client.thingItems.make({ node: { label: 'label' } })");
    // `parent` would hold another Node, which would hold another: it is left out, not looped on.
    expect(requiredAndOptional).toContain("client.thingItems.make({ node: { label: 'label' } })");
  });
});

describe('EndpointTestFileService configured skips (F35, M2c task 121)', () => {
  const service = new EndpointTestFileService({
    typeScriptNamingService,
    testValueFindingService: sharedTestValueParts.testValueFindingService,
    testValueService: sharedTestValueService,
    testValueDeriverService,
    typePositionService: testTypePositionService,
    composedTypeService: testComposedTypeService,
    endpointTestSkipService: new EndpointTestSkipService(),
  });
  const [firstResource] = acme.resources;
  if (firstResource === undefined) {
    throw new Error('the acme M0 fixture has the accounts resource');
  }
  const accounts: IResourceModel = firstResource;

  /** Lists each skipped test of a file as its comment's reason and its title. */
  function listSkippedTests(content: string): string[][] {
    return [...content.matchAll(/^\/\/ skipped: (.*)\ntest\.skip\('([^']+)'/gm)].map(
      ([, reason = '', title = '']) => [reason, title],
    );
  }

  /** The accounts resource with `create` given the skip reason. */
  function skipCreate(skipTestReason: string): IResourceModel {
    return {
      ...accounts,
      methods: accounts.methods.map((method) =>
        method.name === 'create' ? { ...method, skipTestReason } : method,
      ),
    };
  }

  it('the acme model has mock tests on and no method skipped', () => {
    expect(acme.testSettings).toEqual({ isMockTestDisabled: false });
    expect(accounts.methods.map(({ skipTestReason }) => skipTestReason)).toEqual([null, null]);
  });

  it('skip_test_reason: needs fixtures writes test.skip with that reason (both tests)', () => {
    const { content } = service.buildTestFile(toScope(skipCreate('needs fixtures')), acme);

    expect(listSkippedTests(content)).toEqual([
      ['needs fixtures', 'create: only required params'],
      ['needs fixtures', 'create: required and optional params'],
    ]);
    expect(content).toContain(
      "// skipped: needs fixtures\ntest.skip('create: only required params', async () => {});",
    );
    expect(content).toContain("test('retrieve: only required params', async () => {");
  });

  it('writes a reason that spans lines on the one comment line', () => {
    const { content } = service.buildTestFile(
      toScope(skipCreate('needs\n  fixtures\r\nfirst')),
      acme,
    );

    expect(listSkippedTests(content).map(([reason]) => reason)).toEqual([
      'needs fixtures first',
      'needs fixtures first',
    ]);
  });

  it('disable_mock_tests skips every endpoint test', () => {
    const model: ISdkModel = { ...acme, testSettings: { isMockTestDisabled: true } };
    const { content } = service.buildTestFile(toScope(accounts, model), model);

    expect(content).not.toMatch(/\btest\('/);
    expect(listSkippedTests(content)).toEqual([
      ['mock server tests are disabled', 'retrieve: only required params'],
      ['mock server tests are disabled', 'retrieve: required and optional params'],
      ['mock server tests are disabled', 'create: only required params'],
      ['mock server tests are disabled', 'create: required and optional params'],
    ]);
  });

  it("a method's skip_test_reason wins over disable_mock_tests", () => {
    const model: ISdkModel = { ...acme, testSettings: { isMockTestDisabled: true } };
    const { content } = service.buildTestFile(toScope(skipCreate('needs fixtures'), model), model);

    expect(listSkippedTests(content).map(([reason]) => reason)).toEqual([
      'mock server tests are disabled',
      'mock server tests are disabled',
      'needs fixtures',
      'needs fixtures',
    ]);
  });

  it('a configured skip wins over an operation no mock answers, and raises no Test/ValueOmitted', () => {
    const failing = { ...buildMethod('fail', [], HttpMethod.get), responseStatuses: ['404'] };
    const { model, resource } = buildThingsModel([
      failing,
      { ...failing, name: 'fail_skipped', skipTestReason: 'needs fixtures' },
    ]);
    const { content } = service.buildTestFile(toScope(resource, model), model);

    expect(listSkippedTests(content).map(([reason]) => reason)).toEqual([
      'the operation is declared with no success response, so no mock answers it',
      'the operation is declared with no success response, so no mock answers it',
      'needs fixtures',
      'needs fixtures',
    ]);
    expect(service.inspectTests('thing_items', failing, model).warnings).not.toEqual([]);
    expect(
      service.inspectTests('thing_items', { ...failing, skipTestReason: 'needs fixtures' }, model),
    ).toEqual({ shapes: [], warnings: [] });
  });

  it('inspects no test of an SDK whose mock tests are disabled', () => {
    const failing = { ...buildMethod('fail', [], HttpMethod.get), responseStatuses: ['404'] };
    const { model } = buildThingsModel([failing]);

    expect(
      service.inspectTests('thing_items', failing, {
        ...model,
        testSettings: { isMockTestDisabled: true },
      }),
    ).toEqual({ shapes: [], warnings: [] });
  });
});
