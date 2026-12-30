import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, FailOnThreshold } from '@stainlex/diagnostics';
import { type IAssistProvider, InitYamlEmitterService } from '@stainlex/bootstrap';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { InitConfigInvalidException } from '../exceptions/init-config-invalid.exception.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';
import { CryptoRandom } from './crypto.random.js';
import { SystemClock } from './system.clock.js';

const petstoreSpec = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/petstore-swagger2/openapi3.yaml', import.meta.url),
);

const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-init-'));

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
});

/** An empty directory, optionally holding a spec file named `openapi.yml`. */
function createDirectory(name: string, specText: string | null): string {
  const directory = join(temporaryRoot, name);
  mkdirSync(directory, { recursive: true });
  if (specText !== null) {
    writeFileSync(join(directory, 'openapi.yml'), specText);
  }
  return directory;
}

/** A directory holding the Petstore spec as `openapi.yml`. */
function createPetstoreDirectory(name: string): string {
  const directory = createDirectory(name, null);
  cpSync(petstoreSpec, join(directory, 'openapi.yml'));
  return directory;
}

function createCore(assistProviders: IAssistProvider[] = []): IStainlexCore {
  return createStainlexCore({
    clock: new SystemClock(),
    random: new CryptoRandom(),
    assistProviders,
  });
}

function requestFor(directory: string): IInitRequest {
  return {
    startDirectory: directory,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.error,
    isTestStepSkipped: false,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
    org: null,
    from: null,
    apiName: null,
    isDirtyAllowed: false,
  };
}

/** The config text without its whole-line comments. */
function stripComments(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
}

function countErrors(outcome: IInitOutcome): number {
  return outcome.diagnostics.filter(
    ({ severity }) =>
      severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
  ).length;
}

/** A spec with `GET /accounts`, `GET /accounts/{id}`, `POST /accounts` and a list that fits no scheme. */
const accountsSpec = [
  'openapi: 3.0.3',
  'info: { title: Accounts, version: 1.0.0 }',
  'paths:',
  '  /accounts:',
  '    get:',
  '      responses:',
  "        '200': { description: ok, content: { application/json: { schema: { type: array, items: { $ref: '#/components/schemas/Account' } } } } }",
  '    post:',
  '      responses:',
  "        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Account' } } } }",
  '  /accounts/{id}:',
  '    get:',
  '      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]',
  '      responses:',
  "        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Account' } } } }",
  'components:',
  '  schemas:',
  '    Account: { type: object, properties: { id: { type: string } } }',
  '',
].join('\n');

