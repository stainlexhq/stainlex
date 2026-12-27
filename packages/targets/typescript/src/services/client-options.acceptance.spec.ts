import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { importGeneratedClient } from './stub-server.spec-support.js';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-client-options-'));

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** One build of a config: its SDK model and what the writer wrote. */
interface IBuiltSdk {
  model: ISdkModel;
  files: readonly IOutputFile[];
}

/** A value these tests pass as a generated client's option. */
type GeneratedOptionValue = string | number | null;

/** A generated client, read through the option fields these tests check. */
interface IGeneratedClient {
  /** The resolved base URL. */
  baseURL: string;
  /** The resolved timeout of one attempt. */
  timeout: number;
  /** The resolved `api_version` option, when the config has one. */
  apiVersion?: string | null;
  /** The resolved `region` option, when the config has one. */
  region?: string | null;
  /** A copy with the options given overriding this client's (F10 contract 8). */
  withOptions(options: Record<string, GeneratedOptionValue>): IGeneratedClient;
}

/** A generated client class, built from string and number options. */
type GeneratedClientClass = new (options: Record<string, GeneratedOptionValue>) => IGeneratedClient;

/** The part of a generated `src/client.ts` these tests import: its classes, by name. */
type GeneratedClientModule = Record<string, GeneratedClientClass | undefined>;

/**
 * Builds the SDK model of a one-method API through the real pipeline, with the `client_settings`
 * lines given.
 *
 * @param clientSettings - the `client_settings` entries, each indented two spaces.
 * @param environmentLines - the `environments` lines; one production environment by default.
 * @returns the SDK model.
 */
