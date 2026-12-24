import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  type OpenApiSecurityRequirement,
} from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { ArrayFormat } from '../enums/array-format.enum.js';
import { BrowserState } from '../enums/browser-state.enum.js';
import { NestedFormat } from '../enums/nested-format.enum.js';
import { CredentialRole } from '../enums/credential-role.enum.js';
import { PackageManager } from '../enums/package-manager.enum.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { SecuritySchemeKind } from '../enums/security-scheme-kind.enum.js';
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
import { defaultCasing } from './type-reference.spec-support.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';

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
  securityRequirementService: new SecurityRequirementService(keyPathService),
  specPointerService: openapiModule.specPointerService,
  durationService: new DurationService(keyPathService),
});
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-client-model-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Loads the acme M0 spec.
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
  return spec;
}

/**
 * Replaces the acme M0 spec's security schemes.
 *
 * @param securitySchemes - the schemes, by name.
 * @returns the spec with only those schemes.
 */
async function withSecuritySchemes(
  securitySchemes: Record<string, IOpenApiSecurityScheme>,
): Promise<ISpecDocument> {
  const spec = await loadSpec();
  return { ...spec, document: { ...spec.document, components: { securitySchemes } } };
}

/**
 * Builds the client model of a config file, collecting what the build reports.
 *
 * @param configPath - the config to load; the acme M0 fixture's by default.
 * @param spec - the spec whose security schemes the options name; the acme M0 spec by default.
 * @param findings - receives the build's diagnostics; a fresh collector by default.
 * @param isPnpmDefault - whether the edition makes pnpm the default package manager.
 * @returns the client model.
 */
