import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatWithOptions } from 'node:util';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import {
  createStubServer,
  importGeneratedClient,
  type StubHandler,
} from './stub-server.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-authentication-'));

/** What one variant of the client's authentication is made of. */
interface IAuthenticationVariant {
  /** The `components.securitySchemes` entries, each indented four spaces. */
  schemes: readonly string[];
  /** The `client_settings.opts` entries, each indented four spaces. */
  options: readonly string[];
  /** Lines before `organization`, such as an `edition`. */
  configHead?: readonly string[];
  /** Lines inside the operation `get /pings`, such as its `security`, each indented six spaces. */
  operation?: readonly string[];
}

/** One build of a variant: its SDK model and what the writer wrote. */
interface IBuiltSdk {
  model: ISdkModel;
  files: readonly IOutputFile[];
}

const stubServer = createStubServer();

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds a one-method SDK whose client has the authentication a variant describes, through the
 * real pipeline.
 *
 * @param variant - the schemes, the options and the config head.
 * @returns the SDK model.
 */
async function buildModel(variant: IAuthenticationVariant): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(
    specPath,
    [
      'openapi: 3.0.3',
      'info: { title: Pings, version: 1.0.0 }',
      'components:',
      '  securitySchemes:',
      ...variant.schemes,
      'paths:',
      '  /pings:',
      '    get:',
      ...(variant.operation ?? []),
      '      responses: { "204": { description: Pong. } }',
      '',
    ].join('\n'),
  );
  writeFileSync(
    configPath,
    [
      ...(variant.configHead ?? []),
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'client_settings:',
      '  opts:',
      ...variant.options,
      'targets:',
      '  typescript: { package_name: acme }',
      'resources:',
      '  pings:',
      '    methods:',
      '      list: get /pings',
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
    throw new Error('the authentication fixture did not load');
  }
  return sdkModelBuilderService.build(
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
}

/**
 * Builds a variant's SDK model and writes it with the TypeScript writer.
 *
 * @param variant - the schemes, the options and the config head.
 * @returns the SDK model and the files the writer wrote.
 */
async function buildSdk(variant: IAuthenticationVariant): Promise<IBuiltSdk> {
  const model = await buildModel(variant);
  return { model, files: await typeScriptWriter.write(model, context) };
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
    throw new Error(`${path} was not written; written: ${files.map((f) => f.path).join(', ')}`);
  }
  return file.content;
}

/**
 * The headers a request carries whatever its credentials: the client's own `Accept` and
 * `User-Agent`, its retry visibility headers (F12 contract 8), its platform headers (F18 contract
 * 9), and what Node's `fetch` adds. Every other header the stub server records is reported, so a
 * stray credential shows.
 */
const nonCredentialHeaderNames: ReadonlySet<string> = new Set([
  'accept',
  'accept-encoding',
  'accept-language',
  'connection',
  'content-length',
  'content-type',
  'host',
  'sec-fetch-mode',
  'user-agent',
  'x-stainless-arch',
  'x-stainless-lang',
  'x-stainless-os',
  'x-stainless-package-version',
  'x-stainless-retry-count',
  'x-stainless-runtime',
  'x-stainless-runtime-version',
  'x-stainless-timeout',
]);

/** The part of a generated client's `pings` resource these tests call. */
interface IGeneratedPings {
  /** Sends the operation `get /pings` with the `__security` the method writes. */
  list(): PromiseLike<unknown>;
}

/** The part of a generated client these tests call. */
interface IGeneratedClient {
  /** Sends a `GET` to a path on the client's base URL. */
  get(path: string): PromiseLike<unknown>;
  /** The resource `pings`. */
  pings: IGeneratedPings;
}

/** The part of a generated `src/client.ts` these tests import. */
interface IGeneratedClientModule {
  /** The client class, `Acme`. */
  Acme: new (options: Record<string, string>) => IGeneratedClient;
}