async function buildModel(
  clientSettings: readonly string[],
  environmentLines: readonly string[] = ['environments: { production: https://api.acme.example }'],
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(
    specPath,
    [
      'openapi: 3.0.3',
      'info: { title: Pings, version: 1.0.0 }',
      'paths:',
      '  /pings:',
      '    get:',
      '      responses: { "204": { description: Pong. } }',
      '',
    ].join('\n'),
  );
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      ...environmentLines,
      'client_settings:',
      ...clientSettings,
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
    throw new Error('the client options fixture did not load');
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
 * Builds a one-method SDK's model and writes it with the TypeScript writer.
 *
 * @param clientSettings - the `client_settings` entries, each indented two spaces.
 * @param environmentLines - the `environments` lines; one production environment by default.
 * @returns the SDK model and the files the writer wrote.
 */
async function buildSdk(
  clientSettings: readonly string[],
  environmentLines?: readonly string[],
): Promise<IBuiltSdk> {
  const model = await buildModel(clientSettings, environmentLines);
  return { model, files: await typeScriptWriter.write(model, context) };
}

/**
 * Reads the written client file.
 *
 * @param files - the writer's output.
 * @returns the content of `src/client.ts`.
 */
function readClientFile(files: readonly IOutputFile[]): string {
  const file = files.find(({ path }) => path === 'src/client.ts');
  if (file === undefined) {
    throw new Error('src/client.ts was not written');
  }
  return file.content;
}

/**
 * Imports a written SDK's client class by name.
 *
 * @param files - the writer's output.
 * @param className - the client class to import.
 * @returns the class.
 */
async function importClientClass(
  files: readonly IOutputFile[],
  className: string,
): Promise<GeneratedClientClass> {
  const generated = await importGeneratedClient<GeneratedClientModule>(files, temporaryDirectory);
  const clientClass = generated[className];
  if (clientClass === undefined) {
    throw new Error(`src/client.ts exports no ${className}`);
  }
  return clientClass;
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

const versionOption = [
  '  opts:',
  '    api_version:',
  '      type: string',
  '      read_env: ACME_VERSION',
  '      default: v3',
];

describe('client keys and option values in TypeScript (F10 contracts 1 and 2)', () => {
  it('default_client_name acme_cloud names the class AcmeCloud', async () => {
    const { files } = await buildSdk(['  default_client_name: acme_cloud']);

    const client = readClientFile(files);
    expect(client).toContain('export class AcmeCloud {');
    expect(client).toContain('static AcmeCloud = this;');
    expect(client).toContain('throw new Errors.AcmeCloudError(');
    expectCompiles(files);
  });

  it('default_env_prefix acme_cloud reads ACME_CLOUD_BASE_URL, and read_env stays as written', async () => {
    const { files } = await buildSdk([
      '  default_env_prefix: acme_cloud',
      '  opts:',
      '    token: { type: string, read_env: ACME_TOKEN }',
    ]);

    const client = readClientFile(files);
    expect(client).toContain("baseURL = readEnv('ACME_CLOUD_BASE_URL'),");
    expect(client).toContain("token = readEnv('ACME_TOKEN'),");
    vi.stubEnv('ACME_CLOUD_BASE_URL', 'https://env.acme.example');
    const Acme = await importClientClass(files, 'Acme');
    expect(new Acme({ token: 't' }).baseURL).toBe('https://env.acme.example');
    expectCompiles(files);
  });

  it('default v3 resolves argument, then env, then v3', async () => {
    const { files } = await buildSdk(versionOption);

    expect(readClientFile(files)).toContain("apiVersion = readEnv('ACME_VERSION') ?? 'v3',");
    const Acme = await importClientClass(files, 'Acme');
    expect(new Acme({}).apiVersion).toBe('v3');
    vi.stubEnv('ACME_VERSION', 'v5');
    expect(new Acme({}).apiVersion).toBe('v5');
    expect(new Acme({ apiVersion: 'v9' }).apiVersion).toBe('v9');
    expectCompiles(files);
  });

  it('a description becomes the doc comment', async () => {
    const { files } = await buildSdk([
      ...versionOption,
      '      description: The API version every request is sent with; see @stainlex-slot docs.',
    ]);

    expect(readClientFile(files)).toContain(
      [
        '  /**',
        '   * The API version every request is sent with; see @stainlex-slot docs.',
        '   *',
        "   * Defaults to process.env['ACME_VERSION'].",
        '   */',
        '  apiVersion?: string | undefined;',
      ].join('\n'),
    );
    expectCompiles(files);
  });

  it('an option with a default never throws at construction, and a nullable one keeps an explicit null', async () => {
    const { files } = await buildSdk([
      '  opts:',
      '    api_version: { type: string, read_env: ACME_VERSION, default: v3, nullable: true }',
      '    region: { type: string, default: eu }',
    ]);

    const client = readClientFile(files);
    expect(client).toContain("apiVersion = readEnv('ACME_VERSION') ?? 'v3',");
    expect(client).toContain('apiVersion: string | null;');
    expect(client).toContain(
      "@param {string | null | undefined} [opts.apiVersion=process.env['ACME_VERSION'] ?? v3]",
    );
    expect(client).toContain('region: string;');
    expect(client).not.toContain('is missing');
    const Acme = await importClientClass(files, 'Acme');
    expect(new Acme({}).apiVersion).toBe('v3');
    expect(new Acme({ apiVersion: null }).apiVersion).toBeNull();
    expectCompiles(files);
  });

  it('a nullable option documents the null it falls back to, as its binding does', async () => {
    const { files } = await buildSdk([
      '  opts:',
      '    token: { type: string, read_env: ACME_TOKEN, nullable: true }',
    ]);

    const client = readClientFile(files);
    expect(client).toContain("token = readEnv('ACME_TOKEN') ?? null,");
    expect(client).toContain(
      "@param {string | null | undefined} [opts.token=process.env['ACME_TOKEN'] ?? null]",
    );
  });

  it('non-string defaults without read_env are written as literals and compile: integer 3, boolean false', async () => {
    const { files } = await buildSdk([
      '  opts:',
      '    retries: { type: integer, default: 3 }',
      '    verbose: { type: boolean, default: false }',
    ]);

    const client = readClientFile(files);
    expect(client).toContain('retries = 3,');
    expect(client).toContain('verbose = false,');
    expect(client).toContain('retries: number;');
    expectCompiles(files);
  });

  it.each(['number', 'integer', 'boolean'])(
    'lists a %s option that reads an environment variable for F10 (phase 2) rather than writing a client that does not compile (OD-14)',
    async (type) => {
      const model = await buildModel([
        '  opts:',
        `    level: { type: ${type}, read_env: ACME_LEVEL }`,
      ]);

      const shape = requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.nonStringEnvironmentOption,
      );
      expect(shape.owner).toBe('F10 (phase 2)');
      expect(shape.description).toBe(
        `option level: a ${type} option cannot read ACME_LEVEL, because converting an environment string is not sourced (UNCONFIRMED)`,
      );
    },
  );

  it('a required option still throws at construction, naming its variable', async () => {
    const { files } = await buildSdk([
      '  opts:',
      '    token: { type: string, read_env: ACME_TOKEN, description: The token. }',
    ]);

    const Acme = await importClientClass(files, 'Acme');
    expect(() => new Acme({})).toThrow(/The ACME_TOKEN environment variable is missing or empty/);
    expect(new Acme({ token: 't' }).baseURL).toBe('https://api.acme.example');
  });

  it.each([
    ['environment', /option environment: environment is already taken by the client constructor/],
    ['with_options', /option with_options: withOptions is already a member of the client class/],
    [
      'environmentURL',
      /option environmentURL: environmentURL is already taken by the client constructor/,
    ],
    ['opts', /option opts: opts is already taken by the client constructor/],
    ['log_env_name', /option log_env_name: logEnvName is already taken by the client constructor/],
    [
      'default_log_level',
      /option default_log_level: defaultLogLevel is already taken by the client constructor/,
    ],
    [
      'read_log_level',
      /option read_log_level: readLogLevel is already taken by the client constructor/,
    ],
    ['console', /option console: console is already taken by the client constructor/],
    [
      'dangerously_allow_browser',
      /option dangerously_allow_browser: dangerouslyAllowBrowser is already taken by the client constructor/,
    ],
    ['read_env', /option read_env: readEnv is already taken by the client constructor/],
    ['default_query', /option default_query: defaultQuery is already a member of the client class/],
    ['auth_query', /option auth_query: authQuery is already a member of the client class/],
    [
      'idempotency_header',
      /option idempotency_header: idempotencyHeader is already a member of the client class/,
    ],
    [
      'default_idempotency_key',
      /option default_idempotency_key: defaultIdempotencyKey is already a member of the client class/,
    ],
    [
      'default_headers',
      /option default_headers: defaultHeaders is already taken by the client constructor/,
    ],
    [
      'get_user_agent',
      /option get_user_agent: getUserAgent is already a member of the client class/,
    ],
    ['fetch_options', /option fetch_options: fetchOptions is already a member of the client class/],
    ['log_level', /option log_level: logLevel is already a member of the client class/],
    ['logger', /option logger: logger is already a member of the client class/],
  ])(
    'lists an option named %s as clientMemberCollision rather than writing a client that does not compile',
    async (optionName, description) => {
      const model = await buildModel([
        '  opts:',
        `    ${optionName}: { type: string, nullable: true }`,
      ]);

      const shape = requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.clientMemberCollision,
      );
      expect(shape.owner).toBe('F21 (phase 2)');
      expect(shape.description).toMatch(description);
    },
  );
});

