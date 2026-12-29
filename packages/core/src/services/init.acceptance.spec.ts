import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticSeverity,
  FailOnThreshold,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import {
  ImportSource,
  ImportWorkingTreeUnsafeException,
  type IImportUndo,
  UndoShellKind,
} from '@stainlex/migrate';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';
import { CryptoRandom } from './crypto.random.js';
import { SystemClock } from './system.clock.js';

const petstoreFixture = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/petstore-swagger2/', import.meta.url),
);

const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-init-acceptance-'));

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
});

/** A spec whose list response is `{ data, next_cursor }` with a `cursor` query parameter. */
const cursorSpec = [
  'openapi: 3.0.3',
  'info: { title: Accounts, version: 1.0.0 }',
  'paths:',
  '  /accounts:',
  '    get:',
  '      parameters: [{ name: cursor, in: query, schema: { type: string } }]',
  '      responses:',
  "        '200':",
  '          description: ok',
  '          content:',
  '            application/json:',
  '              schema:',
  '                type: object',
  '                properties:',
  '                  data: { type: array, items: { $ref: "#/components/schemas/Account" } }',
  '                  next_cursor: { type: string }',
  'components:',
  '  schemas:',
  '    Account: { type: object, properties: { id: { type: string } } }',
  '',
].join('\n');

/** A spec with `GET /accounts`, `GET /accounts/{id}` and `POST /accounts`. */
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

/** A spec where `Order`, which two resources use, has an `Item`, which a third resource retrieves. */
const sharedOrderSpec = [
  'openapi: 3.0.3',
  'info: { title: Shop, version: 1.0.0 }',
  'servers: [{ url: https://shop.example.com }]',
  'paths:',
  ...[
    ['items', 'Item'],
    ['orders', 'Order'],
    ['drafts', 'Order'],
  ].flatMap(([path, model]) => [
    `  /${path}/{id}:`,
    '    get:',
    '      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]',
    '      responses:',
    `        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/${model}' } } } }`,
  ]),
  'components:',
  '  schemas:',
  '    Item: { type: object, properties: { id: { type: string } } }',
  "    Order: { type: object, properties: { item: { $ref: '#/components/schemas/Item' } } }",
  '',
].join('\n');

/** An empty directory under the temporary root. */
function createDirectory(name: string): string {
  const directory = join(temporaryRoot, name);
  mkdirSync(directory, { recursive: true });
  return directory;
}

/** A directory holding the fixture file `source` (under the Petstore fixture) as `specFile`. */
function createFixtureDirectory(name: string, source: string, specFile: string): string {
  const directory = createDirectory(name);
  cpSync(join(petstoreFixture, source), join(directory, specFile));
  return directory;
}