/**
 * Writes a generated SDK to a fresh directory, imports its client and sends one request to the stub
 * server with the options given, so a test sees what a request carries rather than the code that
 * writes it.
 *
 * @param files - the writer's output.
 * @param options - the client's constructor options, besides its base URL.
 * @param send - sends the one request, `client.get('/probe')` unless given.
 * @returns every header the request carried except the non-credential ones, by lowercase name.
 */
async function sendHeaders(
  files: readonly IOutputFile[],
  options: Record<string, string>,
  send: (client: IGeneratedClient) => PromiseLike<unknown> = (client) => client.get('/probe'),
): Promise<Record<string, string>> {
  const generated = await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory);
  stubServer.reset(() => ({ body: {} }));
  await send(new generated.Acme({ ...options, baseURL: stubServer.baseUrl }));
  const [received = {}] = stubServer.receivedHeaders;
  return Object.fromEntries(
    Object.entries(received).flatMap(([name, value]) =>
      nonCredentialHeaderNames.has(name) || typeof value !== 'string' ? [] : [[name, value]],
    ),
  );
}

/** A logger for a generated client that records each line, its details printed in full. */
interface IRecordingLogger {
  lines: string[];
  error(message: string, ...rest: unknown[]): void;
  warn(message: string, ...rest: unknown[]): void;
  info(message: string, ...rest: unknown[]): void;
  debug(message: string, ...rest: unknown[]): void;
}

/** The part of a generated `src/client.ts` the logging tests import. */
interface ILoggedClientModule {
  /** The client class, `Acme`, built with its credentials, a logger and maybe a log level. */
  Acme: new (options: Record<string, string | IRecordingLogger>) => IGeneratedClient;
}

/** Builds a logger that records `<level> <message> <details>`, the details printed to any depth. */
function recordLines(): IRecordingLogger {
  const lines: string[] = [];
  const recordAt =
    (level: string) =>
    (message: string, ...rest: unknown[]): void => {
      lines.push(`${level} ${formatWithOptions({ depth: null }, message, ...rest)}`);
    };
  return {
    lines,
    error: recordAt('error'),
    warn: recordAt('warn'),
    info: recordAt('info'),
    debug: recordAt('debug'),
  };
}

/**
 * Sends one `GET /probe` from a generated SDK's client to the stub server with a recording logger,
 * the stub answering each request with `handler`'s reply, else `{}`.
 *
 * @param files - the writer's output.
 * @param options - the client's options besides its base URL and logger, such as `logLevel`.
 * @param handler - the stub's handler.
 * @returns the lines the client logged.
 */
async function sendLogged(
  files: readonly IOutputFile[],
  options: Record<string, string>,
  handler: StubHandler = () => ({ body: {} }),
): Promise<string[]> {
  const generated = await importGeneratedClient<ILoggedClientModule>(files, temporaryDirectory);
  const logger = recordLines();
  stubServer.reset(handler);
  await new generated.Acme({ ...options, baseURL: stubServer.baseUrl, logger }).get('/probe');
  return logger.lines;
}

/**
 * Asserts that a written SDK compiles as both kinds of consumer (R35).
 *
 * @param files - the writer's output.
 */
function expectCompiles(files: readonly IOutputFile[]): void {
  const outcome = compileStrictly(files, temporaryDirectory);

  expect(outcome.output).toBe('');
  expect(outcome.status).toBe(0);
}

const bearerScheme = ['    BearerAuth:', '      type: http', '      scheme: bearer'];
const tokenOption = '    token: { type: string, auth: { security_scheme: BearerAuth } }';
const apiKeyScheme = [
  '    KeyAuth:',
  '      type: apiKey',
  '      in: header',
  '      name: X-Api-Key',
];
const apiKeyOption = '    api_key: { type: string, auth: { security_scheme: KeyAuth } }';
const basicScheme = ['    BasicAuth:', '      type: http', '      scheme: basic'];
/**
 * An API key in a cookie, named as `promptingcompany/sdk-typescript` `client.ts:375-380@37288de`
 * names it (M5c task 509).
 *
 * @param name - the cookie name.
 * @returns the scheme's `components.securitySchemes` lines.
 */
