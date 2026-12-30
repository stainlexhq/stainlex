import {
  type IDocumentedSchemas,
  ArrayFormat,
  BrowserState,
  CredentialRole,
  defaultInitialisms,
  HttpMethod,
  NestedFormat,
  PackageManager,
  ParameterLocation,
  PrimitiveKind,
  ResponseKind,
  SecuritySchemeKind,
  type IClientOptionModel,
  type IEnvironmentModel,
  type IMethodModel,
  type IReadmeModel,
  type ISdkModel,
  type ISecurityRequirementModel,
  type ISecuritySchemeModel,
} from '@stainlex/sdk-model';

import type { IPostmanAuth } from '../interfaces/i-postman-auth.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanMethodEntry } from '../interfaces/i-postman-method-entry.js';

/** The `X-Api-Key` header scheme of the `auth` conformance fixture. */
export const apiKeyScheme: ISecuritySchemeModel = {
  name: 'ApiKeyAuth',
  specPointer: '/components/securitySchemes/ApiKeyAuth',
  kind: SecuritySchemeKind.apiKey,
  apiKeyName: 'X-Api-Key',
  apiKeyLocation: ParameterLocation.header,
  tokenUrl: null,
  rootScopes: [],
  authKeyword: null,
  isBase64Disabled: false,
};

/** The bearer scheme of the `auth` conformance fixture. */
export const bearerScheme: ISecuritySchemeModel = {
  ...apiKeyScheme,
  name: 'BearerAuth',
  specPointer: '/components/securitySchemes/BearerAuth',
  kind: SecuritySchemeKind.bearer,
  apiKeyName: null,
  apiKeyLocation: null,
};

/** The `api_key` query scheme of the `auth` conformance fixture. */
export const queryKeyScheme: ISecuritySchemeModel = {
  ...apiKeyScheme,
  name: 'QueryKey',
  specPointer: '/components/securitySchemes/QueryKey',
  apiKeyName: 'api_key',
  apiKeyLocation: ParameterLocation.query,
};

/**
 * A nullable string option that supplies a scheme's credential, reading the environment variable named.
 *
 * @param name - the option's snake_case name.
 * @param schemeName - the scheme it supplies.
 * @param role - the part of the credentials it supplies.
 * @returns the option; its default and example are `null` unless a spec sets them.
 */
export function buildCredentialOption(
  name: string,
  schemeName: string,
  role: CredentialRole = CredentialRole.value,
): IClientOptionModel {
  return {
    name,
    type: PrimitiveKind.string,
    environmentVariable: `CONFORMANCE_AUTH_${name.toUpperCase()}`,
    securitySchemeName: schemeName,
    credentialRole: role,
    isRequired: false,
    isRequiredInTests: false,
    isSetInTestClient: false,
    description: null,
    example: null,
    serverVariable: null,
    defaultValue: null,
    transport: null,
  };
}

/** The three credential options of the `auth` conformance fixture, in config order. */
export const fixtureOptions: readonly IClientOptionModel[] = [
  buildCredentialOption('api_key', 'ApiKeyAuth'),
  buildCredentialOption('bearer_token', 'BearerAuth'),
  buildCredentialOption('query_key', 'QueryKey'),
];

/** The README settings of `buildAuthModel`: the defaults, nothing set. */
const authReadme: IReadmeModel = {
  title: null,
  pythonTitle: null,
  goTitle: null,
  screencastUrl: null,
  clientVariableName: 'client',
  includeAttribution: true,
  exampleTypes: [],
};

/** No schema of an error or an envelope: a collection shows neither. */
const noDocumentedSchemas: IDocumentedSchemas = {
  buildType: () => null,
  findSchema: () => null,
  readParameterStyle: () => null,
};

/**
 * An SDK model whose client has only the schemes, options and environments given.
 *
 * @param securitySchemes - the schemes, in the order the options first name them.
 * @param options - the client options.
 * @param environments - the environments; none by default.
 * @returns the model.
 */
