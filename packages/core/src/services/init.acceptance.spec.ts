import { createHash } from 'node:crypto';
import {
  cpSync,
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

import { DiagnosticSeverity, FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { InitConfigExistsException } from '../exceptions/init-config-exists.exception.js';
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
    const existingPath = join(directory, 'stainless.yml');
    writeFileSync(existingPath, 'organization: { name: mine }\n');
    const before = sha256Of(existingPath);

    const outcome = await runInit(directory);

    expect(sha256Of(existingPath)).toBe(before);
    expect(outcome.configPath).toBe('stainlex.init.yml');
    expect(readFileSync(join(directory, 'stainlex.init.yml'), 'utf8')).toContain('  accounts:\n');

    const rerun = runInit(directory);

    await expect(rerun).rejects.toBeInstanceOf(InitConfigExistsException);
    await expect(rerun).rejects.toMatchObject({ exitCode: 2 });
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
});