/** A directory holding `specText` as `openapi.yml`. */
function createInlineDirectory(name: string, specText: string): string {
  const directory = createDirectory(name);
  writeFileSync(join(directory, 'openapi.yml'), specText);
  return directory;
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

function runInit(directory: string): Promise<IInitOutcome> {
  return createStainlexCore({
    clock: new SystemClock(),
    random: new CryptoRandom(),
    assistProviders: [],
  }).init(requestFor(directory));
}

function sha256Of(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** The SHA-256 of every file under `directory` except `openapi.*`, keyed by its POSIX relative path. */
function hashWrittenFiles(directory: string): Map<string, string> {
  const hashes = new Map<string, string>();
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('openapi.'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of files) {
    hashes.set(file.slice(directory.length + 1).replaceAll('\\', '/'), sha256Of(file));
  }
  return hashes;
}

function countErrors(outcome: IInitOutcome): number {
  return outcome.diagnostics.filter(
    ({ severity }) =>
      severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
  ).length;
}

const importFixtures = fileURLToPath(new URL('../../../../test/fixtures/import/', import.meta.url));

const mintlifyFixture = fileURLToPath(
  new URL('../../../../test/fixtures/import/mintlify/api-block/', import.meta.url),
);

/** Runs git in a directory with a fixed identity, failing the test on a non-zero exit. */
function git(directory: string, ...gitArguments: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=stainlex', '-c', 'user.email=stainlex@example.invalid', ...gitArguments],
    { cwd: directory, encoding: 'utf8' },
  ).trim();
}

/** A directory holding a Stainless config and the accounts spec, committed to git when asked. */
function createStainlessDirectory(name: string, isCommitted: boolean): string {
  const directory = createInlineDirectory(name, accountsSpec);
  writeFileSync(join(directory, 'stainless.yml'), stainlessConfig);
  if (isCommitted) {
    git(directory, 'init', '-q', '-b', 'main');
    git(directory, 'config', 'core.autocrlf', 'false');
    git(directory, 'add', '.');
    git(directory, 'commit', '-q', '-m', 'Stainless project');
  }
  return directory;
}

/** `hashWrittenFiles` without git's own folder, which `git mv` and the undo change. */
function hashTrackedTree(directory: string): Map<string, string> {
  return new Map([...hashWrittenFiles(directory)].filter(([path]) => !path.startsWith('.git/')));
}

/** Runs each printed undo command in the shell it is written for, as the user would. */
function runUndo(undo: IImportUndo | null): void {
  for (const command of undo?.commands ?? []) {
    const options = { cwd: undo?.directory, encoding: 'utf8' } as const;
    const child =
      undo?.shell === UndoShellKind.powershell
        ? spawnSync('powershell.exe', ['-NoProfile', '-Command', command], options)
        : spawnSync('sh', ['-c', command], options);
    expect(child.status, `${command}: ${child.stderr}`).toBe(0);
  }
}

const stainlessConfig = [
  'organization:',
  '  name: accounts',
  'targets:',
  '  node:',
  '    package_name: accounts',
  'resources:',
  '  accounts:',
  '    methods:',
  '      list: get /accounts',
  '',
].join('\n');

const readmeFixture = fileURLToPath(
  new URL('../../../../test/fixtures/import/readme/x-readme/', import.meta.url),
);

describe('F9 acceptance', () => {
  it('maps x-readme with no flag: init --spec sets the ReadMe sample keys', async () => {
    const directory = createDirectory('readme');
    cpSync(readmeFixture, directory, { recursive: true });

    const outcome = await createStainlexCore({
      clock: new SystemClock(),
      random: new CryptoRandom(),
      assistProviders: [],
    }).init({ ...requestFor(directory), specOverrides: ['openapi.yaml'] });

    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain(
      [
        'openapi:',
        '  code_samples:',
        '    readme: true',
        '  code_sample_languages:',
        '    python: true',
        '    typescript: true',
        '',
      ].join('\n'),
    );
    expect(outcome.diagnostics.map(({ code }) => code)).toContain('Import/NotImported');
    expect(countErrors(outcome)).toBe(0);
  });

  it('f09-acceptance-1', async () => {
    const first = createFixtureDirectory('a1-first', 'openapi3.yaml', 'openapi.yml');
    const second = createFixtureDirectory('a1-second', 'openapi3.yaml', 'openapi.yml');

    const firstOutcome = await runInit(first);
    await runInit(second);

    expect(countErrors(firstOutcome)).toBe(0);
    expect(firstOutcome.isFailing).toBe(false);
    const firstHashes = hashWrittenFiles(first);
    expect([...firstHashes.keys()]).toEqual([
      '.stainlex/.gitignore',
      '.stainlex/workspace.json',
      'stainlex.yml',
    ]);
    expect(hashWrittenFiles(second)).toEqual(firstHashes);
    for (const hash of firstHashes.values()) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    }

    const swagger = createFixtureDirectory('a1-swagger', 'swagger.json', 'openapi.json');
    const swaggerOutcome = await runInit(swagger);

    expect(swaggerOutcome.diagnostics.map(({ code }) => code)).toContain('OAS/Swagger2Upgraded');
    expect(countErrors(swaggerOutcome)).toBe(0);
    expect(readFileSync(join(swagger, 'stainlex.yml'), 'utf8')).toBe(
      readFileSync(join(first, 'stainlex.yml'), 'utf8'),
    );
  });

  it('f09-acceptance-2', async () => {
    const directory = createInlineDirectory('a2', accountsSpec);

    await runInit(directory);

    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('  accounts:\n');
    expect(text).toContain('        endpoint: get /accounts\n');
    expect(text).toContain('      retrieve: get /accounts/{id}\n');
    expect(text).toContain('      create: post /accounts\n');
    expect(text).toContain('    models:\n');
    expect(text).toContain('      account: "#/components/schemas/Account"\n');
  });

  it('f09-acceptance-3', async () => {
    const directory = createInlineDirectory('a3', cursorSpec);

    const outcome = await runInit(directory);

    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('  - name: cursor_page\n    type: cursor\n');
    expect(text).toContain(
      '      data:\n        type: array\n        x-stainless-pagination-property:\n          purpose: items\n',
    );
    expect(text).toContain(
      '      next_cursor:\n        type: string\n        x-stainless-pagination-property:\n          purpose: next_cursor_field\n',
    );
    expect(text).toContain('      list: get /accounts\n');
    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain(
      'Method/PaginatedWithoutMatchingScheme',
    );
  });

  it('f09-acceptance-4', async () => {
    const directory = createInlineDirectory('a4', accountsSpec);
    const existingPath = join(directory, 'stainlex.yml');
    writeFileSync(existingPath, 'organization: { name: mine }\n');
    const before = sha256Of(existingPath);
    const filesBefore = hashWrittenFiles(directory);

    const outcome = await runInit(directory);

    expect(sha256Of(existingPath)).toBe(before);
    expect(hashWrittenFiles(directory)).toEqual(filesBefore);
    expect(outcome).toMatchObject({
      existingConfigPath: 'stainlex.yml',
      configPath: null,
      workspaceFilePath: null,
      import: null,
      isFailing: false,
      diagnostics: [],
    });
  });

  it('f09-acceptance-5', async () => {
    const directory = createFixtureDirectory('a5', 'openapi3.yaml', 'openapi.yml');

    const outcome = await runInit(directory);

    const collisions = outcome.diagnostics.filter(({ code }) => code === 'Name/Collision');
    expect(collisions.map(({ message }) => message)).toEqual([]);
    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Model/SharedUsesUnshared');
    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).not.toMatch(/(Pet|User|Order)2/);
    expect(text).toContain('      pet: "#/components/schemas/Pet"\n');
  });

  it('writes a config without errors when a shared model uses a model of a resource', async () => {
    const outcome = await runInit(createInlineDirectory('shared-order', sharedOrderSpec));

    expect(countErrors(outcome)).toBe(0);
    expect(outcome.isFailing).toBe(false);
  });
});

