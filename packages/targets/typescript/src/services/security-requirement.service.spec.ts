import {
  BrowserState,
  PackageManager,
  type ICasingModel,
  type IClientModel,
  type IMethodModel,
  type ISecurityRequirementModel,
  defaultInitialisms,
  HttpMethod,
  ModelNamingService,
  ResponseKind,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { SecurityRequirementService } from './security-requirement.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

/** The casing of a config with no `custom_casings`. */
const casing: ICasingModel = { initialisms: defaultInitialisms, overrides: [] };

/** A client with no options or schemes, per-endpoint security as given. */
function buildClient(isPerEndpointSecurity: boolean): IClientModel {
  return {
    className: 'Acme',
    environmentVariablePrefix: 'ACME',
    options: [],
    securitySchemes: [],
    testCredentialOptionNames: [],
    isAuthenticationOptional: false,
    defaultHeaders: [],
    environments: [],
    retryPolicy: { maxRetries: 2, initialDelayMs: 500, maxDelayMs: 8000 },
    isPerEndpointSecurity,
    idempotencyHeader: null,
    requiresWebSocketDependencies: false,
    license: { name: 'Apache-2.0', contents: null, extension: '' },
    fileHeader: null,
    isStainlessHeadersOmitted: false,
    isTreeShakable: false,
    browser: { state: BrowserState.allow, message: null, headers: [] },
    packageManager: PackageManager.pnpm,
    timeoutMs: 60000,
    methods: [],
  };
}

/** A `GET /pings` method whose effective security is the alternatives given. */
function buildMethod(
  securityAlternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>,
): IMethodModel {
  return {
    name: 'list',
    specPointer: '',
    configKeyPath: null,
    httpMethod: HttpMethod.get,
    path: '/pings',
    parameters: [],
    paramsTypeName: null,
    bodyParameterName: null,
    isBodySpread: false,
    requestMediaType: null,
    responseType: null,
    responseEnvelopePointer: null,
    responseEnvelopeProperty: null,
    isResponseEnvelopePropertyRequired: false,
    responseTypeName: null,
    responseMediaType: null,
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
    securityAlternatives,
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
    requestEncoding: null,
    jsonEncodedParts: [],
    responseKind: ResponseKind.none,
    isRequestBodyRequired: false,
    isResponseSchemaMaybeString: false,
    streaming: null,
  };
}

describe('SecurityRequirementService.renderRequirement', () => {
  const service = new SecurityRequirementService(
    new TypeScriptNamingService(new ModelNamingService()),
  );
  const perEndpointClient = buildClient(true);

  it('writes nothing without per-endpoint security', () => {
    const method = buildMethod([[{ schemeName: 'BearerAuth', scopes: [] }]]);

    expect(service.renderRequirement(method, buildClient(false), casing)).toBeNull();
  });

  it('writes one alternative as an object, keyed by the camelCased scheme name', () => {
    const method = buildMethod([[{ schemeName: 'BearerAuth', scopes: [] }]]);

    expect(service.renderRequirement(method, perEndpointClient, casing)).toBe(
      '{ bearerAuth: true }',
    );
  });

  it('writes several alternatives as an array, {} among them, and the schemes of one together', () => {
    const method = buildMethod([
      [],
      [
        { schemeName: 'ApiKeyAuth', scopes: [] },
        { schemeName: 'bearer', scopes: [] },
      ],
    ]);

    expect(service.renderRequirement(method, perEndpointClient, casing)).toBe(
      '[{}, { apiKeyAuth: true, bearer: true }]',
    );
  });

  it('writes {} for an operation with no effective security', () => {
    expect(service.renderRequirement(buildMethod([]), perEndpointClient, casing)).toBe('{}');
  });

  it('writes the scopes an OAuth2 requirement asks for', () => {
    const method = buildMethod([[{ schemeName: 'OAuth', scopes: ['read', 'write'] }]]);

    expect(service.renderRequirement(method, perEndpointClient, casing)).toBe(
      '{ oAuth: ["read", "write"] }',
    );
  });
});