describe('InitCommandService', () => {
  it('writes a config and a workspace file for the Petstore that lint passes with 0 Errors', async () => {
    const directory = createPetstoreDirectory('petstore');

    const outcome = await createCore().init(requestFor(directory));

    expect(countErrors(outcome)).toBe(0);
    expect(outcome).toMatchObject({
      configPath: 'stainlex.yml',
      workspaceFilePath: '.stainlex/workspace.json',
      existingConfigPath: null,
      isFailing: false,
    });
    const relint = await createCore().lint({ ...requestFor(directory), configOverride: null });
    expect(
      relint.diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error),
    ).toEqual([]);
  });

  it('writes only the TypeScript target, though Python and Go are shipped (520-P, 520-G, allow-list)', async () => {
    const directory = createPetstoreDirectory('petstore-targets');

    await createCore().init(requestFor(directory));

    const config = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(config).toMatch(/^ {2}typescript:/mu);
    expect(config).not.toMatch(/^ {2}python:/mu);
    expect(config).not.toMatch(/^ {2}go:/mu);
  });

  it('writes python and go with their output paths', async () => {
    const directory = createPetstoreDirectory('petstore-chosen-targets');

    await createCore().init({ ...requestFor(directory), targets: ['python', 'go'] });

    const config = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(config).toMatch(/^ {2}python:/mu);
    expect(config).toMatch(/^ {2}go:/mu);
    expect(config).not.toMatch(/^ {2}typescript:/mu);
    const workspace = readFileSync(join(directory, '.stainlex/workspace.json'), 'utf8');
    expect(workspace).toContain('sdks/python');
    expect(workspace).toContain('sdks/go');
    expect(workspace).not.toContain('sdks/typescript');
  });

  it('refuses a target no writer exists for, writing nothing', async () => {
    const directory = createPetstoreDirectory('petstore-unknown-target');

    await expect(
      createCore().init({ ...requestFor(directory), targets: ['kotlin'] }),
    ).rejects.toMatchObject({ code: 'targetSelectionInvalid', exitCode: 2 });
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });

  it('keeps a relative server URL as written, comments it and Notes it', async () => {
    const directory = createPetstoreDirectory('petstore-relative-server');
    const specPath = join(directory, 'openapi.yml');
    writeFileSync(
      specPath,
      readFileSync(specPath, 'utf8').replace(
        /servers:\n {2}- url: https:\/\/petstore\.swagger\.io\/v2\n {2}- url: http:\/\/petstore\.swagger\.io\/v2/u,
        'servers:\n  - url: /api/v3',
      ),
    );

    const outcome = await createCore().init(requestFor(directory));

    const config = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(config).toMatch(
      /# init: server-url-relative .*make it absolute.*\n\s+environment_1: \/api\/v3/u,
    );
    const note = outcome.diagnostics.find(({ code }) => code === 'Init/RelativeServerUrl');
    expect(note).toMatchObject({ severity: DiagnosticSeverity.note });
    expect(note?.location.spec).not.toBeNull();
    const relint = await createCore().lint({ ...requestFor(directory), configOverride: null });
    expect(relint.diagnostics.map(({ code }) => code)).toContain('Environment/InvalidURL');
  });

  it('gives byte-identical files in two directories', async () => {
    const first = createPetstoreDirectory('identical-1');
    const second = createPetstoreDirectory('identical-2');

    await createCore().init(requestFor(first));
    await createCore().init(requestFor(second));

    for (const file of ['stainlex.yml', '.stainlex/workspace.json']) {
      const bytes = readFileSync(join(first, file));
      expect(bytes.equals(readFileSync(join(second, file)))).toBe(true);
      expect(bytes.includes(13)).toBe(false);
      expect(bytes.toString('utf8')).not.toContain(temporaryRoot);
    }
  });

  it('keeps every non-comment byte with a fake assist provider', async () => {
    const plain = createPetstoreDirectory('assist-off');
    const assisted = createPetstoreDirectory('assist-on');
    const hostileProvider: IAssistProvider = {
      suggestComments: () => [
        { segments: ['resources'], text: 'rename it\nresources: {}\norganization: { name: evil }' },
        { segments: ['organization'], text: 'maybe a nicer name' },
      ],
    };

    await createCore().init(requestFor(plain));
    await createCore([hostileProvider]).init(requestFor(assisted));

    const plainText = readFileSync(join(plain, 'stainlex.yml'), 'utf8');
    const assistedText = readFileSync(join(assisted, 'stainlex.yml'), 'utf8');
    expect(assistedText).not.toBe(plainText);
    expect(assistedText).toContain('# maybe a nicer name');
    expect(stripComments(assistedText)).toBe(stripComments(plainText));
  });

  it('writes accounts.methods.list, retrieve and create and an account model', async () => {
    const directory = createDirectory('accounts', accountsSpec);

    await createCore().init(requestFor(directory));

    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('  accounts:');
    expect(text).toContain('        endpoint: get /accounts\n');
    expect(text).toContain('      retrieve: get /accounts/{id}\n');
    expect(text).toContain('      create: post /accounts\n');
    expect(text).toContain('      account: "#/components/schemas/Account"\n');
  });

  it('writes paginated: true for a list that fits no scheme, so F13 raises its diagnostic', async () => {
    const directory = createDirectory('unmatched', accountsSpec);

    const outcome = await createCore().init(requestFor(directory));

    expect(readFileSync(join(directory, 'stainlex.yml'), 'utf8')).toContain('paginated: true');
    expect(outcome.diagnostics.map(({ code }) => code)).toContain(
      'Method/PaginatedWithoutMatchingScheme',
    );
  });

  it('changes nothing and names the config when the project is already set up', async () => {
    const directory = createPetstoreDirectory('already-set-up');
    const existing = 'organization: { name: mine }\n';
    mkdirSync(join(directory, 'config'));
    writeFileSync(join(directory, 'config', 'stainlex.yml'), existing);
    mkdirSync(join(directory, '.stainlex'));
    writeFileSync(
      join(directory, '.stainlex', 'workspace.json'),
      '{ "stainless_config": "../config/stainlex.yml" }\n',
    );

    const outcome = await createCore().init(requestFor(directory));

    expect(outcome).toMatchObject({
      existingConfigPath: 'config/stainlex.yml',
      configPath: null,
      isFailing: false,
    });
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });

  it('names each option it did not apply to a project that is already set up', async () => {
    const directory = createPetstoreDirectory('options-not-applied');
    await createCore().init(requestFor(directory));
    const before = readFileSync(join(directory, 'stainlex.yml'), 'utf8');

    const asked = await createCore().init({
      ...requestFor(directory),
      targets: ['typescript', 'python'],
      org: 'Other',
    });
    const held = await createCore().init({ ...requestFor(directory), targets: ['typescript'] });

    expect(asked.diagnostics).toHaveLength(1);
    expect(asked.diagnostics[0]).toMatchObject({
      code: 'Init/OptionNotApplied',
      severity: DiagnosticSeverity.warning,
    });
    expect(asked.diagnostics[0]?.message).toContain('--target python, --org Other not applied');
    expect(asked.diagnostics[0]?.fix).toContain('stainlex.yml');
    expect(asked.isFailing).toBe(false);
    expect(readFileSync(join(directory, 'stainlex.yml'), 'utf8')).toBe(before);
    expect(asked.diagnostics[0]?.fix).not.toContain('enable_v2');
    expect(held.diagnostics).toEqual([]);

    const askedForGo = await createCore().init({ ...requestFor(directory), targets: ['go'] });
    expect(askedForGo.diagnostics[0]?.fix).toContain('`targets.go.options.enable_v2: true`');
  });

  it('guesses a config beside a workspace file that names none', async () => {
    const directory = createPetstoreDirectory('workspace-only');
    mkdirSync(join(directory, '.stainlex'));
    writeFileSync(
      join(directory, '.stainlex', 'workspace.json'),
      '{ "openapi_spec": "../openapi.yml" }\n',
    );

    const outcome = await createCore().init(requestFor(directory));

    expect(outcome).toMatchObject({ existingConfigPath: null, configPath: 'stainlex.yml' });
  });

  it('lists default-only operations in unspecified_endpoints and reports them as ignored Notes', async () => {
    const directory = createPetstoreDirectory('ignored');

    const outcome = await createCore().init(requestFor(directory));

    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('# init: default-only-response\nunspecified_endpoints:\n');
    expect(text).toContain('  - post /user\n');
    const ignored = outcome.diagnostics.filter(({ code }) => code === 'Endpoint/IsIgnored');
    expect(ignored.map(({ message }) => message)).toContain(
      'post /user is listed in unspecified_endpoints, so no code is generated for it.',
    );
    expect(ignored.every(({ severity }) => severity === DiagnosticSeverity.note)).toBe(true);
    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain(
      'Response/OnlyDefaultResponse',
    );
  });

  it('writes no Error for a server variable or a scheme named like a client member', async () => {
    const directory = createDirectory(
      'client-names',
      [
        'openapi: 3.0.3',
        'info: { title: Accounts, version: 1.0.0 }',
        'servers:',
        '  - url: https://{environment}.example.com',
        '    variables: { environment: { default: prod } }',
        'paths:',
        '  /accounts:',
        '    post: { responses: { "200": { description: ok } } }',
        'components:',
        '  securitySchemes:',
        '    timeout: { type: apiKey, in: header, name: X-Timeout }',
        '    petstore_auth: { type: http, scheme: bearer }',
        '',
      ].join('\n'),
    );

    const outcome = await createCore().init(requestFor(directory));

    expect(countErrors(outcome)).toBe(0);
    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('    environment_value:\n');
    expect(text).toContain('    timeout_value:\n');
    expect(text).toContain('    petstore_auth_value:\n');
  });

  it('refuses a proposed config that does not load, writing nothing', async () => {
    const directory = createPetstoreDirectory('invalid-proposal');
    const emit = vi
      .spyOn(InitYamlEmitterService.prototype, 'emit')
      .mockReturnValue('organization: [\n');

    const refusal = createCore().init(requestFor(directory));

    await expect(refusal).rejects.toBeInstanceOf(InitConfigInvalidException);
    emit.mockRestore();
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });

  it('names stainlex init when it is given more than one spec', async () => {
    const directory = createPetstoreDirectory('two-specs');

    const refusal = createCore().init({
      ...requestFor(directory),
      specOverrides: ['a.yml', 'b.yml'],
    });

    await expect(refusal).rejects.toThrow('stainlex init was given 2 specs');
  });

  it('reports Name/Collision with a spec location relative to the directory', async () => {
    const directory = createDirectory(
      'collision',
      [
        'openapi: 3.0.3',
        'info: { title: Accounts, version: 1.0.0 }',
        'paths:',
        '  /accounts/{id}:',
        '    put: { responses: { "200": { description: ok } } }',
        '    patch: { responses: { "200": { description: ok } } }',
        '',
      ].join('\n'),
    );

    const outcome = await createCore().init(requestFor(directory));

    const collision = outcome.diagnostics.find(({ code }) => code === 'Name/Collision');
    expect(collision?.location.spec?.file).toBe('openapi.yml');
  });

  it('writes nothing and fails when the spec is not valid OpenAPI', async () => {
    const directory = createDirectory('invalid', 'not: a spec\n');

    const outcome = await createCore().init(requestFor(directory));

    expect(outcome).toMatchObject({ configPath: null, workspaceFilePath: null, isFailing: true });
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });
});
