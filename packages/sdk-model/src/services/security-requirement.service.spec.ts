import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule, KeyPathService, type IStainlessConfig } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  type IOpenApiSecurityScheme,
  type ISpecDocument,
  NodeRemoteDocumentFetcher,
} from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { ArrayFormat } from '../enums/array-format.enum.js';
import { NestedFormat } from '../enums/nested-format.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import type { IClientModel } from '../interfaces/i-client-model.js';
import { ClientModelService } from './client-model.service.js';
import { ClientOptionModelService } from './client-option-model.service.js';
import { ConfigKeyOrderService } from './config-key-order.service.js';
import { DurationService } from './duration.service.js';
import { EnvironmentModelService } from './environment-model.service.js';
import { ModelNamingService } from './model-naming.service.js';
import { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import { SecurityRequirementService } from './security-requirement.service.js';
import { SecurityRoleCheckService } from './security-role-check.service.js';
import { SecuritySchemeAuthService } from './security-scheme-auth.service.js';
import { SecuritySchemeCheckService } from './security-scheme-check.service.js';
import { SecuritySchemeSourceService } from './security-scheme-source.service.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';
import { defaultCasing } from './type-reference.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const keyPathService = new KeyPathService();
const configKeyOrderService = new ConfigKeyOrderService(keyPathService);
const schemaDiagnosticService = new SchemaDiagnosticService(openapiModule.specPointerService);
const securitySchemeSourceService = new SecuritySchemeSourceService(
  openapiModule.specPointerService,
  keyPathService,
  schemaDiagnosticService,
  new SecuritySchemeCheckService(openapiModule.referenceResolverService),
);
const securityRequirementService = new SecurityRequirementService(keyPathService);
const clientModelService = new ClientModelService({
  modelNamingService: new ModelNamingService(),
  clientOptionModelService: new ClientOptionModelService(keyPathService),
  environmentModelService: new EnvironmentModelService(keyPathService),
  keyPathService,
  securitySchemeAuthService: new SecuritySchemeAuthService(
    openapiModule.specPointerService,
    keyPathService,
    schemaDiagnosticService,
    securitySchemeSourceService,
  ),
  securitySchemeSourceService,
  securityRoleCheckService: new SecurityRoleCheckService(keyPathService),
  securityRequirementService,
  specPointerService: openapiModule.specPointerService,
  durationService: new DurationService(keyPathService),
});
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-security-requirement-'));

/** The schemes every case defines: an API key and an OAuth2 client-credentials scheme. */
const specSchemes: Record<string, IOpenApiSecurityScheme> = {
  ApiKeyAuth: { type: 'apiKey', name: 'X-Api-Key', in: 'header' },
  OAuth: {
    type: 'oauth2',
    flows: { clientCredentials: { tokenUrl: 'https://auth.acme.example/token', scopes: {} } },
  },
};

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Loads the acme M0 spec with only the cases' two security schemes.
 *
 * @returns the loaded spec.
 */
async function loadSpec(): Promise<ISpecDocument> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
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
  if (spec === null) {
    throw new Error('openapi.yml did not load');
  }
  return { ...spec, document: { ...spec.document, components: { securitySchemes: specSchemes } } };
}

/**
 * Builds the client model of a config made of the given lines, with no written operation.
 *
 * @param lines - the config lines after `organization`.
 * @param findings - receives the build's diagnostics.
 * @returns the client model.
 */
async function buildClient(
  lines: readonly string[],
  findings: DiagnosticCollector,
): Promise<IClientModel> {
  const configPath = join(temporaryDirectory, 'config.yml');
  writeFileSync(configPath, ['organization: { name: acme }', ...lines, ''].join('\n'));
  const document = configModule.configLoaderService.load(configPath, findings);
  const config: IStainlessConfig | null = configModule.configValidationService.validate(
    document,
    new DiagnosticCollector(diagnosticCatalogue),
  );
  if (config === null) {
    throw new Error('the config did not validate');
  }
  return clientModelService.buildClient(
    {
      spec: await loadSpec(),
      collector: findings,
      reportedSchemaFindings: new Set(),
      configDocument: document,
      config,
      keyOrder: configKeyOrderService.index(document.positions),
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
      declaredModelNames: new Set<string>(),
      claimedTypeNames: new Set<string>(),
      claimedTypeNamesByFamily: new Map(),
      leftOutEndpointKeys: new Set<string>(),
      endpointsByKey: new Map(),
      specMethodDeclarations: [],
      querySettings: {
        arrayFormat: ArrayFormat.comma,
        nestedFormat: NestedFormat.brackets,
        targetDefaults: [],
      },
      clientAuthHeaderNamesByEndpoint: new Map(),
    },
    [],
    [],
    { isPerEndpointSecurity: false, isPnpmDefault: false },
  );
}