describe('M19 init imports (task 1522)', () => {
  it('imports a committed Stainless project with git mv, and the printed undo restores it', async () => {
    const directory = createStainlessDirectory('import-stainless', true);
    const before = hashTrackedTree(directory);

    const outcome = await runInit(directory);

    expect(outcome.import?.source).toBe(ImportSource.stainless);
    expect(outcome.import?.isSourceRetired).toBe(true);
    expect(countErrors(outcome)).toBe(0);
    expect(outcome.configPath).toBe('stainlex.yml');
    expect(existsSync(join(directory, 'stainless.yml'))).toBe(false);
    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toMatch(/^# yaml-language-server: \$schema=/);
    expect(text).toContain('  typescript:\n    package_name: accounts\n');
    expect(git(directory, 'status', '--porcelain')).toContain('stainless.yml -> stainlex.yml');
    expect(outcome.import?.undo?.commands.length).toBeGreaterThan(0);

    runUndo(outcome.import?.undo ?? null);

    expect(hashTrackedTree(directory)).toEqual(before);
    expect(git(directory, 'status', '--porcelain')).toBe('');
  });

  it('refuses a Stainless project outside git, and --allow-dirty backs it up and imports it', async () => {
    const directory = createStainlessDirectory('import-force', false);

    const refusal = runInit(directory);

    await expect(refusal).rejects.toBeInstanceOf(ImportWorkingTreeUnsafeException);
    await expect(refusal).rejects.toMatchObject({ exitCode: 2 });
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);

    const outcome = await createStainlexCore({
      clock: new SystemClock(),
      random: new CryptoRandom(),
      assistProviders: [],
    }).init({ ...requestFor(directory), isDirtyAllowed: true });

    expect(outcome.import?.isSourceRetired).toBe(true);
    expect(readFileSync(join(directory, '.stainlex/backup/stainless.yml'), 'utf8')).toBe(
      stainlessConfig,
    );
    expect(outcome.import?.undo?.commands.join('\n')).toContain('.stainlex/backup/stainless.yml');
  });

  it('imports a Mintlify project over the bootstrap guess and keeps docs.json', async () => {
    const directory = createDirectory('import-mintlify');
    cpSync(mintlifyFixture, directory, { recursive: true });

    const outcome = await runInit(directory);

    expect(outcome.import?.source).toBe(ImportSource.mintlify);
    expect(existsSync(join(directory, 'docs.json'))).toBe(true);
    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('organization:\n  name: Acme Docs\n');
    expect(text).toContain('  pets:\n');
    expect(outcome.diagnostics.map(({ code }) => code)).toContain('Import/Guessed');
    expect(countErrors(outcome)).toBe(0);
  });

  it('imports a Fern project from its sdk-config.yml over the bootstrap guess, keeping fern/', async () => {
    const directory = createDirectory('import-fern');
    cpSync(join(importFixtures, 'fern', 'sdk-config'), directory, { recursive: true });

    const outcome = await runInit(directory);

    expect(outcome.import?.source).toBe(ImportSource.fern);
    expect(existsSync(join(directory, 'fern', 'sdk-config.yml'))).toBe(true);
    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('package_name: "@plant-store/sdk"');
    expect(text).toContain('resources:');
    expect(outcome.diagnostics.map(({ code }) => code)).toContain('Import/Guessed');
    expect(countErrors(outcome)).toBe(0);
  });

  it('imports a Speakeasy project from gen.yaml with --spec, keeping .speakeasy/', async () => {
    const directory = createDirectory('import-speakeasy');
    mkdirSync(join(directory, '.speakeasy'));
    cpSync(
      join(importFixtures, 'speakeasy', 'go-gen.yaml'),
      join(directory, '.speakeasy', 'gen.yaml'),
    );
    cpSync(join(importFixtures, 'speakeasy', 'petstore.yaml'), join(directory, 'petstore.yaml'));

    const outcome = await createStainlexCore({
      clock: new SystemClock(),
      random: new CryptoRandom(),
      assistProviders: [],
    }).init({ ...requestFor(directory), specOverrides: ['petstore.yaml'] });

    expect(outcome.import?.source).toBe(ImportSource.speakeasy);
    expect(existsSync(join(directory, '.speakeasy', 'gen.yaml'))).toBe(true);
    const text = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(text).toContain('go_module_path_override: github.com/acme/acme-go');
    // Nobody uses the Go SDK in this shape yet, so it starts on version 2.
    expect(text).toContain('enable_v2: true');
    // The spec names no server, and Go cannot write its untyped list yet (import-verdict spec).
    expect(countErrors(outcome)).toBe(3);
    expect(text).toContain('resources:');
  });

  it('reports the import Errors, writing nothing, when a source names no spec', async () => {
    const directory = createDirectory('import-no-spec');
    mkdirSync(join(directory, '.speakeasy'));
    cpSync(
      join(importFixtures, 'speakeasy', 'go-gen.yaml'),
      join(directory, '.speakeasy', 'gen.yaml'),
    );

    const outcome = await runInit(directory);

    expect(outcome.diagnostics.map(({ code }) => code)).toContain('Import/MissingValue');
    expect(outcome.isFailing).toBe(true);
    expect(outcome.configPath).toBeNull();
    expect(outcome.import?.fileChanges).toEqual([]);
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });

  it('keeps the undo when the lint of the imported config cannot find its spec', async () => {
    const directory = createStainlessDirectory('import-lint-fails', false);
    rmSync(join(directory, 'openapi.yml'));
    git(directory, 'init', '-q', '-b', 'main');
    git(directory, 'add', '.');
    git(directory, 'commit', '-q', '-m', 'Stainless project without its spec');

    const outcome = await runInit(directory);

    expect(outcome.error?.code).toBe('specFileNotFound');
    expect(outcome.isFailing).toBe(true);
    expect(outcome.import?.undo?.commands.length).toBeGreaterThan(0);
  });

  it.each([
    ['fern', 'fern/sdk-config', []],
    ['mintlify', 'mintlify/api-block', []],
  ])('a second init on an imported %s project changes nothing', async (_name, fixture, specs) => {
    const directory = createDirectory(`import-twice-${_name}`);
    cpSync(join(importFixtures, fixture), directory, { recursive: true });
    await runInit(directory);
    const before = hashWrittenFiles(directory);

    const second = await createStainlexCore({
      clock: new SystemClock(),
      random: new CryptoRandom(),
    }).init({ ...requestFor(directory), specOverrides: specs });

    expect(second).toMatchObject({ existingConfigPath: 'stainlex.yml', isFailing: false });
    expect(hashWrittenFiles(directory)).toEqual(before);
  });

  it('refuses to import over an existing stainlex.yml when --from names the source', async () => {
    const directory = createDirectory('import-from-twice');
    cpSync(mintlifyFixture, directory, { recursive: true });
    await runInit(directory);

    await expect(
      createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() }).init({
        ...requestFor(directory),
        from: ImportSource.mintlify,
      }),
    ).rejects.toMatchObject({ code: 'importOverwritesConfig', exitCode: 2 });
  });

  it('stops with Import/AmbiguousSource when two sources are present', async () => {
    const directory = createStainlessDirectory('import-ambiguous', false);
    cpSync(mintlifyFixture, directory, { recursive: true });

    const ambiguous = runInit(directory);

    await expect(ambiguous).rejects.toBeInstanceOf(PipelineStoppedException);
    await expect(ambiguous).rejects.toMatchObject({
      diagnostic: { code: 'Import/AmbiguousSource' },
    });
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });
});