function cookieScheme(name: string): string[] {
  return ['    cookieAuth:', '      type: apiKey', '      in: cookie', `      name: ${name}`];
}
const sessionTokenOption =
  '    session_token: { type: string, nullable: true, auth: { security_scheme: cookieAuth } }';
const basicOptions = [
  '    username: { type: string, auth: { security_scheme: BasicAuth, role: username } }',
  '    password: { type: string, auth: { security_scheme: BasicAuth, role: password } }',
];

describe('authentication in TypeScript (F11, F10)', () => {
  it('a scheme keyword replaces Bearer', async () => {
    const { files } = await buildSdk({
      schemes: [...bearerScheme, '      x-stainless-auth: { scheme_keyword: Token }'],
      options: [tokenOption],
    });

    expect(contentOf(files, 'src/client.ts')).toContain(
      `return buildHeaders([{ Authorization: \`Token \${this.token}\` }]);`,
    );
    expect(await sendHeaders(files, { token: 'abc' })).toEqual({ authorization: 'Token abc' });
    expectCompiles(files);
  });

  it('regression guard: a bearer scheme without a keyword sends Authorization: Bearer <value>', async () => {
    const { files } = await buildSdk({ schemes: bearerScheme, options: [tokenOption] });

    expect(contentOf(files, 'src/client.ts')).toContain(
      `return buildHeaders([{ Authorization: \`Bearer \${this.token}\` }]);`,
    );
  });

  it('basic with disable_base64 sends Basic u:p', async () => {
    const { files } = await buildSdk({
      schemes: [...basicScheme, '      x-stainless-auth: { disable_base64: true }'],
      options: basicOptions,
    });

    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain(
      `return buildHeaders([{ Authorization: \`Basic \${this.username}:\${this.password}\` }]);`,
    );
    expect(client).not.toContain('toBase64');
    expect(await sendHeaders(files, { username: 'u', password: 'p' })).toEqual({
      authorization: 'Basic u:p',
    });
    expectCompiles(files);
  });

  it('basic sends Basic base64(u:p), with the keyword replaced by scheme_keyword', async () => {
    const { files } = await buildSdk({
      schemes: [...basicScheme, '      x-stainless-auth: { scheme_keyword: Credentials }'],
      options: basicOptions,
    });

    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain(
      `return buildHeaders([{ Authorization: \`Credentials \${toBase64(\`\${this.username}:\${this.password}\`)}\` }]);`,
    );
    expect(client).toContain("import { toBase64 } from './internal/utils/base64';");
    expect(contentOf(files, 'src/internal/utils/base64.ts')).toContain('export const toBase64');
    expect(await sendHeaders(files, { username: 'u', password: 'p' })).toEqual({
      authorization: 'Credentials dTpw',
    });
    expectCompiles(files);
  });

  it('an apiKey header scheme sends X-Api-Key', async () => {
    const { files } = await buildSdk({ schemes: apiKeyScheme, options: [apiKeyOption] });

    expect(contentOf(files, 'src/client.ts')).toContain(
      "return buildHeaders([{ 'X-Api-Key': this.apiKey }]);",
    );
    expectCompiles(files);
  });

  it('a scheme and an option both named api_key send the header inline beside the apiKey field (one scheme, H-M7 9), and the SDK compiles', async () => {
    const { files } = await buildSdk({
      schemes: ['    api_key:', '      type: apiKey', '      in: header', '      name: X-Api-Key'],
      options: ['    api_key: { type: string, auth: { security_scheme: api_key } }'],
    });

    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain('apiKey: string;');
    expect(client).toContain("return buildHeaders([{ 'X-Api-Key': this.apiKey }]);");
    expect(await sendHeaders(files, { apiKey: 'k' })).toEqual({ 'x-api-key': 'k' });
    expectCompiles(files);
  });

  it('bearer and apiKey both supplied send both headers before 2026-01-30', async () => {
    const { model, files } = await buildSdk({
      schemes: [...bearerScheme, ...apiKeyScheme],
      options: [tokenOption, apiKeyOption],
    });

    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain(
      'return buildHeaders([await this.bearerAuth(opts), await this.keyAuth(opts)]);',
    );
    expect(await sendHeaders(files, { token: 'abc', apiKey: 'k' })).toEqual({
      authorization: 'Bearer abc',
      'x-api-key': 'k',
    });
    expect(model.client.isPerEndpointSecurity).toBe(false);
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expectCompiles(files);
  });

  it('several schemes under per-endpoint security (edition 2026-01-30) build (protocol task 43)', async () => {
    const model = await buildModel({
      configHead: ['edition: 2026-01-30'],
      schemes: [...bearerScheme, ...apiKeyScheme],
      options: [tokenOption, apiKeyOption],
    });

    expect(model.client.isPerEndpointSecurity).toBe(true);
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  });

  it('a nullable option is optional and sends nothing when unset', async () => {
    const { files } = await buildSdk({
      schemes: bearerScheme,
      options: [
        '    token: { type: string, nullable: true, auth: { security_scheme: BearerAuth } }',
      ],
    });

    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain('token: string | null;');
    expect(client).toContain(
      `return buildHeaders([{ Authorization: this.token === null ? undefined : \`Bearer \${this.token}\` }]);`,
    );
    expect(client).not.toContain('option is missing');
    expectCompiles(files);
  });

  it('regression guard: a required option that resolves to no value fails at construction naming its variable', async () => {
    const { files } = await buildSdk({
      schemes: bearerScheme,
      options: [
        '    token: { type: string, read_env: ACME_TOKEN, auth: { security_scheme: BearerAuth } }',
      ],
    });

    expect(contentOf(files, 'src/client.ts')).toContain(
      'The ACME_TOKEN environment variable is missing or empty',
    );
  });

  it.each([
    [
      'bearer and basic, which both write Authorization',
      [...bearerScheme, ...basicScheme],
      [tokenOption, ...basicOptions],
    ],
    [
      'two apiKey headers that differ only by case',
      [
        ...apiKeyScheme,
        '    OtherKey:',
        '      type: apiKey',
        '      in: header',
        '      name: x-api-key',
      ],
      [apiKeyOption, '    other_key: { type: string, auth: { security_scheme: OtherKey } }'],
    ],
  ])(
    'lists %s for F11 (phase 2) with per-endpoint security off',
    async (_label, schemes, options) => {
      const model = await buildModel({ schemes, options });

      const shapes = typeScriptWriter.findUnwritableShapes(model);
      const shape = requireShape(shapes, UnwritableShapeKind.duplicateAuthHeader);
      expect(shape.owner).toBe('F11 (phase 2)');
      expect(shape.description).toContain('same header');
    },
  );

  it('skips a digest scheme: no refusal, no header, and the SDK compiles', async () => {
    const { model, files } = await buildSdk({
      schemes: [...bearerScheme, '    DigestAuth:', '      type: http', '      scheme: digest'],
      options: [
        tokenOption,
        '    user: { type: string, auth: { security_scheme: DigestAuth, role: username } }',
        '    pass: { type: string, auth: { security_scheme: DigestAuth, role: password } }',
      ],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(await sendHeaders(files, { token: 'abc', user: 'u', pass: 'p' })).toEqual({
      authorization: 'Bearer abc',
    });
    expectCompiles(files);
  });

  it.each([
    [
      'an option named like a scheme helper: bearer_auth beside the scheme BearerAuth',
      bearerScheme,
      ['    bearer_auth: { type: string, auth: { security_scheme: BearerAuth } }'],
      /option bearer_auth: bearerAuth is already a member of the client class/,
    ],
    [
      'two schemes with one helper name: key and key_auth',
      [
        '    key:',
        '      type: apiKey',
        '      in: header',
        '      name: X-Key-A',
        '    key_auth:',
        '      type: apiKey',
        '      in: header',
        '      name: X-Key-B',
      ],
      [
        '    first: { type: string, auth: { security_scheme: key } }',
        '    second: { type: string, auth: { security_scheme: key_auth } }',
      ],
      /security scheme key_auth: keyAuth is already a member of the client class/,
    ],
    [
      'an option named like a member of the client base: fetch',
      bearerScheme,
      [tokenOption, '    fetch: { type: string }'],
      /option fetch: fetch is already a member of the client class/,
    ],
  ])(
    'lists %s rather than writing a client that does not compile',
    async (_label, schemes, options, description) => {
      const model = await buildModel({ schemes, options });

      const shape = requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.clientMemberCollision,
      );
      expect(shape.owner).toBe('F21 (phase 2)');
      expect(shape.description).toMatch(description);
    },
  );

  it('an option named replay_with_fresh_token is taken beside an OAuth2 client-credentials scheme, which writes the token replay (task 44 review I1)', async () => {
    const model = await buildModel({
      schemes: [
        '    OAuth:',
        '      type: oauth2',
        '      flows: { clientCredentials: { tokenUrl: https://auth.acme.example/token, scopes: {} } }',
      ],
      options: [
        '    id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
        '    replay_with_fresh_token: { type: string }',
      ],
    });

    const shape = requireShape(
      typeScriptWriter.findUnwritableShapes(model),
      UnwritableShapeKind.clientMemberCollision,
    );
    expect(shape.description).toMatch(
      /option replay_with_fresh_token: replayWithFreshToken is already a member of the client class/,
    );
  });

  it('an option named replay_with_fresh_token is free without an OAuth2 client-credentials scheme', async () => {
    const model = await buildModel({
      schemes: bearerScheme,
      options: [tokenOption, '    replay_with_fresh_token: { type: string }'],
    });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  });

  it('lists an apiKey scheme given a scheme_keyword rather than dropping the keyword', async () => {
    const model = await buildModel({
      schemes: [...apiKeyScheme, '      x-stainless-auth: { scheme_keyword: Token }'],
      options: [apiKeyOption],
    });

    const shape = requireShape(
      typeScriptWriter.findUnwritableShapes(model),
      UnwritableShapeKind.misplacedAuthKey,
    );
    expect(shape.description).toContain('x-stainless-auth');
    expect(typeScriptWriter.findUnwritableShapes(model).map(({ kind }) => kind)).toEqual([
      UnwritableShapeKind.misplacedAuthKey,
    ]);
  });

  it('an OAuth2 client-credentials scheme raises no unsupportedSecurityScheme', async () => {
    const oAuthModel = await buildModel({
      schemes: [
        '    OAuth:',
        '      type: oauth2',
        '      flows: { clientCredentials: { tokenUrl: https://auth.acme.example/token, scopes: {} } }',
      ],
      options: [
        '    id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
      ],
    });

    expect(typeScriptWriter.findUnwritableShapes(oAuthModel)).toEqual([]);
  });

  it('an API key in a cookie sends the cookie name as a header from its option when set, and nothing when unset', async () => {
    const { model, files } = await buildSdk({
      schemes: cookieScheme('better-auth.session_token'),
      options: [sessionTokenOption],
    });

    const client = contentOf(files, 'src/client.ts');
    expect(client).toContain('sessionToken: string | null;');
    expect(client).toContain(
      "return buildHeaders([{ 'better-auth.session_token': this.sessionToken }]);",
    );
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(await sendHeaders(files, { sessionToken: 'tok' })).toEqual({
      'better-auth.session_token': 'tok',
    });
    expect(await sendHeaders(files, {})).toEqual({});
    expectCompiles(files);
  });

  it('an API key in a cookie is *** in a debug log', async () => {
    const { files } = await buildSdk({
      schemes: cookieScheme('better-auth.session_token'),
      options: [sessionTokenOption],
    });

    const lines = await sendLogged(files, { sessionToken: 's3ssion', logLevel: 'debug' });

    expect(contentOf(files, 'src/client.ts')).toContain(
      "#redactedLogNames: RedactedLogNames = { headers: ['better-auth.session_token'], queries: [] };",
    );
    expect(stubServer.receivedHeaders[0]?.['better-auth.session_token']).toBe('s3ssion');
    expect(lines.join(' ')).toContain("'better-auth.session_token': '***'");
    expect(lines.join(' ')).not.toContain('s3ssion');
  });

  it('an API key in a cookie is sent by its helper in scheme declaration order', async () => {
    const { files } = await buildSdk({
      schemes: [...cookieScheme('better-auth.session_token'), ...bearerScheme, ...apiKeyScheme],
      options: [sessionTokenOption, tokenOption, apiKeyOption],
    });

    expect(contentOf(files, 'src/client.ts')).toContain(
      'return buildHeaders([await this.cookieAuth(opts), await this.bearerAuth(opts), await this.keyAuth(opts)]);',
    );
    expect(await sendHeaders(files, { sessionToken: 'tok', token: 'abc', apiKey: 'k' })).toEqual({
      'better-auth.session_token': 'tok',
      authorization: 'Bearer abc',
      'x-api-key': 'k',
    });
  });

  it('a cookie name that is not an HTTP header token stays refused as unsupportedSecurityScheme', async () => {
    const model = await buildModel({
      schemes: cookieScheme('bad name'),
      options: [sessionTokenOption],
    });

    expect(
      typeScriptWriter
        .findUnwritableShapes(model)
        .map(({ kind, owner, specPointer, description }) => [
          kind,
          owner,
          specPointer,
          description,
        ]),
    ).toEqual([
      [
        UnwritableShapeKind.unsupportedSecurityScheme,
        'F11 (phase 2)',
        '/components/securitySchemes/cookieAuth',
        'security scheme cookieAuth: its cookie name "bad name" is sent as a header name, and it is not an HTTP token',
      ],
    ]);
  });

  it('ACME_LOG=debug logs, and logLevel off logs nothing (F18 contract 8)', async () => {
    const { files } = await buildSdk({ schemes: bearerScheme, options: [tokenOption] });
    vi.stubEnv('ACME_LOG', 'debug');

    const fromEnvironment = await sendLogged(files, { token: 'abc' });
    const silenced = await sendLogged(files, { token: 'abc', logLevel: 'off' });
    vi.unstubAllEnvs();

    expect(contentOf(files, 'src/client.ts')).toContain("const logEnvName = 'ACME_LOG';");
    expect(
      files.filter(({ content }) => content.includes('STAINLEX_')).map(({ path }) => path),
    ).toEqual([]);
    expect(fromEnvironment[0]).toMatch(/^debug \[log_\d+\] sending request /);
    expect(silenced).toEqual([]);
  });

  it('a basic-auth debug log has no credential (Review Focus 5)', async () => {
    const { files } = await buildSdk({ schemes: basicScheme, options: basicOptions });

    const lines = await sendLogged(files, {
      username: 'alice',
      password: 's3cret',
      logLevel: 'debug',
    });

    expect(stubServer.receivedHeaders[0]?.authorization).toBe(`Basic ${btoa('alice:s3cret')}`);
    expect(lines.join(' ')).toContain("authorization: '***'");
    expect(lines.join(' ')).not.toContain('s3cret');
    expect(lines.join(' ')).not.toContain(btoa('alice:s3cret'));
    expectCompiles(files);
  });

  it('a query API key is *** in the logged URL (Review Focus 5)', async () => {
    const { files } = await buildSdk({
      schemes: ['    KeyAuth:', '      type: apiKey', '      in: query', '      name: api_key'],
      options: [apiKeyOption],
    });

    const lines = await sendLogged(files, { apiKey: 'q5ecret', logLevel: 'debug' });

    expect(stubServer.received[0]?.url).toBe('/probe?api_key=q5ecret');
    expect(contentOf(files, 'src/client.ts')).toContain(
      "#redactedLogNames: RedactedLogNames = { headers: [], queries: ['api_key'] };",
    );
    expect(lines.join(' ')).toContain('/probe?api_key=***');
    expect(lines.join(' ')).not.toContain('q5ecret');
  });

  it('an OAuth2 token request log has no credential (OD-37)', async () => {
    const { files } = await buildSdk({
      schemes: [
        '    OAuth:',
        '      type: oauth2',
        '      flows: { clientCredentials: { tokenUrl: /oauth/token, scopes: {} } }',
      ],
      options: [
        '    client_id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    client_secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
      ],
    });

    const lines = await sendLogged(
      files,
      { clientID: 'cid', clientSecret: 'c5ecret', logLevel: 'debug' },
      (request) =>
        request.url === '/oauth/token'
          ? { body: { access_token: 't0ken_abc', token_type: 'bearer', expires_in: 3600 } }
          : { body: {} },
    );

    expect(stubServer.received.map(({ url }) => url)).toEqual(['/oauth/token', '/probe']);
    expect(lines.filter((line) => line.includes('sending request'))).toHaveLength(2);
    expect(lines.join(' ')).not.toContain('c5ecret');
    expect(lines.join(' ')).not.toContain(btoa('cid:c5ecret'));
    expect(lines.join(' ')).not.toContain('t0ken_abc');
  });
});

describe('two schemes on one header under per-endpoint security (F11, ON-5, task 508)', () => {
  const sharedHeaderSchemes = [
    '    FirstAuth:',
    '      type: http',
    '      scheme: bearer',
    '    SecondAuth:',
    '      type: http',
    '      scheme: bearer',
  ];
  const sharedHeaderOptions = [
    '    first: { type: string, nullable: true, auth: { security_scheme: FirstAuth } }',
    '    second: { type: string, nullable: true, auth: { security_scheme: SecondAuth } }',
  ];
  const perEndpoint = ['edition: 2026-01-30'];

  it('are written, and the SDK compiles', async () => {
    const { model, files } = await buildSdk({
      configHead: perEndpoint,
      schemes: sharedHeaderSchemes,
      options: sharedHeaderOptions,
    });

    expect(model.client.isPerEndpointSecurity).toBe(true);
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(contentOf(files, 'src/client.ts')).toMatch(
      /return buildHeaders\(\[\s*helpers\.has\('firstAuth'\) \? await this\.firstAuth\(opts\) : undefined,\s*helpers\.has\('secondAuth'\) \? await this\.secondAuth\(opts\) : undefined,?\s*\]\);/,
    );
    expectCompiles(files);
  });

  it('a method naming only one scheme sends only its header, though the other is set', async () => {
    const buildNaming = (scheme: string): Promise<IBuiltSdk> =>
      buildSdk({
        configHead: perEndpoint,
        schemes: sharedHeaderSchemes,
        options: sharedHeaderOptions,
        operation: [`      security: [{ ${scheme}: [] }]`],
      });
    const [second, first] = await Promise.all([
      buildNaming('SecondAuth'),
      buildNaming('FirstAuth'),
    ]);
    const listPings = (client: IGeneratedClient): PromiseLike<unknown> => client.pings.list();
    const credentials = { first: 'first', second: 'second' };

    expect(contentOf(second.files, 'src/resources/pings.ts')).toContain(
      '__security: { secondAuth: true }',
    );
    expect(await sendHeaders(second.files, credentials, listPings)).toEqual({
      authorization: 'Bearer second',
    });
    expect(await sendHeaders(first.files, credentials, listPings)).toEqual({
      authorization: 'Bearer first',
    });
  });

  it.each([
    [
      'bearer and basic (the Finch pair)',
      [...bearerScheme, ...basicScheme],
      [tokenOption, ...basicOptions],
    ],
    [
      'bearer and OAuth2 client credentials (the keycard pair)',
      [
        ...bearerScheme,
        '    OAuth:',
        '      type: oauth2',
        '      flows: { clientCredentials: { tokenUrl: /oauth/token, scopes: {} } }',
      ],
      [
        tokenOption,
        '    client_id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    client_secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
      ],
    ],
  ])('%s are written, and the SDK compiles', async (_label, schemes, options) => {
    const { model, files } = await buildSdk({ configHead: perEndpoint, schemes, options });

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expectCompiles(files);
  });

  it('bearer beside OAuth2 client credentials: a request without __security fetches one token and sends it, the later scheme', async () => {
    const { files } = await buildSdk({
      configHead: perEndpoint,
      schemes: [
        ...bearerScheme,
        '    OAuth:',
        '      type: oauth2',
        '      flows: { clientCredentials: { tokenUrl: /oauth/token, scopes: {} } }',
      ],
      options: [
        tokenOption,
        '    client_id: { type: string, auth: { security_scheme: OAuth, role: client_id } }',
        '    client_secret: { type: string, auth: { security_scheme: OAuth, role: client_secret } }',
      ],
    });

    await sendLogged(files, { token: 'abc', clientID: 'cid', clientSecret: 'cs' }, (request) =>
      request.url === '/oauth/token'
        ? { body: { access_token: 't0ken', token_type: 'bearer', expires_in: 3600 } }
        : { body: {} },
    );

    expect(stubServer.received.map(({ url }) => url)).toEqual(['/oauth/token', '/probe']);
    expect(stubServer.receivedHeaders[1]?.authorization).toBe('Bearer t0ken');
  });

  it('a method with security: [] passes __security: {} and sends no credential', async () => {
    const { files } = await buildSdk({
      configHead: perEndpoint,
      schemes: sharedHeaderSchemes,
      options: sharedHeaderOptions,
      operation: ['      security: []'],
    });

    expect(contentOf(files, 'src/resources/pings.ts')).toContain('__security: {}');
    expect(
      await sendHeaders(files, { first: 'first', second: 'second' }, (client) =>
        client.pings.list(),
      ),
    ).toEqual({});
  });

  it('a request without __security sends the later scheme, or the earlier when the later is unset', async () => {
    const { files } = await buildSdk({
      configHead: perEndpoint,
      schemes: sharedHeaderSchemes,
      options: sharedHeaderOptions,
    });

    expect(await sendHeaders(files, { first: 'first', second: 'second' })).toEqual({
      authorization: 'Bearer second',
    });
    expect(await sendHeaders(files, { first: 'first' })).toEqual({
      authorization: 'Bearer first',
    });
  });

  it('an alternative requiring both schemes together is still refused', async () => {
    const model = await buildModel({
      configHead: perEndpoint,
      schemes: sharedHeaderSchemes,
      options: sharedHeaderOptions,
      operation: ['      security: [{ FirstAuth: [], SecondAuth: [] }]'],
    });

    const shape = requireShape(
      typeScriptWriter.findUnwritableShapes(model),
      UnwritableShapeKind.duplicateAuthHeader,
    );
    expect(shape.owner).toBe('F11 (phase 2)');
    expect(shape.description).toContain('same header');
    expect(shape.description).toContain('FirstAuth + SecondAuth');
  });

  it('two API keys in one query parameter are still refused', async () => {
    const model = await buildModel({
      configHead: perEndpoint,
      schemes: [
        '    FirstKey:',
        '      type: apiKey',
        '      in: query',
        '      name: key',
        '    SecondKey:',
        '      type: apiKey',
        '      in: query',
        '      name: key',
      ],
      options: [
        '    first: { type: string, auth: { security_scheme: FirstKey } }',
        '    second: { type: string, auth: { security_scheme: SecondKey } }',
      ],
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.duplicateAuthHeader,
      ).description,
    ).toContain('same query parameter');
  });

  it('with per-endpoint security off they are still refused', async () => {
    const model = await buildModel({
      schemes: sharedHeaderSchemes,
      options: sharedHeaderOptions,
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.duplicateAuthHeader,
      ).description,
    ).toContain('same header');
  });
});
