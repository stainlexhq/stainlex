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

import { createStainlexCore } from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IJsonReport } from '../interfaces/i-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { stubSeededCheckEnvironment } from '../../../../test/support/seeded-check-environment.mjs';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * A config edit that leaves the acme config with exactly one Warning, `Config/UndocumentedKey`: a
 * misspelt `client_setings` beside the real block, which keeps the API-key option.
 */
const addMisspeltClientSettings = (text: string): string =>
  replaceOnce(text, 'client_settings:', 'client_setings: {}\nclient_settings:');

/** A transform that removes `Account.nickname` from the acme spec. */
const removeNicknameTransform = [
  'openapi:',
  '  transforms:',
  '    - command: remove',
  '      args: { target: "$.components.schemas.Account.properties.nickname" }',
  '',
].join('\n');

/** An invalid config: `package_name` must be a string. */
const invalidPackageName = (text: string): string =>
  replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }');

/** A component schema that is a remote `$ref`. The `http:` URL is refused before any request. */
const remoteCardSchema = "    Card:\n      $ref: 'http://example.invalid/card.yaml'\n";

/** One CLI run: its exit code and what it printed. */
interface IAcceptanceRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/**
 * F42 and F4 acceptance through the real pipeline: the CLI program over `createStainlexCore`, run on
 * copies of the acme fixture. One `build` runs its check steps, Prism included, under their time
 * limits, so the file is a `unit-process` spec (code conventions, amendment of 2026-11-06).
 */