async function buildClient(
  configPath = join(fixtureDirectory, 'stainless.yml'),
  spec: ISpecDocument | null = null,
  findings = new DiagnosticCollector(diagnosticCatalogue),
  isPnpmDefault = false,
): Promise<IClientModel> {
  const document = configModule.configLoaderService.load(configPath, findings);
  const config: IStainlessConfig | null = configModule.configValidationService.validate(
    document,
    new DiagnosticCollector(diagnosticCatalogue),
  );
  if (config === null) {
    throw new Error('stainless.yml did not validate');
  }
  return clientModelService.buildClient(
    {
      spec: spec ?? (await loadSpec()),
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
    { isPerEndpointSecurity: false, isPnpmDefault },
  );
}

/**
 * Writes a config of the acme client with the options and the extra lines given.
 *
 * @param optionLines - the `client_settings.opts` entries, each indented four spaces.
 * @returns the config's path.
 */
function writeOptionsConfig(optionLines: readonly string[]): string {
  const configPath = join(temporaryDirectory, 'options.yml');
  writeFileSync(
    configPath,
    ['organization: { name: acme }', 'client_settings:', '  opts:', ...optionLines, ''].join('\n'),
  );
  return configPath;
}

/**
 * Builds the acme M0 client with its config rewritten, and returns what the build reported.
 *
 * @param edit - turns the fixture's config text into the variant's.
 * @returns the diagnostics.
 */
async function reportClientFindings(
  edit: (text: string) => string,
): Promise<readonly IDiagnostic[]> {
  const configPath = join(temporaryDirectory, 'edited.yml');
  writeFileSync(configPath, edit(readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8')));
  const findings = new DiagnosticCollector(diagnosticCatalogue);
  await buildClient(configPath, await loadSpec(), findings);
  return findings.list();
}

describe('ClientModelService', () => {
  it('client is Acme, prefix ACME, option api_key reads ACME_API_KEY bound to BearerAuth, first environment production', async () => {
    expect(await buildClient()).toEqual({
      className: 'Acme',
      environmentVariablePrefix: 'ACME',
      options: [
        {
          name: 'api_key',
          type: PrimitiveKind.string,
          environmentVariable: 'ACME_API_KEY',
          securitySchemeName: 'BearerAuth',
          credentialRole: CredentialRole.value,
          isRequired: true,
          isRequiredInTests: false,
          isSetInTestClient: true,
          description: null,
          example: null,
          defaultValue: null,
          serverVariable: null,
          transport: null,
        },
      ],
      securitySchemes: [
        {
          name: 'BearerAuth',
          specPointer: '/components/securitySchemes/BearerAuth',
          kind: SecuritySchemeKind.bearer,
          apiKeyName: null,
          apiKeyLocation: null,
          authKeyword: null,
          isBase64Disabled: false,
          tokenUrl: null,
          rootScopes: [],
        },
      ],
      testCredentialOptionNames: ['api_key'],
      isAuthenticationOptional: false,
      isPerEndpointSecurity: false,
      requiresWebSocketDependencies: false,
      license: { name: 'Apache-2.0', contents: null, extension: '' },
      fileHeader: null,
      defaultHeaders: [],
      environments: [{ name: 'production', baseUrl: 'https://api.acme.example' }],
      retryPolicy: { maxRetries: 2, initialDelayMs: 500, maxDelayMs: 8000 },
      idempotencyHeader: null,
      isStainlessHeadersOmitted: false,
      isTreeShakable: false,
      browser: { state: BrowserState.disallow, message: null, headers: [] },
      packageManager: PackageManager.yarn,
      timeoutMs: 60000,
      methods: [],
    });
  });

  it('packageManager is options.package_manager when set, else pnpm under the pnpm edition and yarn before it (F21, M2c task 107)', async () => {
    const writePackageManagerConfig = (name: string, lines: readonly string[]): string => {
      const configPath = join(temporaryDirectory, `${name}.yml`);
      writeFileSync(
        configPath,
        [
          'organization: { name: acme }',
          'targets:',
          '  typescript:',
          '    package_name: acme',
          ...lines,
          '',
        ].join('\n'),
      );
      return configPath;
    };
    const unset = writePackageManagerConfig('unset', []);
    const npm = writePackageManagerConfig('npm', ['    options:', '      package_manager: npm']);
    const findings = new DiagnosticCollector(diagnosticCatalogue);

    expect((await buildClient(unset, null, findings, false)).packageManager).toBe(
      PackageManager.yarn,
    );
    expect((await buildClient(unset, null, findings, true)).packageManager).toBe(
      PackageManager.pnpm,
    );
    expect((await buildClient(npm, null, findings, true)).packageManager).toBe(PackageManager.npm);
  });

  it('targets.typescript.options.browser is read into browser; unset is disallow with no message or headers (F21, M2c task 117)', async () => {
    const configPath = join(temporaryDirectory, 'browser.yml');
    writeFileSync(
      configPath,
      [
        'organization: { name: acme }',
        'targets:',
        '  typescript:',
        '    package_name: acme',
        '    options:',
        '      browser:',
        '        state: dangerous_allow',
        '        message: Use Acme from your server.',
        "        headers: { X-Acme-Browser: '1', X-Acme-Count: 2 }",
        '',
      ].join('\n'),
    );
    const findings = new DiagnosticCollector(diagnosticCatalogue);

    expect((await buildClient(configPath, undefined, findings)).browser).toEqual({
      state: BrowserState.dangerousAllow,
      message: 'Use Acme from your server.',
      headers: [{ name: 'X-Acme-Browser', value: '1' }],
    });
    expect(findings.list().map(({ code, location }) => [code, location.config?.keyPath])).toEqual([
      ['Config/NotYetHonoured', 'targets.typescript.options.browser.headers.X-Acme-Count'],
    ]);
  });

  it('omit_stainless_headers true is isStainlessHeadersOmitted, and false or unset is not (F18 contract 10)', async () => {
    const configPath = join(temporaryDirectory, 'omit-stainless-headers.yml');
    const writeOmitConfig = (lines: readonly string[]): string => {
      writeFileSync(configPath, ['organization: { name: acme }', ...lines, ''].join('\n'));
      return configPath;
    };

    expect(
      (await buildClient(writeOmitConfig(['client_settings:', '  omit_stainless_headers: true'])))
        .isStainlessHeadersOmitted,
    ).toBe(true);
    expect(
      (await buildClient(writeOmitConfig(['client_settings:', '  omit_stainless_headers: false'])))
        .isStainlessHeadersOmitted,
    ).toBe(false);
    expect((await buildClient(writeOmitConfig([]))).isStainlessHeadersOmitted).toBe(false);
  });

  it('options.enable_treeshaking true is isTreeShakable under either target spelling, and false or unset is not (F21, M5c task 507)', async () => {
    const writeTargetConfig = (targetName: string, options: string): string => {
      const configPath = join(temporaryDirectory, `tree-shaking-${targetName}.yml`);
      writeFileSync(
        configPath,
        [
          'organization: { name: acme }',
          'targets:',
          `  ${targetName}: { package_name: acme${options} }`,
          '',
        ].join('\n'),
      );
      return configPath;
    };
    const enabled = ', options: { enable_treeshaking: true }';

    expect((await buildClient(writeTargetConfig('typescript', enabled))).isTreeShakable).toBe(true);
    expect((await buildClient(writeTargetConfig('node', enabled))).isTreeShakable).toBe(true);
    expect(
      (
        await buildClient(
          writeTargetConfig('typescript', ', options: { enable_treeshaking: false }'),
        )
      ).isTreeShakable,
    ).toBe(false);
    expect((await buildClient(writeTargetConfig('typescript', ''))).isTreeShakable).toBe(false);
  });

  it('targets.node.options.browser builds the browser exactly as the targets.typescript spelling does, header order included (F21, M2c task 117 with task 103)', async () => {
    const writeBrowserConfig = (targetName: string): string => {
      const configPath = join(temporaryDirectory, `browser-${targetName}.yml`);
      writeFileSync(
        configPath,
        [
          'organization: { name: acme }',
          'targets:',
          `  ${targetName}:`,
          '    package_name: acme',
          '    options:',
          '      browser:',
          '        state: dangerous_allow',
          '        message: Use Acme from your server.',
          "        headers: { X-Zeta: '1', X-Alpha: '2', X-Count: 3 }",
          '',
        ].join('\n'),
      );
      return configPath;
    };
    const nodeFindings = new DiagnosticCollector(diagnosticCatalogue);
    const typescriptFindings = new DiagnosticCollector(diagnosticCatalogue);

    const nodeBrowser = (await buildClient(writeBrowserConfig('node'), undefined, nodeFindings))
      .browser;
    const typescriptBrowser = (
      await buildClient(writeBrowserConfig('typescript'), undefined, typescriptFindings)
    ).browser;

    expect(nodeBrowser).toEqual({
      state: BrowserState.dangerousAllow,
      message: 'Use Acme from your server.',
      headers: [
        { name: 'X-Zeta', value: '1' },
        { name: 'X-Alpha', value: '2' },
      ],
    });
    expect(nodeBrowser).toEqual(typescriptBrowser);
    expect(
      nodeFindings.list().map(({ code, location }) => [code, location.config?.keyPath]),
    ).toEqual([['Config/NotYetHonoured', 'targets.node.options.browser.headers.X-Count']]);
  });

  it('keeps environments in source order even when a name is integer-like', async () => {
    const configText = [
      'organization: { name: acme-corp }',
      'environments:',
      '  sandbox: https://sandbox.acme.example',
      "  '2024': https://2024.acme.example",
      '',
    ].join('\n');
    const configPath = join(temporaryDirectory, 'integer-like.yml');
    writeFileSync(configPath, configText);

    const client = await buildClient(configPath);

    expect(client.environments.map((environment) => environment.name)).toEqual(['sandbox', '2024']);
    expect(client.className).toBe('AcmeCorp');
    expect(client.environmentVariablePrefix).toBe('ACME_CORP');
    expect(client.options).toEqual([]);
  });
});

describe('ClientModelService security schemes', () => {
  it('describes an apiKey scheme with its name and location, a digest scheme, and leaves out a scheme it cannot describe', async () => {
    const configText = [
      'organization: { name: acme }',
      'client_settings:',
      '  opts:',
      '    api_key: { type: string, nullable: true, auth: { security_scheme: KeyAuth } }',
      '    token: { type: string, nullable: true, auth: { security_scheme: DigestAuth } }',
      '    secret: { type: string, nullable: true, auth: { security_scheme: Missing } }',
      '    other_key: { type: string, nullable: true, auth: { security_scheme: KeyAuth } }',
      '',
    ].join('\n');
    const configPath = join(temporaryDirectory, 'schemes.yml');
    writeFileSync(configPath, configText);

    const findings = new DiagnosticCollector(diagnosticCatalogue);
    const client = await buildClient(
      configPath,
      await withSecuritySchemes({
        KeyAuth: { type: 'apiKey', name: 'X-Api-Key', in: 'header' },
        DigestAuth: { type: 'http', scheme: 'digest' },
      }),
      findings,
    );

    expect(
      findings.list().map(({ code, severity, message }) => ({
        code,
        severity,
        message,
      })),
    ).toEqual([
      {
        code: 'Security/SchemeNotFound',
        severity: DiagnosticSeverity.error,
        message:
          "client_settings.opts.secret.auth.security_scheme names the security scheme Missing, which neither the spec's components.securitySchemes nor the config's security_schemes defines.",
      },
      {
        code: 'Security/DigestAuthNotSupported',
        severity: DiagnosticSeverity.warning,
        message:
          'DigestAuth uses digest authentication, which is skipped: no credential is sent for it.',
      },
    ]);

    expect(client.securitySchemes).toEqual([
      {
        name: 'KeyAuth',
        specPointer: '/components/securitySchemes/KeyAuth',
        kind: SecuritySchemeKind.apiKey,
        apiKeyName: 'X-Api-Key',
        apiKeyLocation: ParameterLocation.header,
        authKeyword: null,
        isBase64Disabled: false,
        tokenUrl: null,
        rootScopes: [],
      },
      {
        name: 'DigestAuth',
        specPointer: '/components/securitySchemes/DigestAuth',
        kind: SecuritySchemeKind.digest,
        apiKeyName: null,
        apiKeyLocation: null,
        authKeyword: null,
        isBase64Disabled: false,
        tokenUrl: null,
        rootScopes: [],
      },
    ]);
    expect(client.options.map((option) => option.securitySchemeName)).toEqual([
      'KeyAuth',
      'DigestAuth',
      'Missing',
      'KeyAuth',
    ]);
  });

  it('raises Security/SchemeNotFound at the key when auth.security_scheme names an undefined scheme', async () => {
    const diagnostics = await reportClientFindings((text) =>
      replaceOnce(text, 'BearerAuth', 'BearerAuht'),
    );

    expect(diagnostics).toEqual([
      {
        code: 'Security/SchemeNotFound',
        severity: DiagnosticSeverity.error,
        message:
          "client_settings.opts.api_key.auth.security_scheme names the security scheme BearerAuht, which neither the spec's components.securitySchemes nor the config's security_schemes defines.",
        location: {
          spec: null,
          config: {
            file: join(temporaryDirectory, 'edited.yml'),
            line: 6,
            column: 62,
            keyPath: 'client_settings.opts.api_key.auth.security_scheme',
          },
          surface: null,
        },
        target: null,
        fix: 'Name one of the schemes the spec or the config defines: BearerAuth.',
      },
      expect.objectContaining({
        code: 'ClientOpt/UnnecessarilyRequired',
        severity: DiagnosticSeverity.warning,
      }),
    ]);
  });

  it('isRequired is false only for nullable: true, and credentialRole is the auth.role, value by default, null without auth', async () => {
    const configPath = writeOptionsConfig([
      '    token: { type: string, nullable: true, auth: { security_scheme: BearerAuth } }',
      '    region: { type: string }',
      '    other: { type: string, nullable: false, auth: { security_scheme: BearerAuth, role: value } }',
    ]);

    const client = await buildClient(configPath);

    expect(
      client.options.map(({ name, isRequired, credentialRole }) => [
        name,
        isRequired,
        credentialRole,
      ]),
    ).toEqual([
      ['token', false, CredentialRole.value],
      ['region', true, null],
      ['other', true, CredentialRole.value],
    ]);
  });

  it('default_client_name acme_cloud names the class AcmeCloud, and default_env_prefix acme_cloud gives ACME_CLOUD', async () => {
    const configPath = join(temporaryDirectory, 'client-keys.yml');
    writeFileSync(
      configPath,
      [
        'organization: { name: acme }',
        'client_settings:',
        '  default_client_name: acme_cloud',
        '  default_env_prefix: acme_cloud',
        '  opts:',
        '    token: { type: string, read_env: TOKEN }',
        '',
      ].join('\n'),
    );

    const client = await buildClient(configPath);

    expect([client.className, client.environmentVariablePrefix]).toEqual([
      'AcmeCloud',
      'ACME_CLOUD',
    ]);
    expect(client.options[0]?.environmentVariable).toBe('TOKEN');
  });

  it('reads an option description, example and default; isRequired stays nullable !== true beside a default (M2-Q37, D79)', async () => {
    const configPath = writeOptionsConfig([
      '    api_version: { type: string, description: The API version., example: v4, default: v3 }',
      '    retries: { type: integer, default: 3 }',
      '    verbose: { type: boolean, nullable: true, default: false }',
      '    region: { type: string }',
    ]);

    const client = await buildClient(configPath);

    expect(
      client.options.map(({ name, isRequired, description, example, defaultValue }) => [
        name,
        isRequired,
        description,
        example,
        defaultValue,
      ]),
    ).toEqual([
      ['api_version', true, 'The API version.', 'v4', 'v3'],
      ['retries', true, null, null, 3],
      ['verbose', false, null, null, false],
      ['region', true, null, null, null],
    ]);
  });

  it('refuses a default or example that is not a value of the option type with Config/NotYetHonoured at its key, and reads it as unset', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);
    const configPath = writeOptionsConfig([
      '    retries: { type: integer, default: v3 }',
      '    ratio: { type: number, example: { a: 1 } }',
      '    count: { type: integer, default: 1.5 }',
      '    level: { type: number, default: .nan }',
    ]);

    const client = await buildClient(configPath, null, findings);

    expect(
      findings
        .list()
        .map(({ code, severity, location }) => [code, severity, location.config?.keyPath]),
    ).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.error, 'client_settings.opts.retries.default'],
      ['Config/NotYetHonoured', DiagnosticSeverity.error, 'client_settings.opts.ratio.example'],
      ['Config/NotYetHonoured', DiagnosticSeverity.error, 'client_settings.opts.count.default'],
      ['Config/NotYetHonoured', DiagnosticSeverity.error, 'client_settings.opts.level.default'],
    ]);
    expect(
      client.options.map(({ isRequired, example, defaultValue }) => [
        isRequired,
        example,
        defaultValue,
      ]),
    ).toEqual([
      [true, null, null],
      [true, null, null],
      [true, null, null],
      [true, null, null],
    ]);
  });

  it('accepts a basic scheme whose options supply one username and one password', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);
    const configPath = writeOptionsConfig([
      '    user: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: username } }',
      '    pass: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: password } }',
    ]);

    const client = await buildClient(
      configPath,
      await withSecuritySchemes({ BasicAuth: { type: 'http', scheme: 'basic' } }),
      findings,
    );

    expect(client.options.map(({ credentialRole }) => credentialRole)).toEqual([
      CredentialRole.username,
      CredentialRole.password,
    ]);
    expect(findings.list()).toEqual([]);
  });

  it('raises one Security/InvalidSchemeRole for a basic option without a role, and no count error beside it', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);
    const configPath = writeOptionsConfig([
      '    user: { type: string, nullable: true, auth: { security_scheme: BasicAuth } }',
      '    pass: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: password } }',
    ]);

    await buildClient(
      configPath,
      await withSecuritySchemes({ BasicAuth: { type: 'http', scheme: 'basic' } }),
      findings,
    );

    expect(
      findings.list().map(({ code, severity, message }) => ({
        code,
        severity,
        message,
      })),
    ).toEqual([
      {
        code: 'Security/InvalidSchemeRole',
        severity: DiagnosticSeverity.error,
        message:
          'client_settings.opts.user.auth.security_scheme: BasicAuth is a basic scheme, which takes the roles username and password; user supplies value.',
      },
    ]);
  });

  it.each([
    {
      label: 'a basic scheme with a password given twice, at the second option',
      name: 'BasicAuth',
      scheme: { type: 'http', scheme: 'basic' } as const,
      options: [
        '    user: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: username } }',
        '    pass: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: password } }',
        '    pass_again: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: password } }',
      ],
      message:
        'client_settings.opts.pass_again.auth.role: BasicAuth needs exactly one option with the role password; 2 supply it.',
    },
    {
      label: 'an OAuth2 scheme with no client secret, at its first option',
      name: 'OAuth',
      scheme: {
        type: 'oauth2',
        flows: { clientCredentials: { tokenUrl: 'https://auth.example.com/token', scopes: {} } },
      } as const,
      options: [
        '    id: { type: string, nullable: true, auth: { security_scheme: OAuth, role: client_id } }',
      ],
      message:
        'client_settings.opts.id.auth.role: OAuth needs exactly one option with the role client_secret; 0 supply it.',
    },
  ])('raises Security/InvalidSchemeRole for $label', async ({ name, scheme, options, message }) => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);

    await buildClient(
      writeOptionsConfig(options),
      await withSecuritySchemes({ [name]: scheme }),
      findings,
    );

    expect(findings.list().map((finding) => [finding.code, finding.message])).toEqual([
      ['Security/InvalidSchemeRole', message],
    ]);
  });

  it('an OAuth2 scheme takes the scopes of the first root security alternative naming it; others take none (task 45)', async () => {
    const spec = await withSecuritySchemes({
      OAuth: {
        type: 'oauth2',
        flows: { clientCredentials: { tokenUrl: 'https://auth.example.com/token', scopes: {} } },
      },
      KeyAuth: { type: 'apiKey', in: 'header', name: 'X-Key' },
    });
    const security: OpenApiSecurityRequirement[] = [
      { KeyAuth: [] },
      { OAuth: ['read', 'write'] },
      { OAuth: ['admin'] },
    ];

    const client = await buildClient(
      writeOptionsConfig([
        '    id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
        '    key: { type: string, auth: { security_scheme: KeyAuth } }',
      ]),
      { ...spec, document: { ...spec.document, security } },
    );

    expect(client.securitySchemes.map(({ name, rootScopes }) => [name, rootScopes])).toEqual([
      ['OAuth', ['read', 'write']],
      ['KeyAuth', []],
    ]);
  });

  it('accepts two value options on one bearer scheme: F11 states no count for it', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);
    const configPath = writeOptionsConfig([
      '    token: { type: string, auth: { security_scheme: BearerAuth } }',
      '    other: { type: string, auth: { security_scheme: BearerAuth } }',
    ]);

    await buildClient(configPath, null, findings);

    expect(findings.list()).toEqual([]);
  });

  it('raises Security/InvalidSchemeRole at auth.role when a bearer option says username', async () => {
    const findings = new DiagnosticCollector(diagnosticCatalogue);
    const configPath = writeOptionsConfig([
      '    token: { type: string, auth: { security_scheme: BearerAuth, role: username } }',
    ]);

    await buildClient(configPath, null, findings);

    expect(
      findings.list().map(({ message, location }) => [message, location.config?.keyPath]),
    ).toContainEqual([
      'client_settings.opts.token.auth.role: BearerAuth is a bearer scheme, which takes the roles value; token supplies username.',
      'client_settings.opts.token.auth.role',
    ]);
  });

  it('raises nothing when every named scheme is defined', async () => {
    expect(await reportClientFindings((text) => text)).toEqual([]);
  });
});
