import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { IChildProcessOutcome } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  compileBuiltSdk,
  copyFixture as copyFixtureTo,
  hashTree,
  listFiles,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runBin,
  runCli,
  runGeneratedTests,
  runTool,
  splitAssertions,
  testTimeoutMs,
} from './e2e-support.js';

/**
 * The M0 acceptance criterion (phase 1 plan §3), end to end: an unchanged `stainlex.yml` and spec,
 * `stainlex build`, and a TypeScript SDK that type-checks, passes its own tests against Prism, is
 * byte-identical on rebuild, and has every unhonoured key reported.
 *
 * Each scenario copies the fixture into `test/e2e/.tmp/m0/<scenario>`, except 4c, which copies it
 * under the operating system's temp directory, outside the repository with no `node_modules` above
 * it: a build's lint and test steps take their toolchain from stainlex's own installation (ruling
 * G42), so where the SDK is written must not matter. Steps 2 and 3 run tsc and Jest on the output
 * directly, from stainlex's root `node_modules`, as a developer working inside the repository
 * would. How the CLI and the toolchain run is in `e2e-support.ts`.
 */

const fixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m0');
const scratchRoot = resolveSuiteScratchRoot('m0');
const hostedCheckerPath = join(repositoryRoot, 'tools/check-no-hosted-stainless.mjs');
const outputRelativePath = 'out/typescript';

/**
 * Copies the acme fixture, workspace file included, into a fresh scratch directory.
 *
 * @param scenario - the scratch directory's path below `test/e2e/.tmp/m0`.
 * @returns the scratch directory.
 */
function copyFixture(scenario: string): string {
  return copyFixtureTo(fixtureDirectory, join(scratchRoot, scenario));
}

/**
 * Runs the hosted-Stainless checker over a generated SDK.
 *
 * @param sdkPath - the SDK's directory.
 * @returns how it ended and what it printed.
 */
function runHostedCheck(sdkPath: string): Promise<IChildProcessOutcome> {
  return runTool(
    process.execPath,
    [hostedCheckerPath, '--root', sdkPath, '--sdk-output'],
    repositoryRoot,
  );
}

/**
 * Rewrites the scenario's `stainlex.yml`.
 *
 * @param directory - the scenario directory.
 * @param edit - turns the fixture's text into the variant's.
 */
function editConfig(directory: string, edit: (text: string) => string): void {
  const configPath = join(directory, 'stainlex.yml');
  writeFileSync(configPath, edit(readFileSync(configPath, 'utf8')));
}

/**
 * Lists the temporary or backup directories the output writer may leave beside an output path.
 *
 * @param outputPath - the output path.
 * @returns the names of any leftovers.
 */
function listWriterLeftovers(outputPath: string): string[] {
  return readdirSync(dirname(outputPath)).filter((name) => name.includes('.stainlex-'));
}

/**
 * Pulls the fenced TypeScript blocks out of a Markdown document.
 *
 * @param markdown - the README.
 * @returns each block's code, in order.
 */
function extractTypeScriptBlocks(markdown: string): string[] {
  return [...markdown.matchAll(/```(?:ts|typescript)\n([\s\S]*?)```/g)].map(
    (match) => match[1] ?? '',
  );
}