describe('retry and timeout config values in TypeScript (F12 contract 1, M2a task 28)', () => {
  it('PT10M writes DEFAULT_TIMEOUT = 600000', async () => {
    const { files } = await buildSdk(['  default_timeout: PT10M']);

    const client = readClientFile(files);
    expect(client).toContain('static DEFAULT_TIMEOUT = 600000;');
    expect(client).toContain('[opts.timeout=600000]');
    const Acme = await importClientClass(files, 'Acme');
    expect(new Acme({}).timeout).toBe(600_000);
    expectCompiles(files);
  });

  it('default_retries {4, 1, 20} fill the three slots', async () => {
    const { files } = await buildSdk([
      '  default_retries:',
      '    max_retries: 4',
      '    initial_delay_seconds: 1',
      '    max_delay_seconds: 20',
    ]);

    const client = readClientFile(files);
    expect(client).toContain('this.maxRetries = opts.maxRetries ?? 4;');
    expect(client).toContain('const firstDelayMs = 1 * 1000;');
    expect(client).toContain('const ceilingMs = 20 * 1000;');
    expectCompiles(files);
  });
});

describe('the idempotency header in TypeScript (F12 contract 7, M2a task 29)', () => {
  it('idempotency.header Idempotency-Key fills the idempotencyHeader field', async () => {
    const { files } = await buildSdk(['  idempotency: { header: Idempotency-Key }']);

    expect(readClientFile(files)).toContain(
      "protected idempotencyHeader?: string = 'Idempotency-Key';",
    );
    expectCompiles(files);
  });

  it('without idempotency.header the field is declared with no value', async () => {
    const { files } = await buildSdk(acmeNameSetting);

    expect(readClientFile(files)).toContain('protected idempotencyHeader?: string;\n');
  });
});

