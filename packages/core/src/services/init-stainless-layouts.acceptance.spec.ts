import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { FailOnThreshold } from '@stainlex/diagnostics';
import { ImportSource } from '@stainlex/migrate';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';
import { CryptoRandom } from './crypto.random.js';
import { SystemClock } from './system.clock.js';

const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-init-layouts-'));

/** A spec of one list method, with a title the test picks. */
function specFor(title: string): string {
  return [
    'openapi: 3.0.3',
    `info: { title: ${JSON.stringify(title)}, version: 1.0.0 }`,
    'servers: [{ url: https://api.example.com }]',
    'paths:',
    '  /accounts:',
    '    get:',
    '      responses:',
    "        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Account' } } } }",
    'components:',
    '  schemas:',
    '    Account: { type: object, properties: { id: { type: string } } }',
    '',
  ].join('\n');
}

/** A Stainless config whose organization name shows which project was read. */
function configFor(name: string): string {
  return [
    'organization:',
    `  name: ${name}`,
    'targets:',
    '  typescript:',
    `    package_name: ${name}`,
    'resources:',
    '  accounts:',
    '    methods:',
    '      list: get /accounts',
    '',
  ].join('\n');
}

/** Runs git in a directory with a fixed identity, failing the test on a non-zero exit. */
function git(directory: string, ...gitArguments: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=stainlex', '-c', 'user.email=stainlex@example.invalid', ...gitArguments],
    { cwd: directory, encoding: 'utf8' },
  ).trim();
}

/** A git repository that holds the files, committed. */
function createProject(name: string, files: Readonly<Record<string, string>>): string {
  const directory = join(temporaryRoot, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
  git(directory, 'init', '-q', '-b', 'main');
  git(directory, 'config', 'core.autocrlf', 'false');
  git(directory, 'add', '.');
  git(directory, 'commit', '-q', '-m', 'project');
  return directory;
}

function buildRequestFor(directory: string, configOverride: string | null = null): IBuildRequest {
  return {
    startDirectory: directory,
    configOverride,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.error,
    isTestStepSkipped: true,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
  };
}

function initRequestFor(directory: string, configOverride: string | null = null): IInitRequest {
  return {
    ...buildRequestFor(directory, configOverride),
    org: null,
    from: null,
    apiName: null,
    isDirtyAllowed: false,
  };
}

function createCore(): IStainlexCore {
  return createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
}

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
});

describe('init and a Stainless config in another folder (review I4)', () => {
  it('guesses nothing while a folder below holds a Stainless config, and names the command', async () => {
    const directory = createProject('below', {
      'openapi.yml': specFor('Accounts'),
      'api/stainless.yml': configFor('acme'),
    });

    await expect(createCore().init(initRequestFor(directory))).rejects.toMatchObject({
      diagnostic: {
        code: 'Migration/NotMigrated',
        message: expect.stringContaining(
          'Run `stainlex init --config api/stainless.yml` to move it',
        ) as unknown,
      },
    });
    expect(git(directory, 'status', '--porcelain')).toBe('');
  });

  it('imports the config --config names from the folder the user is in, and lints it there', async () => {
    const directory = createProject('named', {
      'openapi.yml': specFor('Accounts'),
      'api/stainless.yml': configFor('acme'),
    });

    const outcome = await createCore().init(initRequestFor(directory, 'api/stainless.yml'));

    expect(outcome).toMatchObject({
      isFailing: false,
      error: null,
      configPath: 'api/stainlex.yml',
      unnamedConfigPaths: ['api/stainlex.yml'],
      import: { source: ImportSource.stainless, isSourceRetired: true },
    });
    expect(git(directory, 'status', '--porcelain')).toContain(
      'api/stainless.yml -> api/stainlex.yml',
    );
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);

    const again = await createCore().init(initRequestFor(directory, 'api/stainless.yml'));
    expect(again).toMatchObject({
      existingConfigPath: 'api/stainlex.yml',
      unnamedConfigPaths: ['api/stainlex.yml'],
      isFailing: false,
    });
  });

  it('moves the pointer of .stainlex/workspace.json with the config it names', async () => {
    const directory = createProject('pointer', {
      'openapi.yml': specFor('Accounts'),
      'api/stainless.yml': configFor('acme'),
      '.stainlex/workspace.json':
        '{ "openapi_spec": "../openapi.yml", "stainless_config": "../api/stainless.yml" }\n',
    });

    const outcome = await createCore().init(initRequestFor(directory, 'api/stainless.yml'));

    expect(outcome).toMatchObject({ isFailing: false, unnamedConfigPaths: [] });
    expect(readFileSync(join(directory, '.stainlex', 'workspace.json'), 'utf8')).toContain(
      '"stainless_config": "../api/stainlex.yml"',
    );
  });

  it('refuses a --config that is not there, whatever the start directory holds', async () => {
    const directory = createProject('typo', {
      'openapi.yml': specFor('Accounts'),
      'stainless.yml': configFor('acme'),
    });

    await expect(
      createCore().init(initRequestFor(directory, 'apj/stainless.yml')),
    ).rejects.toMatchObject({ code: 'configFileNotFound' });
    expect(git(directory, 'status', '--porcelain')).toBe('');
  });

  it('migrate --write follows the config --config names to its new name', async () => {
    const directory = createProject('migrate', {
      'openapi.yml': specFor('Accounts'),
      'api/stainless.yml': configFor('acme'),
    });
    const request = {
      ...buildRequestFor(directory, 'api/stainless.yml'),
      from: null,
      apiName: null,
      org: null,
      targets: [],
      isDirtyAllowed: false,
      exportCheck: null,
    };

    const preview = await createCore().migrate({ ...request, isWrite: false });
    expect(preview.isFailing).toBe(false);
    expect(preview.markdown).toContain('api/stainlex.yml');
    expect(git(directory, 'status', '--porcelain')).toBe('');

    const written = await createCore().migrate({ ...request, isWrite: true });
    expect(written).toMatchObject({ isFailing: false, error: null });
    expect(existsSync(join(directory, 'api', 'stainlex.yml'))).toBe(true);
  });
});

describe('init with several per-project configs (review M2)', () => {
  it('moves both and succeeds, naming each for the next command', async () => {
    const directory = createProject('several', {
      'openapi.yml': specFor('Accounts'),
      'alpha.stainless.yml': configFor('alpha'),
      'beta.stainless.yml': configFor('beta'),
    });

    const outcome = await createCore().init(initRequestFor(directory));

    expect(outcome).toMatchObject({
      isFailing: false,
      error: null,
      unnamedConfigPaths: ['alpha.stainlex.yml', 'beta.stainlex.yml'],
    });
  });
});

describe('init from a title no target can use as it is (review I6)', () => {
  it.each([
    ['digit', '123 Go!', 'class SDK123Go '],
    ['no-latin', '日本語', 'class SDK '],
  ])('writes a config that builds TypeScript: %s', async (name, title, declaration) => {
    const directory = createProject(`title-${name}`, { 'openapi.yml': specFor(title) });

    const outcome = await createCore().init(initRequestFor(directory));
    expect(outcome.isFailing).toBe(false);
    expect(outcome.diagnostics.map(({ message }) => message)).toContainEqual(
      expect.stringContaining('organization.name is'),
    );

    const build = await createCore().build(buildRequestFor(directory));
    expect(build).toMatchObject({ isFailing: false, error: null });
    expect(
      readFileSync(join(directory, 'sdks', 'typescript', 'src', 'client.ts'), 'utf8'),
    ).toContain(declaration);
  });
});
