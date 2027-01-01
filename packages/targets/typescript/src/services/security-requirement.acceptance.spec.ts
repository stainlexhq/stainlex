import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-security-requirement-'));

/** One build of the one-operation spec the security requirement specs share. */
interface IRequirementVariant {
  /** The spec's root `security` line, or `undefined` for none. */
  rootSecurity?: string;
  /** The operation's own `security` line, or `undefined` to inherit the root list. */
  operationSecurity?: string;
  /** The `client_settings.opts` entries, each indented four spaces. */
  options: readonly string[];
  /** Whether the method sits on the client (`$client`) rather than in a resource. */
  isClientMethod?: boolean;
  /** How many like operations the `pings` resource has (`list`, `list2`, ...); 1 by default. */
  operationCount?: number;
  /** Lines before `organization`, such as an `edition`. */
  configHead?: readonly string[];
}

/** One build: its SDK model and the diagnostics the build raised. */
interface IRequirementBuild {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
}

const tokenOption = '    token: { type: string, auth: { security_scheme: BearerAuth } }';
const keyOption = '    key: { type: string, auth: { security_scheme: KeyAuth } }';
const emailOption = '    email: { type: string, auth: { security_scheme: EmailAuth } }';
const digestOptions = [
  '    user: { type: string, auth: { security_scheme: DigestAuth, role: username } }',
  '    pass: { type: string, auth: { security_scheme: DigestAuth, role: password } }',
];

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the SDK model of a one-method spec with three header schemes and a variant's security
 * lists and options, through the real pipeline.
 *
 * @param variant - the security lists and the options.
 * @returns the SDK model.
 */
async function buildModel(variant: IRequirementVariant): Promise<ISdkModel> {
  return (await buildWithDiagnostics(variant)).model;
}

/**
 * Builds the SDK model of a variant and keeps the diagnostics the build raised.
 *
 * @param variant - the security lists and the options.
 * @returns the SDK model and the diagnostics.
 */
async function buildWithDiagnostics(variant: IRequirementVariant): Promise<IRequirementBuild> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  const suffixes = Array.from({ length: variant.operationCount ?? 1 }, (_, index) =>
    index === 0 ? '' : String(index + 1),
  );
  writeFileSync(
    specPath,
    [
      'openapi: 3.0.3',
      'info: { title: Pings, version: 1.0.0 }',
      'components:',
      '  securitySchemes:',
      '    BearerAuth: { type: http, scheme: bearer }',
      '    KeyAuth: { type: apiKey, in: header, name: X-Api-Key }',
      '    EmailAuth: { type: apiKey, in: header, name: X-Auth-Email }',
      '    DigestAuth: { type: http, scheme: digest }',
      '    ApiKeyAuth: { type: apiKey, in: query, name: api_key }',
      '    CookieAuth: { type: apiKey, in: cookie, name: session }',
      '    OAuth:',
      '      type: oauth2',
      '      flows: { clientCredentials: { tokenUrl: https://auth.acme.example/token, scopes: { read: Read } } }',
      '    CodeAuth:',
      '      type: oauth2',
      '      flows:',
      '        authorizationCode:',
      '          authorizationUrl: https://auth.acme.example/authorize',
      '          tokenUrl: https://auth.acme.example/token',
      '          scopes: {}',
      ...(variant.rootSecurity === undefined ? [] : [`security: ${variant.rootSecurity}`]),
      'paths:',
      ...suffixes.flatMap((suffix) => [
        `  /pings${suffix}:`,
        '    get:',
        ...(variant.operationSecurity === undefined
          ? []
          : [`      security: ${variant.operationSecurity}`]),
        '      responses: { "204": { description: Pong. } }',
      ]),
      '',
    ].join('\n'),
  );
  writeFileSync(
    configPath,
    [
      ...(variant.configHead ?? []),
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      ...(variant.options.length === 0 ? [] : ['client_settings:', '  opts:', ...variant.options]),
      'targets:',
      '  typescript: { package_name: acme }',
      'resources:',
      ...(variant.isClientMethod === true
        ? ['  $client:', '    methods:', '      ping: get /pings']
        : [
            '  pings:',
            '    methods:',
            ...suffixes.map((suffix) => `      list${suffix}: get /pings${suffix}`),
          ]),
      '',
    ].join('\n'),
  );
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
    throw new Error('the security requirement fixture did not load');
  }
  const model = sdkModelBuilderService.build(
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
  return { model, diagnostics: collector.list() };
}