describe('stainlex CLI acceptance', () => {
  // Its builds write Python (and Go) SDKs, whose checks run offline on the seeded caches (task 1350, P8).
  beforeAll(() => {
    stubSeededCheckEnvironment();
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-acceptance-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Copies the acme fixture and applies an edit to its config.
   *
   * @returns the copy's directory.
   */
  function prepareFixture(editConfig: (text: string) => string): string {
    counter += 1;
    const directory = join(temporaryRoot, `run-${counter}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainless.yml');
    writeFileSync(configPath, editConfig(readFileSync(configPath, 'utf8')));
    return directory;
  }

  /**
   * Replaces one file of a prepared copy.
   *
   * @param directory - the copy.
   * @param file - the file, relative to the copy.
   * @param edit - turns its text into the new text.
   */
  function editFile(directory: string, file: string, edit: (text: string) => string): void {
    const path = join(directory, file);
    writeFileSync(path, edit(readFileSync(path, 'utf8')));
  }

  /**
   * Says whether CLI output names the scratch directory, in POSIX or native form (JSON-escaped
   * backslashes included).
   */
  function namesScratchDirectory(output: string): boolean {
    const nativeEscaped = JSON.stringify(temporaryRoot).slice(1, -1);
    return [temporaryRoot, temporaryRoot.replaceAll('\\', '/'), nativeEscaped].some((form) =>
      output.includes(form),
    );
  }

  /**
   * Runs one command line through the real pipeline.
   *
   * @param directory - where it runs.
   * @param args - the arguments after `stainlex`.
   */
  async function runCli(directory: string, args: readonly string[]): Promise<IAcceptanceRun> {
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], directory);
    return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
  }

  it('f42-acceptance-3: lint --fail-on warning exits 1 with one warning and 0 with --fail-on error', async () => {
    const directory = prepareFixture(addMisspeltClientSettings);

    const atWarning = await runCli(directory, ['lint', '--fail-on', 'warning']);
    const atError = await runCli(directory, ['lint', '--fail-on', 'error']);

    expect(atWarning.stdout.match(/^warning /gm)).toHaveLength(1);
    expect(atWarning.exitCode).toBe(ExitCode.failed);
    expect(atError.exitCode).toBe(ExitCode.success);
  });

  it('f42-acceptance-5: lint --format json validates against schema --result', async () => {
    const directory = prepareFixture(addMisspeltClientSettings);

    const schema = await runCli(directory, ['schema', '--result']);
    const lint = await runCli(directory, ['lint', '--format', 'json', '--fail-on', 'warning']);

    expect(schema.exitCode).toBe(ExitCode.success);
    const validate = new Ajv({ allErrors: true }).compile(JSON.parse(schema.stdout) as object);
    const report: unknown = JSON.parse(lint.stdout);
    const isValid = validate(report);
    expect(validate.errors ?? []).toEqual([]);
    expect(isValid).toBe(true);
    expect(report).toMatchObject({ schemaVersion: 6, isFailing: true });
  });

  it('f42-acceptance-5: a diagnostic carrying a fix patch validates against schema --result', async () => {
    const directory = prepareFixture(
      (text) => `${text}diagnostics:
  ignored:
    FatalError: true
`,
    );

    const schema = await runCli(directory, ['schema', '--result']);
    const lint = await runCli(directory, ['lint', '--format', 'json']);

    const validate = new Ajv({ allErrors: true }).compile(JSON.parse(schema.stdout) as object);
    const report = JSON.parse(lint.stdout) as IJsonReport;
    expect(validate(report)).toBe(true);
    expect(report.diagnostics.map((diagnostic) => diagnostic.patch)).toContainEqual({
      operations: [{ kind: 'remove', keyPath: 'diagnostics.ignored.FatalError', value: null }],
    });
  });

  it('f4-acceptance-4 (CLI): two lint --format json runs from two copies are byte-identical', async () => {
    const firstCopy = prepareFixture(addMisspeltClientSettings);
    const secondCopy = prepareFixture(addMisspeltClientSettings);

    const first = await runCli(firstCopy, ['lint', '--format', 'json']);
    const second = await runCli(secondCopy, ['lint', '--format', 'json']);

    expect(first.stdout).not.toBe('');
    expect(second.stdout).toBe(first.stdout);
  });

  it('every location is relative to the workspace root, POSIX-separated', async () => {
    const directory = prepareFixture(addMisspeltClientSettings);

    const lint = await runCli(directory, ['lint', '--format', 'json']);

    expect(namesScratchDirectory(lint.stdout)).toBe(false);
    expect(JSON.parse(lint.stdout)).toMatchObject({
      diagnostics: [
        { location: { spec: null, config: { file: 'stainless.yml', line: 4 }, surface: null } },
        { location: { spec: { file: 'openapi.yml' }, config: null, surface: null } },
      ],
    });
  });

  it('spec --transformed prints YAML without the removed property', async () => {
    const directory = prepareFixture((text) => `${text}${removeNicknameTransform}`);

    const run = await runCli(directory, ['spec', '--transformed']);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stderr).toBe('');
    const document: unknown = parse(run.stdout);
    expect(document).toMatchObject({ openapi: '3.0.3', info: { title: 'Acme API' } });
    expect(document).toHaveProperty(['components', 'schemas', 'Account', 'properties', 'name']);
    expect(document).not.toHaveProperty([
      'components',
      'schemas',
      'Account',
      'properties',
      'nickname',
    ]);
  });

  it('spec --transformed still prints the document when a diagnostic at --fail-on exits 1, with the diagnostic on stderr', async () => {
    const directory = prepareFixture(addMisspeltClientSettings);

    const run = await runCli(directory, ['spec', '--transformed', '--fail-on', 'warning']);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(parse(run.stdout)).toMatchObject({ openapi: '3.0.3' });
    expect(run.stderr).toContain(
      'warning Config/UndocumentedKey stainless.yml:4:1 client_setings\n  client_setings is not a documented Stainless config key.',
    );
  });

  it('spec --transformed --format json prints no document for an invalid config, and the diagnostics as JSON on stderr', async () => {
    const directory = prepareFixture(invalidPackageName);

    const run = await runCli(directory, ['spec', '--transformed', '--format', 'json']);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(run.stdout).toBe('');
    expect(JSON.parse(run.stderr)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'Config/SchemaViolation' })]),
    );
  });

  it('--verbose reaches the pipeline: the discovery step is a Note', async () => {
    const directory = prepareFixture((text) => text);

    const plain = await runCli(directory, ['lint', '--format', 'json']);
    const verbose = await runCli(directory, ['lint', '--format', 'json', '--verbose']);

    expect(plain.stdout).not.toContain('"code": "Config/DiscoveryStep"');
    expect(verbose.stdout).toContain('"code": "Config/DiscoveryStep"');
  });

  it('--allow-remote-refs reaches the loader: the remote document is fetched, not refused', async () => {
    const directory = prepareFixture((text) => text);
    editFile(directory, 'openapi.yml', (text) =>
      replaceOnce(text, '  securitySchemes:', `${remoteCardSchema}  securitySchemes:`),
    );

    const refused = await runCli(directory, ['lint', '--format', 'json']);
    const fetched = await runCli(directory, ['lint', '--format', 'json', '--allow-remote-refs']);

    expect(refused.stdout).toContain('which is fetched only with --allow-remote-refs');
    expect(fetched.stdout).not.toContain('which is fetched only with --allow-remote-refs');
    expect(fetched.stdout).toContain(
      'cannot be followed: fetching http://example.invalid/card.yaml failed',
    );
  });

  it('configFileNotFound names the missing config relative to the workspace root', async () => {
    const directory = prepareFixture((text) => text);

    const run = await runCli(directory, ['lint', '--format', 'json', '--config', 'missing.yml']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(namesScratchDirectory(run.stdout)).toBe(false);
    expect(JSON.parse(run.stdout)).toMatchObject({
      error: {
        code: 'configFileNotFound',
        message: expect.stringContaining('No stainless config file at missing.yml.') as unknown,
      },
    });
  });

  it('specFileNotFound names the searched root as ./', async () => {
    const directory = prepareFixture((text) => text);
    rmSync(join(directory, 'openapi.yml'));
    editFile(directory, '.stainless/workspace.json', () =>
      JSON.stringify({ stainless_config: '../stainless.yml' }),
    );

    const run = await runCli(directory, ['lint', '--format', 'json']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(namesScratchDirectory(run.stdout)).toBe(false);
    expect(JSON.parse(run.stdout)).toMatchObject({
      error: {
        code: 'specFileNotFound',
        message: expect.stringContaining('No OpenAPI spec found from ./.') as unknown,
      },
    });
  });

  it('outputPathOverlap names the output path and what it overlaps relative to the workspace root', async () => {
    const directory = prepareFixture((text) => text);
    editFile(directory, '.stainless/workspace.json', (text) =>
      replaceOnce(text, '"../out/typescript"', '"../"'),
    );

    const run = await runCli(directory, ['lint', '--format', 'json']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(namesScratchDirectory(run.stdout)).toBe(false);
    expect(JSON.parse(run.stdout)).toMatchObject({
      error: {
        code: 'outputPathOverlap',
        message: expect.stringContaining(
          'resolves to ./, which is or contains the current directory ./.',
        ) as unknown,
      },
    });
  });

  it('outputPathNotOwned names the output path relative to the workspace root', async () => {
    const directory = prepareFixture((text) => text);
    mkdirSync(join(directory, 'out/typescript/.git'), { recursive: true });

    const run = await runCli(directory, ['build', '--format', 'json']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(namesScratchDirectory(run.stdout)).toBe(false);
    expect(JSON.parse(run.stdout)).toMatchObject({
      error: {
        code: 'outputPathNotOwned',
        message: expect.stringContaining(
          "Refusing to write the SDK to out/typescript: it holds '.git'",
        ) as unknown,
      },
    });
  });

  // A whole build (tsc, the README check, Prism and Jest) measured 13-50 s alone, with other work on
  // the machine, past `unit-process`'s 30 s default; 90 s is the limit it ran under in `unit`.
  it(
    'f20-acceptance-6: targets typescript and kotlin builds TypeScript, warns that kotlin is not honoured yet and writes no Kotlin output',
    { timeout: 90_000 },
    async () => {
      const directory = prepareFixture((text) =>
        replaceOnce(
          text,
          'typescript: { package_name: acme }',
          ['typescript: { package_name: acme }', '  kotlin: { reverse_domain: com.acme.api }'].join(
            '\n',
          ),
        ),
      );

      const run = await runCli(directory, ['build', '--format', 'json']);
      const outcome = JSON.parse(run.stdout) as IJsonReport;

      // The build's own result first, so a failed check or a stopped stage names its cause.
      expect({ error: outcome.error, failedTargets: outcome.failedTargets }).toEqual({
        error: null,
        failedTargets: [],
      });
      expect(outcome).toMatchObject({
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            code: 'Config/NotYetHonoured',
            severity: 'warning',
            location: expect.objectContaining({
              config: expect.objectContaining({ keyPath: 'targets.kotlin' }) as unknown,
            }) as unknown,
            message: expect.stringMatching(/F25.*phase 4/) as unknown,
          }) as unknown,
        ]) as unknown,
      });
      // A target with no writer is a Warning only (F2's tiers); an Error would fail the build.
      expect(
        outcome.diagnostics.filter(
          ({ severity }) =>
            severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
        ),
      ).toEqual([]);
      expect(existsSync(join(directory, 'out/typescript/package.json'))).toBe(true);
      expect(existsSync(join(directory, 'out/kotlin'))).toBe(false);
    },
  );

  // Two full builds, one of them also writing Python (pyright), so the same 90 s as above, twice.
  it(
    'build --target typescript writes the same TypeScript bytes as a build of every target, the nested name Python reserves included (D110)',
    { timeout: 180_000 },
    async () => {
      /** Copies the fixture with python enabled and mapped, and an `Account.none` inline object. */
      const prepareTwoMappedTargets = (): string => {
        const directory = prepareFixture((text) =>
          replaceOnce(
            text,
            'typescript: { package_name: acme }',
            'typescript: { package_name: acme }\n  python: { package_name: acme }',
          ),
        );
        editFile(directory, '.stainless/workspace.json', (text) =>
          replaceOnce(
            text,
            '"typescript":{"output_path":"../out/typescript"}',
            '"typescript":{"output_path":"../out/typescript"},"python":{"output_path":"../out/python"}',
          ),
        );
        // Python reserves the type name `None` (D46), so with python generated the nested type is
        // `None2` in every target; a model narrowed to the selection would name it `None`.
        editFile(directory, 'openapi.yml', (text) =>
          replaceOnce(
            text,
            '        nickname:\n          type: string\n          nullable: true\n',
            '        nickname:\n          type: string\n          nullable: true\n        none:\n          type: object\n          properties:\n            flag:\n              type: boolean\n',
          ),
        );
        return directory;
      };
      /** Every file of a written tree, by its POSIX path, with its bytes. */
      const readTree = (root: string): Map<string, string> =>
        new Map(
          readdirSync(root, { recursive: true, withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map((entry) => join(entry.parentPath, entry.name))
            .sort()
            .map((path) => [
              path.slice(root.length + 1).replaceAll('\\', '/'),
              readFileSync(path, 'latin1'),
            ]),
        );
      const everyTarget = prepareTwoMappedTargets();
      const selected = prepareTwoMappedTargets();

      const fullRun = await runCli(everyTarget, ['build', '--skip-tests', '--format', 'json']);
      const selectedRun = await runCli(selected, [
        'build',
        '--skip-tests',
        '--target',
        'typescript',
        '--format',
        'json',
      ]);

      // Python's own checks do not matter here: its writer took part in the model either way.
      expect(JSON.parse(fullRun.stdout)).toMatchObject({
        error: null,
        writtenTargets: expect.arrayContaining([
          expect.objectContaining({ target: 'typescript' }),
        ]) as unknown,
      });
      expect(JSON.parse(selectedRun.stdout)).toMatchObject({
        error: null,
        writtenTargets: [{ target: 'typescript' }],
        failedTargets: [],
      });
      expect(existsSync(join(selected, 'out/python'))).toBe(false);
      const fullTree = readTree(join(everyTarget, 'out/typescript'));
      expect(fullTree.size).toBeGreaterThan(0);
      expect([...fullTree.values()].some((content) => content.includes('None2'))).toBe(true);
      expect(readTree(join(selected, 'out/typescript'))).toEqual(fullTree);
    },
  );
});
