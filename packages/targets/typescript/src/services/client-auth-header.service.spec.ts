import {
  BrowserState,
  PackageManager,
  type ICasingModel,
  type IClientModel,
  type IClientOptionModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  ArrayFormat,
  CredentialRole,
  ParameterLocation,
  defaultInitialisms,
  ModelNamingService,
  NestedFormat,
  PrimitiveKind,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { ClientBaseSlot } from '../enums/client-base-slot.enum.js';
import { ClientAuthHeaderService } from './client-auth-header.service.js';
import { CredentialReferenceService } from './credential-reference.service.js';
import { OAuthClientCredentialsService } from './oauth-client-credentials.service.js';
import { SourceFileRendererService } from './source-file-renderer.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

/** The casing of a config with no `custom_casings`. */
const casing: ICasingModel = { initialisms: defaultInitialisms, overrides: [] };

const bearerScheme: ISecuritySchemeModel = {
  name: 'bearerAuth',
  specPointer: '#/components/securitySchemes/bearerAuth',
  kind: SecuritySchemeKind.bearer,
  apiKeyName: null,
  apiKeyLocation: null,
  authKeyword: null,
  isBase64Disabled: false,
  tokenUrl: null,
  rootScopes: [],
};

const tokenOption: IClientOptionModel = {
  name: 'token',
  type: PrimitiveKind.string,
  environmentVariable: 'ACME_TOKEN',
  securitySchemeName: 'bearerAuth',
  credentialRole: CredentialRole.value,
  isRequired: true,
  isRequiredInTests: false,
  isSetInTestClient: false,
  description: null,
  example: null,
  defaultValue: null,
  serverVariable: null,
  transport: null,
};

const queryKeyScheme: ISecuritySchemeModel = {
  ...bearerScheme,
  name: 'ApiKeyAuth',
  specPointer: '#/components/securitySchemes/ApiKeyAuth',
  kind: SecuritySchemeKind.apiKey,
  apiKeyName: 'api_key',
  apiKeyLocation: ParameterLocation.query,
};

const nullableKeyOption: IClientOptionModel = {
  ...tokenOption,
  name: 'api_key',
  environmentVariable: 'ACME_API_KEY',
  securitySchemeName: 'ApiKeyAuth',
  isRequired: false,
  isRequiredInTests: false,
  isSetInTestClient: false,
};

const oAuthScheme: ISecuritySchemeModel = {
  ...bearerScheme,
  name: 'OAuth',
  specPointer: '#/components/securitySchemes/OAuth',
  kind: SecuritySchemeKind.oauth2,
  tokenUrl: 'https://auth.acme.example/token',
  rootScopes: ['read'],
};

const clientIdOption: IClientOptionModel = {
  ...tokenOption,
  name: 'client_id',
  environmentVariable: 'ACME_CLIENT_ID',
  securitySchemeName: 'OAuth',
  credentialRole: CredentialRole.clientId,
  isRequired: false,
  isRequiredInTests: false,
  isSetInTestClient: false,
};

const clientSecretOption: IClientOptionModel = {
  ...clientIdOption,
  name: 'client_secret',
  environmentVariable: 'ACME_CLIENT_SECRET',
  credentialRole: CredentialRole.clientSecret,
};

/** Builds an SDK model whose client has the schemes and options given, and nothing else. */
function buildModel(
  securitySchemes: readonly ISecuritySchemeModel[],
  options: readonly IClientOptionModel[],
): ISdkModel {
  const client: IClientModel = {
    className: 'Acme',
    environmentVariablePrefix: 'ACME',
    options,
    securitySchemes,
    testCredentialOptionNames: [],
    isAuthenticationOptional: false,
    defaultHeaders: [],
    environments: [],
    retryPolicy: { maxRetries: 2, initialDelayMs: 500, maxDelayMs: 8000 },
    isPerEndpointSecurity: false,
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
  };
  return {
    client,
    resources: [],
    models: [],
    casing,
    sortsSchemaProperties: true,
    packageConstants: [],
    configuredEndpointCount: 0,
    specHash: '',
    configHash: '',
    targetPackages: [],
    docsUrl: null,
    organizationName: 'acme',
    readmeExamples: [],
    readme: {
      title: null,
      pythonTitle: null,
      goTitle: null,
      screencastUrl: null,
      clientVariableName: 'client',
      includeAttribution: true,
      exampleTypes: [],
    },
    paginationSchemes: [],
    querySettings: {
      arrayFormat: ArrayFormat.comma,
      nestedFormat: NestedFormat.brackets,
      targetDefaults: [],
    },
    multipartSettings: { arrayFormat: ArrayFormat.brackets },
    streamingHandlers: [],
    testSettings: { isMockTestDisabled: false },
    documentedSchemas: {
      buildType: () => null,
      findSchema: () => null,
      readParameterStyle: () => null,
    },
    typescriptTarget: null,
    pythonTarget: null,
    goTarget: null,
    cliTarget: null,
    openapiPublication: null,
  };
}

describe('ClientAuthHeaderService', () => {
  const sourceFileRendererService = new SourceFileRendererService();
  const typeScriptNamingService = new TypeScriptNamingService(new ModelNamingService());
  const credentialReferenceService = new CredentialReferenceService(typeScriptNamingService);
  const service = new ClientAuthHeaderService(
    typeScriptNamingService,
    sourceFileRendererService,
    credentialReferenceService,
    new OAuthClientCredentialsService(
      typeScriptNamingService,
      credentialReferenceService,
      sourceFileRendererService,
    ),
  );

  it('hypeman-ts-22f83f9d Hypeman#bearerAuth: one security scheme returns its header inline from authHeaders, with no helper, as H, I and B do', () => {
    const [fill] = service.listSlotFills(buildModel([bearerScheme], [tokenOption]));

    expect(fill?.code).toContain(
      `protected async authHeaders(opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {\nreturn buildHeaders([{ Authorization: \`Bearer \${this.token}\` }]);\n}`,
    );
    expect(fill?.code).not.toContain('bearerAuth');
  });

  it('fills authMembers with validateHeaders, authHeaders and a protected async helper per scheme, with two or more schemes', () => {
    const headerKeyScheme: ISecuritySchemeModel = {
      ...queryKeyScheme,
      name: 'HeaderKeyAuth',
      specPointer: '#/components/securitySchemes/HeaderKeyAuth',
      apiKeyName: 'X-Api-Key',
      apiKeyLocation: ParameterLocation.header,
    };
    const headerKeyOption: IClientOptionModel = {
      ...nullableKeyOption,
      securitySchemeName: 'HeaderKeyAuth',
    };
    const [fill, queryFill, fieldsFill, replayFill, ...others] = service.listSlotFills(
      buildModel([bearerScheme, headerKeyScheme], [tokenOption, headerKeyOption]),
    );

    expect(others).toEqual([]);
    expect(queryFill).toEqual({ slot: ClientBaseSlot.authQuery, code: '' });
    expect(fieldsFill?.slot).toBe(ClientBaseSlot.authFields);
    expect(fieldsFill?.code).toContain(
      '#redactedLogNames: RedactedLogNames = { headers: ["X-Api-Key"], queries: [] };',
    );
    expect(replayFill).toEqual({ slot: ClientBaseSlot.authReplay, code: '' });
    expect(fill?.slot).toBe(ClientBaseSlot.authMembers);
    expect(fill?.code).toContain(
      'protected validateHeaders({ values, nulls }: NullableHeaders): void {',
    );
    expect(fill?.code).toContain(
      'protected async authHeaders(opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {\nreturn buildHeaders([await this.bearerAuth(opts), await this.headerKeyAuth(opts)]);\n}',
    );
    expect(fill?.code).toContain(
      `protected async bearerAuth(opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {\nreturn buildHeaders([{ Authorization: \`Bearer \${this.token}\` }]);\n}`,
    );
  });

  it('fills authQuery with the merge, and writes authQuery, when a scheme sends its key in the query', () => {
    const [fill, queryFill] = service.listSlotFills(
      buildModel([queryKeyScheme], [{ ...nullableKeyOption, isRequired: true }]),
    );

    expect(queryFill).toEqual({
      slot: ClientBaseSlot.authQuery,
      code: '(await this.authQuery(options).then((authQuery) => authQuery && { ...authQuery, ...this.defaultQuery(), ...options.query })) ??',
    });
    expect(fill?.code).toContain(
      'protected async authQuery(opts: FinalRequestOptions): Promise<Record<string, string> | undefined> {\nreturn { api_key: this.apiKey };\n}',
    );
    expect(fill?.code).toContain('return buildHeaders([]);');
  });

  it('fills authFields with #redactedLogNames: each API-key header and query name, and no bearer or OAuth2 name (N5, OD-32)', () => {
    const headerKeyScheme: ISecuritySchemeModel = {
      ...queryKeyScheme,
      name: 'HeaderKey',
      apiKeyName: 'X-Api-Key',
      apiKeyLocation: ParameterLocation.header,
    };
    const headerKeyOption: IClientOptionModel = {
      ...nullableKeyOption,
      name: 'header_key',
      securitySchemeName: 'HeaderKey',
    };

    const [, , fieldsFill] = service.listSlotFills(
      buildModel(
        [bearerScheme, headerKeyScheme, queryKeyScheme, oAuthScheme],
        [tokenOption, headerKeyOption, nullableKeyOption, clientIdOption, clientSecretOption],
      ),
    );

    const code = fieldsFill?.code ?? '';
    expect(code.startsWith('/**')).toBe(true);
    expect(code).toContain(
      '*/\n#redactedLogNames: RedactedLogNames = { headers: ["X-Api-Key"], queries: ["api_key"] };\n/**',
    );
  });

  it('renders #selectHelpers under per-endpoint security, and sends every member through it', () => {
    const client = {
      ...buildModel([bearerScheme, queryKeyScheme], [tokenOption, nullableKeyOption]).client,
      isPerEndpointSecurity: true,
    };

    const members = service.renderAuthMembers(client, casing);

    expect(members).toContain(
      "const helpers = this.#selectHelpers(opts);\nreturn buildHeaders([helpers.has('bearerAuth') ? await this.bearerAuth(opts) : undefined]);",
    );
    expect(members).toContain(
      "return { ...(helpers.has('apiKeyAuth') && this.apiKey !== null ? { api_key: this.apiKey } : {}) };",
    );
    expect(members).toContain(
      "bearerAuth: { helper: 'bearerAuth', options: { token: true } },\napiKeyAuth: { helper: 'apiKeyAuth', options: { apiKey: this.apiKey !== null } },",
    );
    expect(members).toContain(
      `throw new Errors.AcmeError(\`No credentials for this request: set \${choices.join(', or ')}.\`);\n}`,
    );
  });

  it('keeps the M1b members without per-endpoint security: no #selectHelpers', () => {
    const members = service.renderAuthMembers(
      buildModel([bearerScheme], [tokenOption]).client,
      casing,
    );

    expect(members).not.toContain('#selectHelpers');
    expect(members).not.toContain('authQuery');
  });

  it('fills authFields, authReplay and the OAuth2 helper of a client-credentials scheme, with the root scopes as a constant (task 45)', () => {
    const [fill, , fieldsFill, replayFill] = service.listSlotFills(
      buildModel([bearerScheme, oAuthScheme], [tokenOption, clientIdOption, clientSecretOption]),
    );

    expect(fieldsFill?.slot).toBe(ClientBaseSlot.authFields);
    expect(fieldsFill?.code).toContain(
      '#tokenInvalidators = new WeakMap<FinalRequestOptions, () => void>();',
    );
    expect(fieldsFill?.code).toContain('#replayedCalls = new WeakSet<FinalRequestOptions>();');
    expect(fieldsFill?.code).toContain(
      '#oAuthTokens = new ClientCredentialsTokenManager(this, () =>\nthis.clientID === null || this.clientSecret === null ? null : { tokenURL: "https://auth.acme.example/token", clientID: this.clientID, clientSecret: this.clientSecret },\n);',
    );
    expect(replayFill).toEqual({
      slot: ClientBaseSlot.authReplay,
      code: 'if (response.status === 401) {\nconst replayed = await this.replayWithFreshToken(options, retriesLeft, response);\nif (replayed !== undefined) {\nreturn replayed;\n}\n}',
    });
    expect(fill?.code).toContain(
      'protected async oAuth(opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {\nif (this.clientID === null || this.clientSecret === null) {\nreturn undefined;\n}\nconst token = await this.#oAuthTokens.getToken(["read"]);',
    );
    expect(fill?.code).toContain(`return buildHeaders([{ Authorization: \`Bearer \${token}\` }]);`);
    expect(fill?.code).toContain('private async replayWithFreshToken(');
  });

  it('routes an older-edition OAuth2 client through #selectHelpers, so a token request with __security: {} sends no other credential (task 44 concern 2)', () => {
    const members = service.renderAuthMembers(
      buildModel([bearerScheme, oAuthScheme], [tokenOption, clientIdOption, clientSecretOption])
        .client,
      casing,
    );

    expect(members).toContain(
      "const helpers = this.#selectHelpers(opts);\nreturn buildHeaders([helpers.has('bearerAuth') ? await this.bearerAuth(opts) : undefined, helpers.has('oAuth') ? await this.oAuth(opts) : undefined]);",
    );
    expect(members).toContain(
      "oAuth: { helper: 'oAuth', options: { clientID: this.clientID !== null, clientSecret: this.clientSecret !== null } },",
    );
  });

  it('checks no required client credential for null, in the helper or the token manager (task 45)', () => {
    const required = [
      { ...clientIdOption, isRequired: true },
      { ...clientSecretOption, isRequired: true },
    ];
    const [fill, , fieldsFill] = service.listSlotFills(buildModel([oAuthScheme], required));

    expect(fieldsFill?.code).toContain(
      '#oAuthTokens = new ClientCredentialsTokenManager(this, () => ({ tokenURL: "https://auth.acme.example/token", clientID: this.clientID, clientSecret: this.clientSecret }));',
    );
    expect(fill?.code).not.toContain('=== null');
  });

  it('reads the OAuth2 scopes from the alternative #selectHelpers picks under per-endpoint security (task 45)', () => {
    const client = {
      ...buildModel([oAuthScheme], [clientIdOption, clientSecretOption]).client,
      isPerEndpointSecurity: true,
    };

    const members = service.renderAuthMembers(client, casing);

    expect(members).toContain(
      "const requirement = opts.__security === undefined ? [\"read\"] : this.#selectHelpers(opts).get('oAuth');\nconst token = await this.#oAuthTokens.getToken(typeof requirement === 'object' ? requirement : []);",
    );
  });
});
