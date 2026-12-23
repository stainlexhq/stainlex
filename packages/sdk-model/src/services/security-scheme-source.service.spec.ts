import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { SecuritySchemeKind } from '../enums/security-scheme-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** What one test varies in the one-client spec and config. */
interface ISecurityVariant {
  /** The spec's `components.securitySchemes` entries, each indented four spaces. */
  schemes: readonly string[];
  /** The spec's root `security` flow sequence, or `undefined` for none. */
  rootSecurity?: string;
  /** The second operation's own `security` flow sequence, or `undefined` to inherit the root. */
  secondOperationSecurity?: string;
  /** Config lines placed at the top level, for `security` and `security_schemes`. */
  configLines?: readonly string[];
  /** The `client_settings.opts` entries, each indented four spaces. */
  options?: readonly string[];
  /** The first operation's parameters, YAML flow mappings, or `undefined` for none. */
  firstOperationParameters?: readonly string[];
  /** The first operation's own `security` flow sequence, or `undefined` to inherit the root. */
  firstOperationSecurity?: string;
}

/**
 * Builds the SDK model of a two-operation spec with a variant's schemes, root security and config.
 *
 * @param variant - what the test varies.
 * @returns the SDK model and every finding.
 */
async function buildVariant(
  variant: ISecurityVariant,
): Promise<{ model: ISdkModel; diagnostics: readonly IDiagnostic[] }> {
  const spec = [
    'openapi: 3.0.3',
    'info: { title: Pings, version: 1.0.0 }',
    'components:',
    '  securitySchemes:',
    ...variant.schemes,
    ...(variant.rootSecurity === undefined ? [] : [`security: ${variant.rootSecurity}`]),
    'paths:',
    '  /first:',
    '    get:',
    ...(variant.firstOperationSecurity === undefined
      ? []
      : [`      security: ${variant.firstOperationSecurity}`]),
    ...(variant.firstOperationParameters === undefined
      ? []
      : [
          '      parameters:',
          ...variant.firstOperationParameters.map((parameter) => `        - ${parameter}`),
        ]),
    '      responses: { "204": { description: Pong. } }',
    '  /second:',
    '    get:',
    ...(variant.secondOperationSecurity === undefined
      ? []
      : [`      security: ${variant.secondOperationSecurity}`]),
    '      responses: { "204": { description: Pong. } }',
    '',
  ].join('\n');
  const config = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    ...(variant.options === undefined || variant.options.length === 0
      ? []
      : ['client_settings:', '  opts:', ...variant.options]),
    ...(variant.configLines ?? []),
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

/** The `pings` method of this name. */
function findMethod(model: ISdkModel, name: string): IMethodModel {
  const method = model.resources[0]?.methods.find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`pings.${name} was not built`);
  }
  return method;
}

/** The findings of this code, as `[severity, pointer or key path]`. */
function listFindings(
  diagnostics: readonly IDiagnostic[],
  code: string,
): Array<[DiagnosticSeverity, string | undefined]> {
  return diagnostics
    .filter((diagnostic) => diagnostic.code === code)
    .map(({ severity, location }) => [
      severity,
      location.spec?.jsonPointer ?? location.config?.keyPath,
    ]);
}

const bearerScheme = '    BearerAuth: { type: http, scheme: bearer }';
const bearerOption = '    token: { type: string, auth: { security_scheme: BearerAuth } }';