describe('User-Agent and the platform headers in TypeScript (F18 contracts 9 and 10, M2a task 32)', () => {
  it('by default the client group sends Accept, User-Agent, the retry headers and the platform headers, in that order', async () => {
    const { model, files } = await buildSdk(acmeNameSetting);

    expect(model.client.isStainlessHeadersOmitted).toBe(false);
    expect(readClientFile(files)).toContain(
      // The default browser state, disallow, reads isRunningInBrowser too (M2c task 117).
      "import { getPlatformHeaders, isRunningInBrowser } from './internal/detect-platform';",
    );
    expect(readClientFile(files)).toMatch(
      /Accept: 'application\/json',\s+'User-Agent': this\.getUserAgent\(\),\s+'X-Stainless-Retry-Count': String\(retryCount\),\s+\.\.\.\(\(options\.timeout \?\? 0\) > 0 \?[\s\S]*?: \{\}\),\s+\.\.\.getPlatformHeaders\(\),/,
    );
  });

  it('omit_stainless_headers true drops the retry headers and the platform headers, keeps User-Agent, and compiles', async () => {
    const { files } = await buildSdk(['  omit_stainless_headers: true']);

    const client = readClientFile(files);
    expect(client).toContain("'User-Agent': this.getUserAgent(),");
    expect(client).not.toContain("'X-Stainless-Retry-Count':");
    expect(client).not.toContain("'X-Stainless-Timeout':");
    expect(client).not.toContain('getPlatformHeaders');
    expectCompiles(files);
  });

  it('a default header named User-Agent takes its place, one named X-Stainless-Lang follows the platform headers, and both compile', async () => {
    const { files } = await buildSdk([
      '  default_headers: { User-Agent: mine/1, X-Stainless-Lang: x }',
    ]);

    const client = readClientFile(files);
    expect(client).not.toContain('this.getUserAgent()');
    expect(client).toMatch(/Accept: 'application\/json',\s+'User-Agent': 'mine\/1',/);
    expect(client).toMatch(/\.\.\.getPlatformHeaders\(\),\s+'X-Stainless-Lang': 'x',/);
    expectCompiles(files);
  });
});

/**
 * Runs a construction that must throw, and returns what it threw.
 *
 * @param construct - builds a client.
 * @returns the error thrown.
 */
function captureConstructionError(construct: () => IGeneratedClient): Error {
  try {
    construct();
  } catch (thrown) {
    if (thrown instanceof Error) {
      return thrown;
    }
  }
  throw new Error('construction did not throw an Error');
}

/** A `client_settings` entry that changes nothing, for a config with no options. */
const acmeNameSetting = ['  default_client_name: acme'];

const twoEnvironments = [
  'environments:',
  '  production: https://api.acme.example',
  '  sandbox: https://sandbox.acme.example',
];

const regionEnvironments = [
  'environments:',
  '  production: https://{region}.api.acme.example',
  '  sandbox: https://sandbox.acme.example',
];

const regionOption = [
  '  opts:',
  '    region: { type: string, server_variable: region, nullable: true }',
];