/**
 * Lists the `ClientOpt/UnnecessarilyRequired` findings of a collector.
 *
 * @param findings - the collector a build reported to.
 * @returns the findings.
 */
function listUnnecessarilyRequired(findings: DiagnosticCollector): readonly IDiagnostic[] {
  return findings.list().filter(({ code }) => code === 'ClientOpt/UnnecessarilyRequired');
}

/**
 * Builds the SDK model of a two-operation spec with no root security, each operation writing its
 * own `security`, and the two credential options of the cases, both required.
 *
 * @param firstSecurity - the first operation's `security` flow sequence.
 * @param secondSecurity - the second operation's `security` flow sequence.
 * @returns the SDK model and every finding.
 */
function buildOperationSecurity(
  firstSecurity: string,
  secondSecurity: string,
): Promise<IInlineBuild> {
  const spec = [
    'openapi: 3.0.3',
    'info: { title: Pings, version: 1.0.0 }',
    'components:',
    '  securitySchemes:',
    '    ApiKeyAuth: { type: apiKey, in: header, name: X-Key }',
    '    BearerAuth: { type: http, scheme: bearer }',
    'paths:',
    '  /first:',
    '    get:',
    `      security: ${firstSecurity}`,
    '      responses: { "204": { description: Pong. } }',
    '  /second:',
    '    get:',
    `      security: ${secondSecurity}`,
    '      responses: { "204": { description: Pong. } }',
    '',
  ].join('\n');
  const config = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'client_settings:',
    '  opts:',
    '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }',
    '    token: { type: string, auth: { security_scheme: BearerAuth } }',
    'targets:',
    '  typescript: { package_name: acme }',
    'resources:',
    '  pings:',
    '    methods:',
    '      first: get /first',
    '      second: get /second',
    '',
  ].join('\n');
  return buildInlineSdkModel(spec, config);
}