describe('SecuritySchemeSourceService', () => {
  it('a config security_schemes.BearerAuth with type apiKey replaces the spec bearer scheme', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [bearerOption],
      configLines: [
        'security_schemes:',
        '  BearerAuth: { type: apiKey, in: header, name: X-Token }',
      ],
    });

    expect(model.client.securitySchemes).toMatchObject([
      {
        name: 'BearerAuth',
        kind: SecuritySchemeKind.apiKey,
        apiKeyName: 'X-Token',
        apiKeyLocation: ParameterLocation.header,
      },
    ]);
    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([]);
  });

  it('a config entry with only x-stainless-auth still overlays the spec scheme', async () => {
    const { model } = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [bearerOption],
      configLines: [
        'security_schemes:',
        '  BearerAuth: { x-stainless-auth: { scheme_keyword: Token } }',
      ],
    });

    expect(model.client.securitySchemes).toMatchObject([
      { name: 'BearerAuth', kind: SecuritySchemeKind.bearer, authKeyword: 'Token' },
    ]);
  });

  it('a config entry setting neither type nor only x-stainless-auth is Security/SchemeNotValid at its key and is skipped', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [bearerOption],
      configLines: ['security_schemes:', '  BearerAuth: { description: A token. }'],
    });

    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([
      [DiagnosticSeverity.warning, 'security_schemes.BearerAuth'],
    ]);
    expect(model.client.securitySchemes).toMatchObject([
      { name: 'BearerAuth', kind: SecuritySchemeKind.bearer },
    ]);
  });

  it('a config security [{ApiKeyAuth: []}] replaces the spec root list; an operation own security still wins', async () => {
    const { model } = await buildVariant({
      schemes: [bearerScheme, '    ApiKeyAuth: { type: apiKey, in: header, name: X-Key }'],
      rootSecurity: '[{ BearerAuth: [] }]',
      secondOperationSecurity: '[{ BearerAuth: [admin] }]',
      configLines: ['security: [{ ApiKeyAuth: [] }]'],
    });

    expect(findMethod(model, 'first').securityAlternatives).toEqual([
      [{ schemeName: 'ApiKeyAuth', scopes: [] }],
    ]);
    expect(findMethod(model, 'second').securityAlternatives).toEqual([
      [{ schemeName: 'BearerAuth', scopes: ['admin'] }],
    ]);
  });

  it('a config security that names a scheme nothing defines is Security/SchemeNotFound at the config key', async () => {
    const { diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      configLines: ['security: [{ Missing: [] }]'],
    });

    expect(listFindings(diagnostics, 'Security/SchemeNotFound')).toEqual([
      [DiagnosticSeverity.error, 'security[0].Missing'],
    ]);
  });

  it('an oauth2 clientCredentials scheme has tokenUrl https://auth.example.com/token', async () => {
    const { model } = await buildVariant({
      schemes: [
        '    OAuth:',
        '      type: oauth2',
        '      flows:',
        '        clientCredentials: { tokenUrl: https://auth.example.com/token, scopes: {} }',
      ],
      rootSecurity: '[{ OAuth: [] }]',
      options: [
        '    id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
      ],
    });

    expect(model.client.securitySchemes).toMatchObject([
      {
        name: 'OAuth',
        kind: SecuritySchemeKind.oauth2,
        tokenUrl: 'https://auth.example.com/token',
      },
    ]);
  });

  it('an oauth2 scheme with only authorizationCode has tokenUrl null and accepts a value option', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [
        '    OAuth:',
        '      type: oauth2',
        '      flows:',
        '        authorizationCode:',
        '          authorizationUrl: https://auth.example.com/authorize',
        '          tokenUrl: https://auth.example.com/token',
        '          scopes: {}',
      ],
      rootSecurity: '[{ OAuth: [] }]',
      options: ['    token: { type: string, auth: { security_scheme: OAuth } }'],
    });

    expect(model.client.securitySchemes).toMatchObject([
      { name: 'OAuth', kind: SecuritySchemeKind.oauth2, tokenUrl: null },
    ]);
    expect(listFindings(diagnostics, 'Security/InvalidSchemeRole')).toEqual([]);
  });

  it('security: [{OAuth: [read, write]}] gives securityAlternatives [[{schemeName: OAuth, scopes: [read, write]}]]', async () => {
    const { model } = await buildVariant({
      schemes: [
        '    OAuth: { type: oauth2, flows: { implicit: { authorizationUrl: https://a.example/auth, scopes: {} } } }',
      ],
      rootSecurity: '[{ OAuth: [read, write] }]',
    });

    expect(findMethod(model, 'first').securityAlternatives).toEqual([
      [{ schemeName: 'OAuth', scopes: ['read', 'write'] }],
    ]);
  });

  it.each([
    ['an apiKey with no name', '    Key: { type: apiKey, in: header }'],
    [
      'an apiKey with in not header, query or cookie',
      '    Key: { type: apiKey, in: body, name: X }',
    ],
    ['an http scheme with no scheme', '    Key: { type: http }'],
    ['an oauth2 scheme with no flows', '    Key: { type: oauth2 }'],
    ['an unknown type', '    Key: { type: magic }'],
  ])(
    '%s raises one Security/SchemeNotValid (Warning) at /components/securitySchemes/Key and is skipped',
    async (_label, scheme) => {
      const { model, diagnostics } = await buildVariant({
        schemes: [scheme],
        rootSecurity: '[{ Key: [] }]',
        options: ['    key: { type: string, auth: { security_scheme: Key } }'],
      });

      expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([
        [DiagnosticSeverity.warning, '/components/securitySchemes/Key'],
      ]);
      expect(model.client.securitySchemes).toEqual([]);
    },
  );

  it('a clientCredentials flow with no tokenUrl raises Security/SchemeNotValid', async () => {
    const { diagnostics } = await buildVariant({
      schemes: ['    OAuth: { type: oauth2, flows: { clientCredentials: { scopes: {} } } }'],
      rootSecurity: '[{ OAuth: [] }]',
    });

    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([
      [DiagnosticSeverity.warning, '/components/securitySchemes/OAuth'],
    ]);
  });

  it('no root security beside a defined scheme raises one Security/MissingConfiguration (Note)', async () => {
    const { diagnostics } = await buildVariant({ schemes: [bearerScheme] });

    expect(listFindings(diagnostics, 'Security/MissingConfiguration')).toEqual([
      [DiagnosticSeverity.note, ''],
    ]);
  });

  it('a root security list raises no Security/MissingConfiguration', async () => {
    const { diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ BearerAuth: [] }]',
    });

    expect(listFindings(diagnostics, 'Security/MissingConfiguration')).toEqual([]);
  });

  it('a config apiKey scheme with no in defaults to header and raises no finding (config reference: in is optional, default header)', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [bearerOption],
      configLines: ['security_schemes:', '  BearerAuth: { type: apiKey, name: X-Key }'],
    });

    expect(model.client.securitySchemes).toMatchObject([
      {
        kind: SecuritySchemeKind.apiKey,
        apiKeyName: 'X-Key',
        apiKeyLocation: ParameterLocation.header,
      },
    ]);
    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([]);
    expect(listFindings(diagnostics, 'Security/SchemeNotFound')).toEqual([]);
  });

  it('an internal $ref security scheme is resolved: no SchemeNotFound for a requirement or option naming it', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [
        '    Bearer: { $ref: "#/components/securitySchemes/Real" }',
        '    Real: { type: http, scheme: bearer }',
      ],
      rootSecurity: '[{ Bearer: [] }]',
      options: ['    token: { type: string, auth: { security_scheme: Bearer } }'],
    });

    expect(model.client.securitySchemes).toMatchObject([
      { name: 'Bearer', kind: SecuritySchemeKind.bearer },
    ]);
    expect(findMethod(model, 'first').securityAlternatives).toEqual([
      [{ schemeName: 'Bearer', scopes: [] }],
    ]);
    expect(listFindings(diagnostics, 'Security/SchemeNotFound')).toEqual([]);
    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([]);
  });

  it('a multi-hop $ref chain is followed to the scheme at its end', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [
        '    Bearer: { $ref: "#/components/securitySchemes/Middle" }',
        '    Middle: { $ref: "#/components/securitySchemes/Real" }',
        '    Real: { type: http, scheme: bearer }',
      ],
      rootSecurity: '[{ Bearer: [] }]',
      options: ['    token: { type: string, auth: { security_scheme: Bearer } }'],
    });

    expect(model.client.securitySchemes).toMatchObject([
      { name: 'Bearer', kind: SecuritySchemeKind.bearer },
    ]);
    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([]);
  });

  it('a $ref loop is one Security/SchemeNotValid per scheme in it, and does not hang', async () => {
    const { diagnostics } = await buildVariant({
      schemes: [
        '    A: { $ref: "#/components/securitySchemes/B" }',
        '    B: { $ref: "#/components/securitySchemes/A" }',
      ],
      rootSecurity: '[{ A: [] }]',
    });

    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([
      [DiagnosticSeverity.warning, '/components/securitySchemes/A'],
      [DiagnosticSeverity.warning, '/components/securitySchemes/B'],
    ]);
  });

  it('a $ref security scheme that resolves to nothing is one Security/SchemeNotValid at the scheme', async () => {
    const { diagnostics } = await buildVariant({
      schemes: ['    Bearer: { $ref: "#/components/securitySchemes/Gone" }'],
      rootSecurity: '[{ Bearer: [] }]',
    });

    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toEqual([
      [DiagnosticSeverity.warning, '/components/securitySchemes/Bearer'],
    ]);
  });

  it('an invalid scheme named by an option, a requirement and a config x-stainless-auth gets "not valid" SchemeNotFound wording, not "does not define"', async () => {
    const { diagnostics } = await buildVariant({
      schemes: ['    Key: { type: apiKey, in: header }', '    Other: { type: http }'],
      rootSecurity: '[{ Key: [] }]',
      options: ['    key: { type: string, auth: { security_scheme: Key } }'],
      configLines: ['security_schemes:', '  Other: { x-stainless-auth: { scheme_keyword: K } }'],
    });

    expect(listFindings(diagnostics, 'Security/SchemeNotValid')).toHaveLength(2);
    const messages = diagnostics
      .filter(({ code }) => code === 'Security/SchemeNotFound')
      .map(({ message }) => message);
    expect(messages).toHaveLength(3);
    for (const message of messages) {
      expect(message).toContain('is not valid and was skipped (see Security/SchemeNotValid)');
      expect(message).not.toContain('does not define');
    }
  });

  it('an undefined scheme is worded as defined by neither the spec nor the config, and the fix names the valid ones', async () => {
    const { diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ Missing: [] }]',
    });

    const [finding] = diagnostics.filter(({ code }) => code === 'Security/SchemeNotFound');
    expect(finding?.message).toContain(
      "neither the spec's components.securitySchemes nor the config's security_schemes defines",
    );
    expect(finding?.fix).toBe(
      'Name one of the schemes the spec or the config defines: BearerAuth.',
    );
  });

  it('a config entry with no type but an x-stainless-auth says its other keys are ignored, and the auth still applies', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [bearerOption],
      configLines: [
        'security_schemes:',
        '  BearerAuth: { description: A token., x-stainless-auth: { scheme_keyword: Token } }',
      ],
    });

    expect(model.client.securitySchemes).toMatchObject([{ authKeyword: 'Token' }]);
    const [finding] = diagnostics.filter(({ code }) => code === 'Security/SchemeNotValid');
    expect(finding?.message).toContain('its keys other than x-stainless-auth are ignored');
    expect(finding?.message).not.toContain('is skipped');
  });

  it('no root security beside only invalid schemes still raises the Note; a config security [] words it for both sources', async () => {
    const onlyInvalid = await buildVariant({ schemes: ['    Key: { type: apiKey, in: header }'] });
    const emptyConfigList = await buildVariant({
      schemes: [bearerScheme],
      rootSecurity: '[{ BearerAuth: [] }]',
      configLines: ['security: []'],
    });

    expect(listFindings(onlyInvalid.diagnostics, 'Security/MissingConfiguration')).toHaveLength(1);
    const [note] = emptyConfigList.diagnostics.filter(
      ({ code }) => code === 'Security/MissingConfiguration',
    );
    expect(note?.message).toContain('in the spec or the config');
  });

  it('a config using security and security_schemes.*.flows.*.tokenUrl raises no Config/NotYetHonoured', () => {
    const { yamlSourceService } = createSourcePositionsModule();
    const configModule = createConfigModule(yamlSourceService);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-security-source-'));
    const configPath = join(directory, 'stainless.yml');
    writeFileSync(
      configPath,
      [
        'organization: { name: acme }',
        'security: [{ OAuth: [read] }]',
        'security_schemes:',
        '  OAuth:',
        '    type: oauth2',
        '    description: Client credentials.',
        '    flows:',
        '      clientCredentials:',
        '        tokenUrl: https://auth.example.com/token',
        '        refreshUrl: https://auth.example.com/refresh',
        '        scopes: { read: Read access }',
        '',
      ].join('\n'),
    );
    const document = configModule.configLoaderService.load(configPath, collector);
    configModule.configValidationService.validate(document, collector);
    configModule.unhonouredKeyReportService.report({
      document,
      enabledTargets: ['typescript'],
      shippedTargets: ['typescript'],
      collector,
    });

    rmSync(directory, { recursive: true, force: true });

    expect(listFindings(collector.list(), 'Config/NotYetHonoured')).toEqual([]);
  });
});