/**
 * Lists the security shapes the TypeScript writer refuses a model with.
 *
 * @param model - the SDK model.
 * @returns the `missingCredentialOption` shapes.
 */
function listSecurityShapes(model: ISdkModel): IUnwritableShape[] {
  return typeScriptWriter
    .findUnwritableShapes(model)
    .filter(({ kind }) => kind === UnwritableShapeKind.missingCredentialOption);
}

describe('a client that supplies no credential an operation requires (F11)', () => {
  it('refuses a spec requiring bearer when no option is bound, naming the operation and the scheme', async () => {
    const model = await buildModel({ rootSecurity: '[{ BearerAuth: [] }]', options: [] });

    const [shape, ...others] = listSecurityShapes(model);

    expect(others).toEqual([]);
    expect(shape?.owner).toBe('F11 (phase 2)');
    expect(shape?.description).toContain('pings.list');
    expect(shape?.description).toContain('BearerAuth');
    expect(shape?.description).toContain('security_scheme');
    expect(shape?.description).toContain('1 operation(s)');
    expect(shape?.specPointer).toBe('/paths/~1pings/get');
    expect(shape?.configKeyPath).toBe('client_settings.opts');
  });

  it('counts every operation but names only the first three as examples', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [],
      operationCount: 5,
    });

    const [shape, ...others] = listSecurityShapes(model);

    expect(others).toEqual([]);
    expect(shape?.description).toContain('5 operation(s)');
    expect(shape?.description).toContain(
      'for example method pings.list (one of: BearerAuth); method pings.list2 (one of: BearerAuth); method pings.list3 (one of: BearerAuth).',
    );
    expect(shape?.description).not.toContain('pings.list4');
  });

  it('names each scheme with no option once across many operations', async () => {
    const model = await buildModel({
      rootSecurity: '[{ KeyAuth: [], EmailAuth: [] }, { BearerAuth: [] }]',
      options: [],
      operationCount: 4,
    });

    const [shape, ...others] = listSecurityShapes(model);

    expect(others).toEqual([]);
    expect(shape?.description).toContain(
      'Schemes with no option: KeyAuth, EmailAuth, BearerAuth. Bind',
    );
  });

  it('refuses a method on the client the same way', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [],
      isClientMethod: true,
    });

    expect(listSecurityShapes(model)[0]?.description).toContain('client.ping');
  });

  it('builds the same spec once an option is bound to the scheme', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [tokenOption],
    });

    expect(listSecurityShapes(model)).toEqual([]);
  });

  it('refuses an operation whose own security replaces a root list the options satisfy', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }]',
      operationSecurity: '[{ KeyAuth: [] }]',
      options: [tokenOption],
    });

    expect(listSecurityShapes(model)[0]?.description).toContain('KeyAuth');
  });

  it('does not refuse an operation that lists no authentication as an alternative', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }]',
      operationSecurity: '[{ BearerAuth: [] }, {}]',
      options: [],
    });

    expect(listSecurityShapes(model)).toEqual([]);
  });

  it('does not refuse an operation whose own security is an empty list', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }]',
      operationSecurity: '[]',
      options: [],
    });

    expect(listSecurityShapes(model)).toEqual([]);
  });

  it('refuses an AND pair when only one half is bound, naming the missing half', async () => {
    const model = await buildModel({
      rootSecurity: '[{ KeyAuth: [], EmailAuth: [] }]',
      options: [keyOption],
    });

    const [shape] = listSecurityShapes(model);

    expect(shape?.description).toContain('EmailAuth');
  });

  it('builds an AND pair once both halves are bound', async () => {
    const model = await buildModel({
      rootSecurity: '[{ KeyAuth: [], EmailAuth: [] }]',
      options: [keyOption, emailOption],
    });

    expect(listSecurityShapes(model)).toEqual([]);
  });

  it('builds when one alternative of several is fully bound', async () => {
    const model = await buildModel({
      rootSecurity: '[{ KeyAuth: [], EmailAuth: [] }, { BearerAuth: [] }]',
      options: [tokenOption],
    });

    expect(listSecurityShapes(model)).toEqual([]);
  });

  it('refuses [{BearerAuth}, {Undefined}] when no option is bound: an undefined scheme is not no authentication', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }, { Undefined: [] }]',
      options: [],
    });

    const [shape] = listSecurityShapes(model);

    expect(shape?.description).toContain('Undefined');
  });

  it('raises Security/SchemeNotFound at the security list that names an undefined scheme', async () => {
    const { diagnostics } = await buildWithDiagnostics({
      operationSecurity: '[{ BearerAuth: [] }, { Undefined: [] }]',
      options: [tokenOption],
    });

    const found = diagnostics.filter(({ code }) => code === 'Security/SchemeNotFound');

    expect(found).toHaveLength(1);
    expect(found[0]?.severity).toBe(DiagnosticSeverity.error);
    expect(found[0]?.message).toContain('Undefined');
    expect(found[0]?.location.spec?.jsonPointer).toContain('/paths/~1pings/get/security');
  });

  it('raises Security/SchemeNotFound once for a root list that many operations inherit', async () => {
    const { diagnostics } = await buildWithDiagnostics({
      rootSecurity: '[{ Undefined: [] }]',
      options: [],
    });

    expect(diagnostics.filter(({ code }) => code === 'Security/SchemeNotFound')).toHaveLength(1);
  });

  it('builds [{BearerAuth}, {Undefined}] once BearerAuth is bound, apart from the SchemeNotFound error', async () => {
    const { model, diagnostics } = await buildWithDiagnostics({
      rootSecurity: '[{ BearerAuth: [] }, { Undefined: [] }]',
      options: [tokenOption],
    });

    expect(listSecurityShapes(model)).toEqual([]);
    expect(
      diagnostics
        .filter(({ severity }) => severity === DiagnosticSeverity.error)
        .map(({ code }) => code),
    ).toEqual(['Security/SchemeNotFound']);
  });

  it('refuses an operation only digest authenticates, though both digest options are bound', async () => {
    const model = await buildModel({
      rootSecurity: '[{ DigestAuth: [] }]',
      options: digestOptions,
    });

    const [shape, ...others] = listSecurityShapes(model);

    expect(others).toEqual([]);
    expect(shape?.owner).toBe('F11 (phase 2)');
    expect(shape?.description).toContain('pings.list (one of: DigestAuth)');
    expect(shape?.description).toContain(
      'Digest authentication is not written for TypeScript, so a client option bound to DigestAuth does not supply it',
    );
    expect(shape?.description).not.toContain('Schemes with no option');
  });

  it('refuses a digest scheme beside a bound bearer one, since the digest half cannot be sent', async () => {
    const model = await buildModel({
      rootSecurity: '[{ DigestAuth: [], BearerAuth: [] }]',
      options: [...digestOptions, tokenOption],
    });

    const [shape, ...others] = listSecurityShapes(model);

    expect(others).toEqual([]);
    expect(typeScriptWriter.findUnwritableShapes(model).map(({ kind }) => kind)).toEqual([
      UnwritableShapeKind.missingCredentialOption,
    ]);
    expect(shape?.description).toContain('pings.list (one of: DigestAuth + BearerAuth)');
    expect(shape?.description).toContain('does not supply it');
    expect(shape?.description).not.toContain('Schemes with no option');
  });

  it('names both what has no option and what digest cannot supply', async () => {
    const model = await buildModel({
      rootSecurity: '[{ DigestAuth: [], KeyAuth: [] }]',
      options: digestOptions,
    });

    const [shape] = listSecurityShapes(model);

    expect(shape?.description).toContain('Schemes with no option: KeyAuth.');
    expect(shape?.description).toContain('a client option bound to DigestAuth does not supply it');
  });

  it('builds an operation that offers digest or bearer once bearer is bound', async () => {
    const model = await buildModel({
      rootSecurity: '[{ DigestAuth: [] }, { BearerAuth: [] }]',
      options: [...digestOptions, tokenOption],
    });

    expect(listSecurityShapes(model)).toEqual([]);
  });

  it('does not refuse a spec that declares no security', async () => {
    const model = await buildModel({ options: [] });

    expect(listSecurityShapes(model)).toEqual([]);
  });
});