describe('environments, server variables and withOptions in TypeScript (F10 contracts 3-5, 8, 9)', () => {
  it("region 'eu/1' fills as eu%2F1", async () => {
    const { model, files } = await buildSdk(regionOption, regionEnvironments);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    const Acme = await importClientClass(files, 'Acme');
    expect(new Acme({ region: 'eu/1' }).baseURL).toBe('https://eu%2F1.api.acme.example');
    expect(new Acme({ region: 'eu' }).withOptions({ region: 'us' }).baseURL).toBe(
      'https://us.api.acme.example',
    );
    expectCompiles(files);
  });

  it('a missing variable throws AcmeError', async () => {
    const { files } = await buildSdk(regionOption, regionEnvironments);

    const Acme = await importClientClass(files, 'Acme');
    const error = captureConstructionError(() => new Acme({}));
    expect(error.constructor.name).toBe('AcmeError');
    expect(error.message).toMatch(/region/);
    expect(new Acme({ environment: 'sandbox' }).baseURL).toBe('https://sandbox.acme.example');
    expect(new Acme({ baseURL: 'https://custom.acme.example' }).baseURL).toBe(
      'https://custom.acme.example',
    );
  });

  it('no environments builds, and new Acme() without a base URL throws', async () => {
    const { model, files } = await buildSdk(acmeNameSetting, []);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expectCompiles(files);
    const Acme = await importClientClass(files, 'Acme');
    const error = captureConstructionError(() => new Acme({}));
    expect(error.constructor.name).toBe('AcmeError');
    expect(error.message).toMatch(/ACME_BASE_URL/);
    const client = new Acme({ baseURL: 'https://custom.acme.example' });
    expect(client.withOptions({ timeout: 5 }).baseURL).toBe('https://custom.acme.example');
    vi.stubEnv('ACME_BASE_URL', 'https://env.acme.example');
    expect(new Acme({}).baseURL).toBe('https://env.acme.example');
  });

  it('hypeman-ts-22f83f9d ClientOptions#environment: one environment writes no environment option and no environments map, as H, I and G do', async () => {
    const { model, files } = await buildSdk(acmeNameSetting);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    const clientFile = readClientFile(files);
    expect(clientFile).not.toMatch(/\benvironment\?:/);
    expect(clientFile).not.toMatch(/\bconst environments\b|\btype Environment\b/);
    expect(clientFile).toContain("return this.baseURL !== 'https://api.acme.example';");
    expectCompiles(files);
    const Acme = await importClientClass(files, 'Acme');
    expect(new Acme({}).baseURL).toBe('https://api.acme.example');
    const custom = new Acme({ baseURL: 'https://custom.acme.example' });
    expect(custom.withOptions({ timeout: 5 }).baseURL).toBe('https://custom.acme.example');
    expect(new Acme({}).withOptions({ timeout: 5 }).baseURL).toBe('https://api.acme.example');
    vi.stubEnv('ACME_BASE_URL', 'https://env.acme.example');
    expect(new Acme({}).baseURL).toBe('https://env.acme.example');
  });

  it('hypeman-ts-22f83f9d Hypeman#getAPIList and #requestAPIList: an SDK with no pagination writes neither, nor the page imports, as H and I do', async () => {
    const { files } = await buildSdk(acmeNameSetting);

    const clientFile = readClientFile(files);
    expect(clientFile).not.toMatch(
      /\bgetAPIList\b|\brequestAPIList\b|\bPagePromise\b|\bAbstractPage\b|\bPagination\b/,
    );
    expectCompiles(files);
  });

  it('hypeman-ts-22f83f9d BaseHypeman: without enable_treeshaking the client class holds the request loop itself, with no Base<Client>, as H, I, G and OA cf810ed5 do', async () => {
    const { files } = await buildSdk(acmeNameSetting);

    expect(readClientFile(files)).toMatch(/^export class Acme \{$/m);
    expect(
      files.filter(({ content }) => /\bBaseAcme\b/.test(content)).map(({ path }) => path),
    ).toEqual([]);
    expectCompiles(files);
    const Acme = await importClientClass(files, 'Acme');
    expect(Object.getPrototypeOf(Acme)).toBe(Function.prototype);
  });

  it('one environment with a server variable fills it with no environment option', async () => {
    const { files } = await buildSdk(regionOption, [
      'environments:',
      '  production: https://{region}.api.acme.example',
    ]);

    expectCompiles(files);
    const Acme = await importClientClass(files, 'Acme');
    expect(new Acme({ region: 'eu' }).baseURL).toBe('https://eu.api.acme.example');
    expect(new Acme({ region: 'eu' }).withOptions({ region: 'us' }).baseURL).toBe(
      'https://us.api.acme.example',
    );
    expect(captureConstructionError(() => new Acme({})).constructor.name).toBe('AcmeError');
  });

  it('#baseURLOverridden compares with the first environment (LI a443d3c3 client.ts:607-609), and is true with none', async () => {
    const none = await buildSdk(acmeNameSetting, []);
    const two = await buildSdk(acmeNameSetting, twoEnvironments);

    expect(readClientFile(none.files)).toContain('return true;');
    expect(readClientFile(two.files)).toContain(
      "return this.baseURL !== environments[this._options.environment || 'production'];",
    );
  });

  it('withOptions on a sandbox client keeps sandbox and does not throw', async () => {
    const { files } = await buildSdk(acmeNameSetting, twoEnvironments);

    expectCompiles(files);
    const Acme = await importClientClass(files, 'Acme');
    const copy = new Acme({ environment: 'sandbox' }).withOptions({ timeout: 5 });
    expect(copy.baseURL).toBe('https://sandbox.acme.example');
    expect(copy.timeout).toBe(5);
    expect(copy).toBeInstanceOf(Acme);
  });

  it("withOptions({environment: 'production'}) drops the inherited baseURL", async () => {
    const { files } = await buildSdk(acmeNameSetting, twoEnvironments);

    const Acme = await importClientClass(files, 'Acme');
    const custom = new Acme({ baseURL: 'https://custom.acme.example' });
    expect(custom.withOptions({ environment: 'production' }).baseURL).toBe(
      'https://api.acme.example',
    );
    expect(custom.withOptions({ timeout: 5 }).baseURL).toBe('https://custom.acme.example');
    vi.stubEnv('ACME_BASE_URL', 'https://env.acme.example');
    expect(new Acme({}).withOptions({ environment: 'sandbox' }).baseURL).toBe(
      'https://sandbox.acme.example',
    );
  });

  it('the original is unchanged', async () => {
    const { files } = await buildSdk(acmeNameSetting, twoEnvironments);

    const Acme = await importClientClass(files, 'Acme');
    const original = new Acme({ baseURL: 'https://custom.acme.example', timeout: 7 });
    const copy = original.withOptions({ environment: 'sandbox', timeout: 5 });
    expect(copy).not.toBe(original);
    expect([original.baseURL, original.timeout]).toEqual(['https://custom.acme.example', 7]);
    const regionFiles = (await buildSdk(regionOption, regionEnvironments)).files;
    const RegionAcme = await importClientClass(regionFiles, 'Acme');
    const regional = new RegionAcme({ region: 'eu' });
    regional.withOptions({ region: 'us' });
    expect([regional.baseURL, regional.region]).toEqual(['https://eu.api.acme.example', 'eu']);
  });

  it('withOptions({ baseURL }) on a client built with an environment uses that baseURL (OD-21, UNCONFIRMED)', async () => {
    const { files } = await buildSdk(acmeNameSetting, twoEnvironments);

    const Acme = await importClientClass(files, 'Acme');
    const sandbox = new Acme({ environment: 'sandbox' });
    expect(sandbox.withOptions({ baseURL: 'https://custom.acme.example' }).baseURL).toBe(
      'https://custom.acme.example',
    );
    expect(sandbox.withOptions({ baseURL: null }).baseURL).toBe('https://sandbox.acme.example');
  });

  it('a protocol-relative environment is refused as protocolRelativeEnvironment (OD-21, UNCONFIRMED)', async () => {
    const model = await buildModel(acmeNameSetting, [
      'environments:',
      '  production: https://api.acme.example',
      '  edge: //edge.acme.example',
    ]);

    const shapes = typeScriptWriter
      .findUnwritableShapes(model)
      .filter(({ kind }) => kind === UnwritableShapeKind.protocolRelativeEnvironment);
    expect(shapes).toEqual([
      {
        kind: UnwritableShapeKind.protocolRelativeEnvironment,
        specPointer: null,
        configKeyPath: 'environments.edge',
        owner: 'F10 (phase 2)',
        description:
          'environment edge: //edge.acme.example is protocol-relative, and a request URL cannot be built from it without a base (UNCONFIRMED)',
        userPhrase: 'environment URLs that start with // are not supported',
      },
    ]);
  });
});