describe('a header an auth scheme sends is client-managed (OD-59 follow-up)', () => {
  /** A header and a query parameter both named `x-api-key`, as the Anthropic spec declares the header. */
  const apiKeyParameters = [
    '{ name: x-api-key, in: header, schema: { type: string } }',
    '{ name: x-api-key, in: query, schema: { type: string } }',
  ];

  /** Each parameter of `pings.first` as its location, wire name and whether the client sends it. */
  function listClientManaged(model: ISdkModel): Array<[ParameterLocation, string, boolean]> {
    return findMethod(model, 'first').parameters.map(({ location, wireName, isClientManaged }) => [
      location,
      wireName,
      isClientManaged,
    ]);
  }

  it('a config-only apiKey scheme that an option binds makes the header, in any case, client-managed, and not the query parameter', async () => {
    const { model, diagnostics } = await buildVariant({
      schemes: [bearerScheme],
      options: ['    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }'],
      configLines: [
        'security: [{ ApiKeyAuth: [] }]',
        'security_schemes:',
        '  ApiKeyAuth: { type: apiKey, in: header, name: X-Api-Key }',
      ],
      firstOperationParameters: apiKeyParameters,
    });

    expect(listClientManaged(model)).toEqual([
      [ParameterLocation.header, 'x-api-key', true],
      [ParameterLocation.query, 'x-api-key', false],
    ]);
    expect(listFindings(diagnostics, 'Security/SchemeNotFound')).toEqual([]);
  });

  it('a spec apiKey header scheme that an option binds makes the header client-managed', async () => {
    const { model } = await buildVariant({
      schemes: ['    ApiKeyAuth: { type: apiKey, in: header, name: x-api-key }'],
      rootSecurity: '[{ ApiKeyAuth: [] }]',
      options: ['    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }'],
      firstOperationParameters: apiKeyParameters.slice(0, 1),
    });

    expect(listClientManaged(model)).toEqual([[ParameterLocation.header, 'x-api-key', true]]);
  });

  it('an apiKey header scheme no option binds leaves the header a params field: the client never sends it', async () => {
    const { model } = await buildVariant({
      schemes: ['    ApiKeyAuth: { type: apiKey, in: header, name: x-api-key }'],
      options: ['    api_key: { type: string }'],
      firstOperationParameters: apiKeyParameters.slice(0, 1),
    });

    expect(listClientManaged(model)).toEqual([[ParameterLocation.header, 'x-api-key', false]]);
  });

  it('a bound apiKey scheme in the query, and a bound bearer scheme, leave every header a params field', async () => {
    const { model } = await buildVariant({
      schemes: [bearerScheme, '    QueryKey: { type: apiKey, in: query, name: x-api-key }'],
      rootSecurity: '[{ BearerAuth: [], QueryKey: [] }]',
      options: [
        bearerOption,
        '    query_key: { type: string, auth: { security_scheme: QueryKey } }',
      ],
      firstOperationParameters: [
        apiKeyParameters[0] ?? '',
        '{ name: Authorization, in: header, schema: { type: string } }',
      ],
    });

    expect(listClientManaged(model)).toEqual([
      [ParameterLocation.header, 'x-api-key', false],
      [ParameterLocation.header, 'Authorization', false],
    ]);
  });

  describe('under per-endpoint security (ruling OM-9)', () => {
    /** A spec `ApiKeyAuth` header scheme and a bearer scheme, both bound by an option. */
    const boundSchemes: Pick<ISecurityVariant, 'schemes' | 'options'> = {
      schemes: [bearerScheme, '    ApiKeyAuth: { type: apiKey, in: header, name: x-api-key }'],
      options: [
        bearerOption,
        '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }',
      ],
    };

    /** Builds `pings.first`, whose `x-api-key` header is declared, under the given security. */
    async function buildFirst(
      edition: string,
      firstOperationSecurity: string | undefined,
    ): Promise<Array<[ParameterLocation, string, boolean]>> {
      const { model } = await buildVariant({
        ...boundSchemes,
        rootSecurity: '[{ ApiKeyAuth: [] }]',
        configLines: [`edition: ${edition}`],
        firstOperationParameters: apiKeyParameters.slice(0, 1),
        firstOperationSecurity,
      });
      return listClientManaged(model);
    }

    it('an operation with security: [] keeps its declared x-api-key header as a params field', async () => {
      expect(await buildFirst('2026-01-30', '[]')).toEqual([
        [ParameterLocation.header, 'x-api-key', false],
      ]);
    });

    it('an operation whose security picks only another scheme keeps the header as a params field', async () => {
      expect(await buildFirst('2026-01-30', '[{ BearerAuth: [] }]')).toEqual([
        [ParameterLocation.header, 'x-api-key', false],
      ]);
    });

    it('an operation that lists the scheme in some alternative, or inherits a root list that does, leaves the header to the client', async () => {
      expect(await buildFirst('2026-01-30', '[{ BearerAuth: [] }, { ApiKeyAuth: [] }]')).toEqual([
        [ParameterLocation.header, 'x-api-key', true],
      ]);
      expect(await buildFirst('2026-01-30', undefined)).toEqual([
        [ParameterLocation.header, 'x-api-key', true],
      ]);
    });

    it('with per-endpoint security off, the header is client-managed on every method, security: [] included', async () => {
      expect(await buildFirst('2025-10-08', '[]')).toEqual([
        [ParameterLocation.header, 'x-api-key', true],
      ]);
    });
  });
});