export function buildAuthModel(
  securitySchemes: readonly ISecuritySchemeModel[],
  options: readonly IClientOptionModel[],
  environments: readonly IEnvironmentModel[] = [],
): ISdkModel {
  return {
    client: {
      className: 'ConformanceAuth',
      environmentVariablePrefix: 'CONFORMANCE_AUTH',
      options,
      securitySchemes,
      testCredentialOptionNames: [],
      isAuthenticationOptional: false,
      defaultHeaders: [],
      environments,
      retryPolicy: { maxRetries: 2, initialDelayMs: 500, maxDelayMs: 8000 },
      isPerEndpointSecurity: true,
      requiresWebSocketDependencies: false,
      license: { name: 'Apache-2.0', contents: null, extension: '' },
      fileHeader: null,
      idempotencyHeader: null,
      isStainlessHeadersOmitted: false,
      isTreeShakable: false,
      browser: { state: BrowserState.allow, message: null, headers: [] },
      packageManager: PackageManager.pnpm,
      timeoutMs: 60000,
      methods: [],
    },
    resources: [],
    models: [],
    casing: { initialisms: defaultInitialisms, overrides: [] },
    sortsSchemaProperties: true,
    packageConstants: [],
    configuredEndpointCount: 0,
    specHash: '',
    configHash: '',
    targetPackages: [],
    docsUrl: null,
    organizationName: 'conformance',
    readmeExamples: [],
    readme: authReadme,
    paginationSchemes: [],
    querySettings: {
      arrayFormat: ArrayFormat.comma,
      nestedFormat: NestedFormat.brackets,
      targetDefaults: [],
    },
    multipartSettings: { arrayFormat: ArrayFormat.brackets },
    streamingHandlers: [],
    testSettings: { isMockTestDisabled: false },
    documentedSchemas: noDocumentedSchemas,
    typescriptTarget: null,
    pythonTarget: null,
    goTarget: null,
    cliTarget: null,
    openapiPublication: null,
  };
}

/** A method with nothing but its verb and path, which each entry names and secures. */
const bareMethod: IMethodModel = {
  name: '',
  specPointer: '',
  configKeyPath: null,
  httpMethod: HttpMethod.get,
  path: '/records',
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
  requestEncoding: null,
  jsonEncodedParts: [],
  responseKind: ResponseKind.none,
  isRequestBodyRequired: false,
  isResponseSchemaMaybeString: false,
  streaming: null,
};

/**
 * A kept method at a dotted path whose effective security is the alternatives given.
 *
 * @param methodPath - the dotted path, which names its request.
 * @param securityAlternatives - the method's security alternatives.
 * @returns the entry.
 */
export function buildMethodEntry(
  methodPath: string,
  securityAlternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>,
): IPostmanMethodEntry {
  const method: IMethodModel = {
    ...bareMethod,
    name: methodPath.split('.').at(-1) ?? methodPath,
    securityAlternatives,
  };
  return {
    methodPath,
    method,
    key: `GET ${method.path}`,
    folderPath: methodPath.split('.').slice(0, -1),
  };
}

/** The `auth` fixture's three methods: `list` with `security: []`, `search` on `QueryKey`, `retrieve` on `BearerAuth`. */
export const fixtureMethods: readonly IPostmanMethodEntry[] = [
  buildMethodEntry('records.list', []),
  buildMethodEntry('records.search', [[{ schemeName: 'QueryKey', scopes: [] }]]),
  buildMethodEntry('records.retrieve', [[{ schemeName: 'BearerAuth', scopes: [] }]]),
  buildMethodEntry('records.create', [
    [{ schemeName: 'ApiKeyAuth', scopes: [] }],
    [{ schemeName: 'BearerAuth', scopes: [] }],
  ]),
];

/**
 * The `auth` fixture's collection as the converter writes its auth (observed on openapi-to-postmanv2 6.4.6), already
 * assembled: one `records` folder, each request named by its method path.
 *
 * @returns a fresh collection, which the auth step changes in place.
 */
export function buildConvertedAuthCollection(): IPostmanCollection {
  const apiKeyHeader: IPostmanAuth = {
    type: 'apikey',
    apikey: [
      { key: 'key', value: 'X-Api-Key' },
      { key: 'value', value: '{{apiKey}}' },
      { key: 'in', value: 'header' },
    ],
  };
  return {
    info: {
      name: 'Conformance auth',
      schema: 'https://schema.postman.com/json/collection/v2.1.0/collection.json',
    },
    auth: {
      type: 'apikey',
      apikey: [
        { type: 'any', key: 'key', value: 'X-Api-Key' },
        { type: 'any', key: 'value', value: '{{apiKey}}' },
        { type: 'any', key: 'in', value: 'header' },
      ],
    },
    variable: [
      { key: 'region', value: 'eu' },
      { key: 'baseUrl', value: 'https://{{region}}.conformance.invalid' },
    ],
    item: [
      {
        name: 'records',
        item: [
          { name: 'records.list', request: { method: 'GET', auth: { type: 'noauth' } } },
          {
            name: 'records.search',
            request: {
              method: 'GET',
              auth: {
                type: 'apikey',
                apikey: [
                  { key: 'key', value: 'api_key' },
                  { key: 'value', value: '{{apiKey}}' },
                  { key: 'in', value: 'query' },
                ],
              },
            },
          },
          {
            name: 'records.retrieve',
            request: {
              method: 'GET',
              auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{bearerToken}}' }] },
            },
          },
          { name: 'records.create', request: { method: 'POST', auth: apiKeyHeader } },
        ],
      },
    ],
  };
}