describe('SecurityRequirementService', () => {
  it('a required api_key under [{}, {ApiKeyAuth: []}] raises ClientOpt/UnnecessarilyRequired (Warning) at client_settings.opts.api_key', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);

    await buildClient(
      [
        'security: [{}, { ApiKeyAuth: [] }]',
        'client_settings:',
        '  opts:',
        '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }',
      ],
      findings,
    );

    const [finding, ...others] = listUnnecessarilyRequired(findings);
    expect(others).toEqual([]);
    expect(finding?.severity).toBe(DiagnosticSeverity.warning);
    expect(finding?.location.config?.line).toBe(5);
    expect(finding?.message).toContain('client_settings.opts.api_key');
    expect(finding?.fix).toBe('Set nullable: true on api_key.');
  });

  it('a nullable api_key raises nothing', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);

    await buildClient(
      [
        'security: [{}, { ApiKeyAuth: [] }]',
        'client_settings:',
        '  opts:',
        '    api_key: { type: string, nullable: true, auth: { security_scheme: ApiKeyAuth } }',
      ],
      findings,
    );

    expect(listUnnecessarilyRequired(findings)).toEqual([]);
  });

  it('an option every alternative needs raises nothing', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);

    await buildClient(
      [
        'security: [{ ApiKeyAuth: [] }, { ApiKeyAuth: [], OAuth: [] }]',
        'client_settings:',
        '  opts:',
        '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }',
      ],
      findings,
    );

    expect(listUnnecessarilyRequired(findings)).toEqual([]);
  });

  it('testCredentialOptionNames is [client_id, client_secret] for [{OAuth: []}, {ApiKeyAuth: []}] with all bound', async () => {
    const client = await buildClient(
      [
        'security: [{ OAuth: [] }, { ApiKeyAuth: [] }]',
        'client_settings:',
        '  opts:',
        '    client_id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    client_secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
        '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }',
      ],
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(client.testCredentialOptionNames).toEqual(['client_id', 'client_secret']);
  });

  it('isSetInTestClient is true for a required option, a required_in_tests option and a test credential, and false for any other (M2c task 125)', async () => {
    const client = await buildClient(
      [
        'security: [{ ApiKeyAuth: [] }]',
        'client_settings:',
        '  opts:',
        '    api_key: { type: string, nullable: true, auth: { security_scheme: ApiKeyAuth } }',
        '    region: { type: string, nullable: true, required_in_tests: true }',
        '    tenant: { type: string, nullable: true }',
        '    workspace: { type: string }',
      ],
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(client.options.map(({ name, isSetInTestClient }) => [name, isSetInTestClient])).toEqual([
      ['api_key', true],
      ['region', true],
      ['tenant', false],
      ['workspace', true],
    ]);
  });

  it('testCredentialOptionNames is [] when the only alternative is {}', async () => {
    const client = await buildClient(
      [
        'security: [{}]',
        'client_settings:',
        '  opts:',
        '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }',
      ],
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(client.testCredentialOptionNames).toEqual([]);
  });

  it('testCredentialOptionNames still names a credential when an alternative is {}: an empty alternative is never met (H tests/conftest.py:48,57, R51)', async () => {
    const client = await buildClient(
      [
        'security: [{ ApiKeyAuth: [] }, {}]',
        'client_settings:',
        '  opts:',
        '    api_key: { type: string, nullable: true, auth: { security_scheme: ApiKeyAuth } }',
      ],
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(client.testCredentialOptionNames).toEqual(['api_key']);
    expect(client.isAuthenticationOptional).toBe(true);
  });

  it('isAuthenticationOptional is false when only an operation has {}: only the root security counts (R55)', async () => {
    const { model } = await buildOperationSecurity('[{}]', '[{ BearerAuth: [] }]');

    expect(model.client.isAuthenticationOptional).toBe(false);
  });

  it('testCredentialOptionNames skips an alternative whose scheme no option supplies', () => {
    const names = securityRequirementService.selectTestCredentialOptions(
      [
        {
          name: 'api_key',
          type: PrimitiveKind.string,
          environmentVariable: null,
          securitySchemeName: 'ApiKeyAuth',
          credentialRole: null,
          isRequired: false,
          isRequiredInTests: false,
          isSetInTestClient: false,
          description: null,
          example: null,
          defaultValue: null,
          serverVariable: null,
          transport: null,
        },
      ],
      [[[{ schemeName: 'OAuth', scopes: [] }], [{ schemeName: 'ApiKeyAuth', scopes: [] }]]],
    );

    expect(names).toEqual(['api_key']);
  });

  it('an operation-only alternative missing a scheme raises for that option alone, and the first operation alternative is selected', async () => {
    const { model, diagnostics } = await buildOperationSecurity(
      '[{ ApiKeyAuth: [] }]',
      '[{ ApiKeyAuth: [], BearerAuth: [] }, { ApiKeyAuth: [] }]',
    );

    const raised = diagnostics.filter(({ code }) => code === 'ClientOpt/UnnecessarilyRequired');
    expect(raised.map(({ location }) => location.config?.keyPath)).toEqual([
      'client_settings.opts.token',
    ]);
    expect(model.client.testCredentialOptionNames).toEqual(['api_key']);
  });

  it('an operation security [{}] raises for each option, and the {} is skipped when selecting', async () => {
    const { model, diagnostics } = await buildOperationSecurity('[{}]', '[{ BearerAuth: [] }]');

    const raised = diagnostics.filter(({ code }) => code === 'ClientOpt/UnnecessarilyRequired');
    expect(raised.map(({ location }) => location.config?.keyPath)).toEqual([
      'client_settings.opts.api_key',
      'client_settings.opts.token',
    ]);
    expect(model.client.testCredentialOptionNames).toEqual(['token']);
  });

  it('the test credentials satisfy every written operation: a second operation needing another scheme adds its options (task 138)', async () => {
    const { model } = await buildOperationSecurity('[{ ApiKeyAuth: [] }]', '[{ BearerAuth: [] }]');

    expect(model.client.testCredentialOptionNames).toEqual(['api_key', 'token']);
  });

  it('the test credentials satisfy an operation needing both schemes together (task 138)', async () => {
    const { model } = await buildOperationSecurity(
      '[{ ApiKeyAuth: [] }, { BearerAuth: [] }]',
      '[{ ApiKeyAuth: [], BearerAuth: [] }]',
    );

    expect(model.client.testCredentialOptionNames).toEqual(['api_key', 'token']);
  });

  it('an operation another operation already satisfies adds nothing (task 138)', async () => {
    const { model } = await buildOperationSecurity(
      '[{ ApiKeyAuth: [] }]',
      '[{ BearerAuth: [] }, { ApiKeyAuth: [] }]',
    );

    expect(model.client.testCredentialOptionNames).toEqual(['api_key']);
  });

  it('an operation security [] raises nothing: it contributes no alternative (UNCONFIRMED)', async () => {
    const { diagnostics } = await buildOperationSecurity('[]', '[]');

    expect(diagnostics.filter(({ code }) => code === 'ClientOpt/UnnecessarilyRequired')).toEqual(
      [],
    );
  });
});