const perEndpointEdition = ['edition: 2026-01-30'];
const nullableTokenOption =
  '    token: { type: string, nullable: true, auth: { security_scheme: BearerAuth } }';
const nullableKeyOption =
  '    key: { type: string, nullable: true, auth: { security_scheme: KeyAuth } }';
const queryKeyOption = '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }';
const nullableQueryKeyOption =
  '    api_key: { type: string, nullable: true, auth: { security_scheme: ApiKeyAuth } }';

/** One written build: its SDK model, the diagnostics the build raised and the files written. */
interface IWrittenRequirementBuild extends IRequirementBuild {
  files: readonly IOutputFile[];
}

/**
 * Builds a variant's SDK model and writes it with the TypeScript writer.
 *
 * @param variant - the security lists, the options and the config head.
 * @returns the SDK model, the diagnostics and the written files.
 */
async function writeVariant(variant: IRequirementVariant): Promise<IWrittenRequirementBuild> {
  const build = await buildWithDiagnostics(variant);
  const files = await typeScriptWriter.write(build.model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  return { ...build, files };
}

/**
 * Reads one written file.
 *
 * @param files - the writer's output.
 * @param path - the POSIX path to find.
 * @returns the file's content.
 */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('per-endpoint security in TypeScript (F11 contract 5)', () => {
  it('edition 2026-01-30 writes __security: { bearerAuth: true } after ...options for an operation listing only BearerAuth', async () => {
    const { files } = await writeVariant({
      configHead: perEndpointEdition,
      rootSecurity: '[{ BearerAuth: [] }, { KeyAuth: [] }]',
      operationSecurity: '[{ BearerAuth: [] }]',
      options: [nullableTokenOption, nullableKeyOption],
    });

    expect(contentOf(files, 'src/resources/pings.ts').replace(/\s+/g, ' ')).toContain(
      "this._client.get('/pings', { ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), __security: { bearerAuth: true }, })",
    );
  });

  it('[{}, {ApiKeyAuth: []}] writes __security: [{}, { apiKeyAuth: true }]', async () => {
    const { files } = await writeVariant({
      configHead: perEndpointEdition,
      operationSecurity: '[{}, { ApiKeyAuth: [] }]',
      options: [nullableQueryKeyOption],
    });

    expect(contentOf(files, 'src/resources/pings.ts').replace(/\s+/g, ' ')).toContain(
      "{ ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), __security: [{}, { apiKeyAuth: true }], }",
    );
  });

  it('an operation with no effective security gets __security: {}', async () => {
    const { files } = await writeVariant({
      configHead: perEndpointEdition,
      options: [nullableTokenOption],
    });

    expect(contentOf(files, 'src/resources/pings.ts').replace(/\s+/g, ' ')).toContain(
      "{ ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), __security: {}, }",
    );
  });

  it('a scheme the spec does not define stays in its alternative, so it is never read as {}', async () => {
    const { files } = await writeVariant({
      configHead: perEndpointEdition,
      rootSecurity: '[{ BearerAuth: [] }, { Undefined: [] }]',
      options: [nullableTokenOption],
    });

    expect(contentOf(files, 'src/resources/pings.ts')).toContain(
      '__security: [{ bearerAuth: true }, { undefined: true }]',
    );
    expect(contentOf(files, 'src/internal/request-options.ts')).toContain(
      '__security?: SecurityRequirement',
    );
  });

  it('edition 2025-10-08 writes no __security, and the M1 e2e output is byte-identical', async () => {
    const variant = {
      rootSecurity: '[{ BearerAuth: [] }, { KeyAuth: [] }]',
      operationSecurity: '[{ BearerAuth: [] }]',
      options: [tokenOption, keyOption],
    };

    const unversioned = await writeVariant(variant);
    const legacy = await writeVariant({ ...variant, configHead: ['edition: 2025-10-08'] });

    expect(legacy.model.client.isPerEndpointSecurity).toBe(false);
    expect(legacy.files).toEqual(unversioned.files);
    const client = contentOf(legacy.files, 'src/client.ts');
    expect(client).toContain(
      'return buildHeaders([await this.bearerAuth(opts), await this.keyAuth(opts)]);',
    );
    expect(client).not.toContain('#selectHelpers');
    expect(client).not.toContain('authQuery');
    expect(client).toContain(
      "options.path,\n      // As the reference SDK does: a call's query is an object of named values.\n      options.query as Record<string, unknown> | null | undefined,\n      options.defaultBaseURL,\n    );",
    );
    expect(legacy.files.map(({ content }) => content).join('\n')).not.toContain('__security:');
    expect(contentOf(legacy.files, 'src/internal/request-options.ts')).not.toContain('__security');
  });

  it('per_endpoint_security: false writes the legacy output under edition 2026-01-30', async () => {
    const variant = { rootSecurity: '[{ BearerAuth: [] }]', options: [tokenOption] };

    const legacy = await writeVariant(variant);
    const optedOut = await writeVariant({
      ...variant,
      configHead: [...perEndpointEdition, 'settings: { per_endpoint_security: false }'],
    });

    expect(optedOut.files).toEqual(legacy.files);
  });

  it('two schemes under per-endpoint security build', async () => {
    const { model, files } = await writeVariant({
      configHead: perEndpointEdition,
      rootSecurity: '[{ BearerAuth: [] }, { KeyAuth: [] }]',
      options: [nullableTokenOption, nullableKeyOption],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain(
      '#selectHelpers(opts: FinalRequestOptions): ReadonlyMap<string, true | readonly string[]> {',
    );
    expect(client).toContain(
      "bearerAuth: { helper: 'bearerAuth', options: { token: this.token !== null } },",
    );
    expect(client).toContain("helpers.has('keyAuth') ? await this.keyAuth(opts) : undefined");
    expect(client).toContain('throw new Errors.AcmeError(');
  });

  it('a query API key builds, and authQuery returns { api_key: this.apiKey }', async () => {
    const { model, files } = await writeVariant({
      rootSecurity: '[{ ApiKeyAuth: [] }]',
      options: [queryKeyOption],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain(
      'protected async authQuery(opts: FinalRequestOptions): Promise<Record<string, string> | undefined> {\n    return { api_key: this.apiKey };\n  }',
    );
    expect(client).toContain('await this.authQuery(options)');
    expect(client).toContain('return buildHeaders([]);');
    const outcome = compileStrictly(files, temporaryDirectory, 'acme');
    expect(outcome.output).toBe('');
  });

  it('a cookie API key with a token name is not refused as unsupportedSecurityScheme (M5c task 509)', async () => {
    const model = await buildModel({
      rootSecurity: '[{ CookieAuth: [] }]',
      options: ['    session: { type: string, auth: { security_scheme: CookieAuth } }'],
    });

    const shapes = typeScriptWriter
      .findUnwritableShapes(model)
      .filter(({ kind }) => kind === UnwritableShapeKind.unsupportedSecurityScheme);
    expect(shapes).toEqual([]);
  });

  it('the generated SDK of a three-scheme per-endpoint config type-checks', async () => {
    const { model, files } = await writeVariant({
      configHead: perEndpointEdition,
      rootSecurity: '[{ KeyAuth: [], ApiKeyAuth: [] }, { BearerAuth: [] }, {}]',
      operationSecurity: '[{ ApiKeyAuth: [] }, { BearerAuth: [] }]',
      options: [nullableTokenOption, nullableKeyOption, nullableQueryKeyOption],
      operationCount: 2,
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(contentOf(files, 'src/client.ts')).toContain(
      "return { ...(helpers.has('apiKeyAuth') && this.apiKey !== null ? { api_key: this.apiKey } : {}) };",
    );
    const outcome = compileStrictly(files, temporaryDirectory, 'acme');
    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });

  it('edition 2026-01-30 raises no Config/NotYetHonoured for perEndpointSecurity', async () => {
    const { diagnostics } = await buildWithDiagnostics({
      configHead: perEndpointEdition,
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [tokenOption],
    });

    expect(diagnostics.filter(({ code }) => code === 'Config/NotYetHonoured')).toEqual([]);
  });
});

const clientIdOption =
  '    client_id: { type: string, nullable: true, auth: { security_scheme: OAuth, role: client_id } }';
const clientSecretOption =
  '    client_secret: { type: string, nullable: true, auth: { security_scheme: OAuth, role: client_secret } }';

describe('OAuth2 client credentials in TypeScript (F11 contract 6, task 45)', () => {
  it('an oauth2 clientCredentials config builds with clientId and clientSecret options, and copies internal/oauth.ts', async () => {
    const { model, files } = await writeVariant({
      rootSecurity: '[{ OAuth: [read] }]',
      options: [clientIdOption, clientSecretOption],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(files.map(({ path }) => path)).toContain('src/internal/oauth.ts');
    const client = contentOf(files, 'src/client.ts');
    // The config's own names, cased: `id` is a default initialism, so `client_id` is `clientID`
    // as `account_id` is `accountID` (F7 casing; the plan's `clientId` is UNCONFIRMED against it).
    expect(client).toContain('clientID?: string | null | undefined;');
    expect(client).toContain('clientSecret?: string | null | undefined;');
    expect(client).toContain("import { ClientCredentialsTokenManager } from './internal/oauth';");
    expect(client).toContain("tokenURL: 'https://auth.acme.example/token',");
    expect(client).toContain("const token = await this.#oAuthTokens.getToken(['read']);");
  });

  it('an SDK with no OAuth2 scheme ships no internal/oauth.ts', async () => {
    const { files } = await writeVariant({
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [tokenOption],
    });

    expect(files.map(({ path }) => path)).not.toContain('src/internal/oauth.ts');
    expect(contentOf(files, 'src/client.ts')).not.toContain('ClientCredentialsTokenManager');
  });

  it("an operation requiring {OAuth: [read]} writes __security: { oAuth: ['read'] }", async () => {
    const { model, files } = await writeVariant({
      configHead: perEndpointEdition,
      operationSecurity: '[{ OAuth: [read] }]',
      options: [clientIdOption, clientSecretOption],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(contentOf(files, 'src/resources/pings.ts').replace(/\s+/g, ' ')).toContain(
      "{ ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), __security: { oAuth: ['read'] }, }",
    );
    expect(contentOf(files, 'src/client.ts')).toContain(".get('oAuth');");
  });

  it('an authorizationCode-only scheme writes a bearer helper', async () => {
    const { model, files } = await writeVariant({
      rootSecurity: '[{ CodeAuth: [] }]',
      options: ['    code_token: { type: string, auth: { security_scheme: CodeAuth } }'],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(contentOf(files, 'src/client.ts')).toContain(
      `Authorization: \`Bearer \${this.codeToken}\``,
    );
    expect(files.map(({ path }) => path)).not.toContain('src/internal/oauth.ts');
  });

  it('the generated OAuth2 SDK type-checks', async () => {
    const { model, files } = await writeVariant({
      configHead: perEndpointEdition,
      rootSecurity: '[{ OAuth: [read] }, { KeyAuth: [] }]',
      operationSecurity: '[{ KeyAuth: [], OAuth: [read] }, { OAuth: [] }]',
      options: [
        nullableKeyOption,
        '    client_id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    client_secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
      ],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    const outcome = compileStrictly(files, temporaryDirectory, 'acme');
    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });

  it('a 2025-10-08 OAuth2 client writes #selectHelpers, and its token request carries no other credential', async () => {
    const { model, files } = await writeVariant({
      configHead: ['edition: 2025-10-08'],
      rootSecurity: '[{ KeyAuth: [] }, { OAuth: [read] }]',
      options: [keyOption, clientIdOption, clientSecretOption],
    });

    expect(model.client.isPerEndpointSecurity).toBe(false);
    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain('#selectHelpers(opts: FinalRequestOptions)');
    expect(client).toContain("helpers.has('keyAuth') ? await this.keyAuth(opts) : undefined");
    expect(client).not.toContain('await this.keyAuth(opts),');
    expect(contentOf(files, 'src/resources/pings.ts')).not.toContain('__security');
    // The guard is the structural proof; oauth.spec.ts proves on the runtime stand-in that the
    // token request's `__security: {}` sends no other credential.
    const outcome = compileStrictly(files, temporaryDirectory, 'acme');
    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });
});

describe('an option bound to a security scheme that also has a send_* transport (task 26 concern 7)', () => {
  it('a query key that also sends itself as the same query parameter is sent once, by its scheme (UNCONFIRMED)', async () => {
    const { model, files } = await writeVariant({
      configHead: perEndpointEdition,
      rootSecurity: '[{ ApiKeyAuth: [] }, {}]',
      options: [
        '    api_key: { type: string, nullable: true, send_as_query_param: api_key, auth: { security_scheme: ApiKeyAuth } }',
      ],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain('return this._options.defaultQuery;');
    expect(client.match(/api_key: this\.apiKey/g)).toHaveLength(1);
  });

  it('a transport that sends a bound option anywhere its scheme does not is refused as authBoundTransport', async () => {
    const model = await buildModel({
      rootSecurity: '[{ BearerAuth: [] }]',
      options: [
        '    token: { type: string, send_in_header: X-Token, auth: { security_scheme: BearerAuth } }',
      ],
    });

    const shapes = typeScriptWriter
      .findUnwritableShapes(model)
      .filter(({ kind }) => kind === UnwritableShapeKind.authBoundTransport);
    expect(shapes.map(({ owner, configKeyPath }) => [owner, configKeyPath])).toEqual([
      ['F11 (phase 2)', 'client_settings.opts.token.send_in_header'],
    ]);
  });
});