describe('M0 walking skeleton: stainlex build on the acme fixture', () => {
  let mainDirectory = '';
  let outputPath = '';
  let firstBuild: IChildProcessOutcome;
  let firstHash = '';

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    mainDirectory = copyFixture('main');
    outputPath = join(mainDirectory, outputRelativePath);
    firstBuild = await runCli(mainDirectory, ['build', '--format', 'json']);
    firstHash = existsSync(outputPath) ? hashTree(outputPath) : '';
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it(
    '1. `stainlex build --format json` exits 0, writes out/typescript and validates against `schema --result`',
    async () => {
      expect(firstBuild.stderr).toBe('');
      expect(firstBuild.exitCode).toBe(0);
      expect(existsSync(join(outputPath, 'package.json'))).toBe(true);
      expect(existsSync(join(outputPath, 'src/index.ts'))).toBe(true);
      // The fixture's spec has one endpoint the config leaves unbound on purpose: endpoint accounting
      // reports it as a Note (F6), which is below every threshold but `note`.
      const report: unknown = JSON.parse(firstBuild.stdout);
      expect(report).toEqual({
        schemaVersion: 8,
        isFailing: false,
        diagnostics: [
          expect.objectContaining({ code: 'Endpoint/NotConfigured', severity: 'note' }),
        ],
        writtenTargets: [
          {
            target: 'typescript',
            outputPath: outputRelativePath,
            fileCount: listFiles(outputPath).length,
            committedBranch: null,
          },
        ],
        failedTargets: [],
        // Members `--skip-unsupported` left out (M18 task 1313) and patches `lint --fix` applied (F4):
        // both always present (`cli-result.schema.ts`), empty on this build.
        skipped: [],
        // What `init` imported or found (v8, M19 tasks 1522, 1523): nothing, as this is a build.
        import: null,
        existingConfig: null,
        applied: [],
        error: null,
      });
      expect(listWriterLeftovers(outputPath)).toEqual([]);
      const schemaRun = await runCli(mainDirectory, ['schema', '--result']);
      expect(schemaRun.exitCode).toBe(0);
      const validate = new Ajv({ allErrors: true }).compile(JSON.parse(schemaRun.stdout) as object);
      const isValid = validate(report);
      expect(validate.errors ?? []).toEqual([]);
      expect(isValid).toBe(true);
    },
    testTimeoutMs,
  );

  it(
    '2. `tsc --noEmit -p out/typescript` exits 0',
    async () => {
      const run = await runBin('typescript/bin/tsc', ['--noEmit', '-p', outputPath], mainDirectory);
      expect(run.stdout).toBe('');
      expect(run.exitCode).toBe(0);
    },
    testTimeoutMs,
  );

  it(
    '2b. the SDK compiles under its own flags and as a plain-strict consumer, tests included',
    () => {
      const scratchDirectory = join(mainDirectory, 'consumer-check');
      mkdirSync(scratchDirectory, { recursive: true });

      expect(compileBuiltSdk(outputPath, scratchDirectory, 'acme')).toEqual({
        status: 0,
        output: '',
      });
    },
    testTimeoutMs,
  );

  it(
    '3. with Prism on the bundled spec, Jest runs out/typescript/tests with TEST_API_BASE_URL, its 4 endpoint tests among them, and every test passes',
    async () => {
      const resultPath = join(mainDirectory, 'jest-result.json');
      const testRun = await runGeneratedTests(outputPath, resultPath);
      expect(testRun.run.timedOut).toBe(false);
      expect(testRun.run.exitCode).toBe(0);
      expect(testRun.report).toMatchObject({ success: true, numFailedTests: 0 });
      // The client-core unit tests (M2c tasks 125, 126) run too; the endpoint tests are pinned alone.
      expect(splitAssertions(testRun).endpoint.map(({ status }) => status)).toEqual(
        Array<string>(4).fill('passed'),
      );
    },
    testTimeoutMs,
  );

  it(
    '4. a second build gives the same SHA-256 over the sorted (path, bytes) list',
    async () => {
      expect(firstHash).not.toBe('');
      const secondBuild = await runCli(mainDirectory, ['build', '--format', 'json']);
      expect(secondBuild.exitCode).toBe(0);
      expect(hashTree(outputPath)).toBe(firstHash);
    },
    testTimeoutMs,
  );

  it(
    '4a. a build from a copy at another absolute path gives the same SHA-256 (no path or cwd leaks)',
    async () => {
      const elsewhereDirectory = copyFixture('elsewhere/deeper/acme');
      const run = await runCli(elsewhereDirectory, ['build', '--format', 'json']);
      expect(run.exitCode).toBe(0);
      expect(hashTree(join(elsewhereDirectory, outputRelativePath))).toBe(firstHash);
    },
    testTimeoutMs,
  );

  it(
    '4b. a build whose test step fails, for a multipleOf the test value breaks, leaves the previous output untouched (Review Focus 4)',
    async () => {
      // Built and verified identical to the first build by 4a.
      const directory = join(scratchRoot, 'elsewhere/deeper/acme');
      const previousOutputPath = join(directory, outputRelativePath);
      // A required body integer carries a `multipleOf` its test value breaks: the value is the
      // `minimum`, 1, and F35 does not model `multipleOf`. Lint passes, Prism answers 422 to the
      // create tests, and the test step fails. (The earlier trigger, a nullable API key whose test
      // client sent no credential, ended with task 122: tests now set the credential options.)
      const specPath = join(directory, 'openapi.yml');
      const requiredName = '              required:\n                - name\n';
      const nicknameProperty = '                nickname:\n                  type: string\n';
      const seatsProperty =
        '                seats:\n                  type: integer\n                  minimum: 1\n                  multipleOf: 2\n';
      const spec = readFileSync(specPath, 'utf8');
      expect(spec).toContain(requiredName);
      expect(spec).toContain(nicknameProperty);
      writeFileSync(
        specPath,
        spec
          .replace(requiredName, `${requiredName}                - seats\n`)
          .replace(nicknameProperty, `${nicknameProperty}${seatsProperty}`),
      );

      const run = await runCli(directory, ['build', '--format', 'json']);

      expect(run.exitCode).toBe(1);
      const report: unknown = JSON.parse(run.stdout);
      expect(report).toMatchObject({ writtenTargets: [], failedTargets: ['typescript'] });
      expect(run.stdout).toContain('"code": "TestCommandError"');
      expect(run.stdout).not.toContain('"code": "LinterCommandError"');
      expect(hashTree(previousOutputPath)).toBe(firstHash);
      expect(listWriterLeftovers(previousOutputPath)).toEqual([]);
    },
    testTimeoutMs,
  );

  it(
    '4c. a build outside the repository, with no node_modules above it, gives the same SHA-256',
    async () => {
      const outsideRoot = mkdtempSync(join(tmpdir(), 'stainlex-e2e-outside-'));
      try {
        const directory = join(outsideRoot, 'acme');
        copyFixtureTo(fixtureDirectory, directory);
        const run = await runCli(directory, ['build', '--format', 'json']);
        expect(run.stdout).not.toMatch(/"code": "(LinterCommandError|TestCommandError)"/);
        expect(run.exitCode).toBe(0);
        expect(hashTree(join(directory, outputRelativePath))).toBe(firstHash);
      } finally {
        rmSync(outsideRoot, { recursive: true, force: true });
      }
    },
    testTimeoutMs,
  );

  it(
    '5. adding an unhonoured event_name_separator exits 1 with Config/NotYetHonoured at error severity naming F14',
    async () => {
      // M0 used `pagination: []`; F13 honours pagination since M1b task 43, and F14 honours the
      // streaming handlers and a method's streaming block since M2b task 71, so a key still
      // unhonoured in phase 1 that changes no method's shape, a method's event_name_separator
      // (MB-7), stands in for it.
      const directory = copyFixture('streaming');
      editConfig(directory, (text) =>
        text.replace(
          'retrieve: get /accounts/{account_id}',
          "retrieve: { endpoint: 'get /accounts/{account_id}', event_name_separator: '.' }",
        ),
      );
      const run = await runCli(directory, ['build', '--format', 'json']);
      expect(run.exitCode).toBe(1);
      const report: unknown = JSON.parse(run.stdout);
      expect(report).toMatchObject({
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            code: 'Config/NotYetHonoured',
            severity: 'error',
            // Since M18 task 1311 the owner is in the finding's detail, not its message.
            detail: expect.stringContaining('F14') as unknown,
          }),
        ]) as unknown,
        failedTargets: [],
        error: null,
      });
      // The exit comes from the F14 finding alone: both check steps passed.
      expect(run.stdout).not.toMatch(/"code": "(LinterCommandError|TestCommandError)"/);
    },
    testTimeoutMs,
  );

  it(
    '6. adding a misspelt client_setings beside client_settings gives one Config/UndocumentedKey warning and exits 0',
    async () => {
      const directory = copyFixture('misspelt-client-settings');
      editConfig(directory, (text) =>
        text.replace('client_settings:', 'client_setings: {}\nclient_settings:'),
      );
      // `lint`, not `build`: a build also runs the generated tests, whose outcome is not what this
      // case checks. `lint` runs the same stages up to the SDK model, so the exit code here is the
      // diagnostics' alone.
      const run = await runCli(directory, ['lint', '--format', 'json']);
      expect(run.exitCode).toBe(0);
      expect(run.stdout.match(/"code": "Config\/UndocumentedKey"/g)).toHaveLength(1);
      const report: unknown = JSON.parse(run.stdout);
      expect(report).toMatchObject({
        diagnostics: expect.arrayContaining([
          expect.objectContaining({ code: 'Config/UndocumentedKey', severity: 'warning' }),
        ]) as unknown,
      });
    },
    testTimeoutMs,
  );

  it(
    '7. the hosted-Stainless check passes on out/typescript, and package.json has no dependencies',
    async () => {
      const run = await runHostedCheck(outputPath);
      expect(run.exitCode).toBe(0);
      const packageManifest: unknown = JSON.parse(
        readFileSync(join(outputPath, 'package.json'), 'utf8'),
      );
      expect(packageManifest).not.toHaveProperty('dependencies');
    },
    testTimeoutMs,
  );

  it(
    '7a. the hosted-Stainless check really scans the SDK: a planted identifier fails it',
    async () => {
      const plantedPath = join(outputPath, 'src/planted.ts');
      writeFileSync(plantedPath, "export const registry = 'https://pkg.stainless.com/acme';\n");
      try {
        const run = await runHostedCheck(outputPath);
        expect(run.exitCode).toBe(1);
        expect(run.stdout).toContain("src/planted.ts: contains 'pkg.stainless.com'");
      } finally {
        rmSync(plantedPath);
      }
    },
    testTimeoutMs,
  );

  // Only the Usage block is a complete module. The later blocks are lithic-style prose fragments:
  // they use top-level await and reuse `client` and `response` from earlier blocks, so they cannot
  // compile on their own or together.
  it(
    'the README usage snippet type-checks against the generated SDK',
    async () => {
      const readme = readFileSync(join(outputPath, 'README.md'), 'utf8');
      const blocks = extractTypeScriptBlocks(readme);
      expect(blocks.length).toBeGreaterThan(0);
      const usageBlock = blocks[0] ?? '';
      expect(usageBlock).toContain("from 'acme'");
      const checkDirectory = join(mainDirectory, 'readme-check');
      mkdirSync(checkDirectory, { recursive: true });
      writeFileSync(join(checkDirectory, 'usage.ts'), usageBlock);
      writeFileSync(
        join(checkDirectory, 'tsconfig.json'),
        `${JSON.stringify({ extends: `../${outputRelativePath}/tsconfig.json`, include: ['usage.ts'] }, null, 2)}\n`,
      );
      const run = await runBin(
        'typescript/bin/tsc',
        ['--noEmit', '-p', checkDirectory],
        mainDirectory,
      );
      expect(run.stdout).toBe('');
      expect(run.exitCode).toBe(0);
    },
    testTimeoutMs,
  );
});
