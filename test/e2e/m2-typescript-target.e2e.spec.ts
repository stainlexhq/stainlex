import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { ContractRow, type IChildProcessOutcome, ScenarioOutcomeKind } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { cliResultSchemaVersion } from '../../packages/core/src/index.js';
import type { IConformanceJsonReport } from '../../apps/cli/src/interfaces/i-conformance-json-report.js';
import {
  discoverRuntimes,
  type IRuntimeCandidate,
  type IRuntimeMatrixEntry,
  runConformanceCli,
  runConformanceOnRuntime,
} from './e2e-runtime-matrix.js';
import { scenariosDirectory } from '../../packages/conformance/src/index.js';
import { replaceOnce } from '../support/replace-once.mjs';
import {
  checkCommandCodes,
  copyFixture,
  type ICliRun,
  type IGeneratedTestRun,
  isTestBaseUrlSet,
  linkSdkDependencies,
  listFiles,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runBin,
  runGeneratedSdkTestScript,
  runJson,
  runTool,
  splitAssertions,
  testTimeoutMs,
  withoutCheckCommandFindings,
} from './e2e-support.js';

/**
 * The M2c TypeScript target, end to end (design §4.5). Each M2c task that proves its behaviour
 * through the CLI adds its own top-level `describe` block here; task 103 created the file.
 *
 * Each scenario copies its fixture into `test/e2e/.tmp/m2-typescript-target/<scenario>`. How the
 * CLI and the toolchain run is in `e2e-support.ts`.
 */

const scratchRoot = resolveSuiteScratchRoot('m2-typescript-target');
const acmeFixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m1');
const outputRelativePath = 'out/typescript';

/** The acme M1 fixture's target block, and the same block under the deprecated `node` name. */
const typescriptTargetLine = 'targets:\n  typescript: { package_name: acme }\n';
const nodeTargetLine = 'targets:\n  node: { package_name: acme }\n';

/** The one `.stats.yml` line that hashes the config file's bytes (D24), so it differs by design. */
const configHashLinePrefix = 'config_hash:';

/**
 * Reads every file of a built SDK, keyed by its POSIX path.
 *
 * @param outputPath - the directory the build wrote.
 * @returns each file's content, in path order.
 */
function readTree(outputPath: string): Map<string, string> {
  return new Map(
    listFiles(outputPath).map((path) => [path, readFileSync(join(outputPath, path), 'utf8')]),
  );
}

/**
 * Drops the `config_hash` line of a `.stats.yml`.
 *
 * @param content - the file's content.
 * @returns the content without that line.
 */
function withoutConfigHash(content: string | undefined): string {
  return (content ?? '')
    .split('\n')
    .filter((line) => !line.startsWith(configHashLinePrefix))
    .join('\n');
}

describe('M2c task 103: targets.node is read as targets.typescript (F21 acceptance 5)', () => {
  let typescriptBuild: ICliRun;
  let nodeBuild: ICliRun;
  let typescriptTree = new Map<string, string>();
  let nodeTree = new Map<string, string>();

  beforeAll(async () => {
    rmSync(join(scratchRoot, 'f21-acceptance-5'), { recursive: true, force: true });
    mkdirSync(join(scratchRoot, 'f21-acceptance-5'), { recursive: true });
    const typescriptDirectory = copyFixture(
      acmeFixtureDirectory,
      join(scratchRoot, 'f21-acceptance-5', 'typescript'),
    );
    const nodeDirectory = copyFixture(
      acmeFixtureDirectory,
      join(scratchRoot, 'f21-acceptance-5', 'node'),
    );
    const configPath = join(nodeDirectory, 'stainlex.yml');
    const typescriptConfig = readFileSync(configPath, 'utf8');
    if (!typescriptConfig.includes(typescriptTargetLine)) {
      throw new Error('the acme M1 fixture no longer ends with its one-line TypeScript target');
    }
    writeFileSync(configPath, typescriptConfig.replace(typescriptTargetLine, nodeTargetLine));
    // One build after the other, not in parallel, to keep the machine's load down.
    typescriptBuild = await runJson(typescriptDirectory, ['build']);
    nodeBuild = await runJson(nodeDirectory, ['build']);
    typescriptTree = readTree(join(typescriptDirectory, outputRelativePath));
    nodeTree = readTree(join(nodeDirectory, outputRelativePath));
  }, testTimeoutMs * 2);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it('f21-acceptance-5: a targets.node config builds byte-identical output to its targets.typescript twin', () => {
    expect(typescriptBuild.outcome.exitCode).toBe(0);
    expect(nodeBuild.outcome.exitCode).toBe(0);
    expect(nodeBuild.result.writtenTargets).toEqual(typescriptBuild.result.writtenTargets);
    expect([...nodeTree.keys()]).toEqual([...typescriptTree.keys()]);
    for (const [path, content] of typescriptTree) {
      if (path !== '.stats.yml') {
        expect(nodeTree.get(path), path).toBe(content);
      }
    }
  });

  it('only the .stats.yml config_hash differs, because it hashes the config file itself (D24)', () => {
    expect(nodeTree.get('.stats.yml')).not.toBe(typescriptTree.get('.stats.yml'));
    expect(withoutConfigHash(nodeTree.get('.stats.yml'))).toBe(
      withoutConfigHash(typescriptTree.get('.stats.yml')),
    );
  });

  it('the node build reports what its twin reports, plus one Migration/DeprecatedTarget Warning at targets.node', () => {
    const nodeFindings = withoutCheckCommandFindings(nodeBuild.result);
    const deprecatedTargetFindings = nodeFindings.filter(
      ({ code }) => code === 'Migration/DeprecatedTarget',
    );

    expect(deprecatedTargetFindings).toMatchObject([
      {
        severity: 'warning',
        location: { config: { file: 'stainlex.yml', keyPath: 'targets.node' } },
      },
    ]);
    expect(nodeFindings.filter(({ code }) => code !== 'Migration/DeprecatedTarget')).toEqual(
      withoutCheckCommandFindings(typescriptBuild.result),
    );
  });
});

describe('M2c task 105: the SDK builds as ES modules and CommonJS behind an exports map (F21 acceptance 2)', () => {
  const scenarioDirectory = join(scratchRoot, 'f21-acceptance-2');
  /** The SDK's `node_modules`: a link to stainlex's installation, which holds its devDependencies. */
  let nodeModulesLink = '';
  let build: ICliRun;
  let outputPath = '';
  let productionDependencies: IChildProcessOutcome;
  let sdkBuild: IChildProcessOutcome;

  beforeAll(async () => {
    rmSync(scenarioDirectory, { recursive: true, force: true });
    mkdirSync(scenarioDirectory, { recursive: true });
    const directory = copyFixture(acmeFixtureDirectory, join(scenarioDirectory, 'acme'));
    build = await runJson(directory, ['build', '--skip-tests']);
    outputPath = join(directory, outputRelativePath);
    // Offline: npm ls reads package.json and node_modules only, and the SDK has no node_modules yet.
    // `--omit=dev` is what npm 11 expands the deprecated `--prod` to.
    productionDependencies = await runTool(
      'bash',
      ['-c', 'npm ls --omit=dev --offline'],
      outputPath,
    );
    nodeModulesLink = join(outputPath, 'node_modules');
    symlinkSync(join(repositoryRoot, 'node_modules'), nodeModulesLink, 'junction');
    sdkBuild = await runTool('bash', ['scripts/build-all'], outputPath);
  }, testTimeoutMs * 2);

  afterAll(() => {
    // The link goes first, so removing the scenario never reaches into stainlex's installation.
    if (nodeModulesLink !== '' && existsSync(nodeModulesLink)) {
      unlinkSync(nodeModulesLink);
    }
    rmSync(scenarioDirectory, { recursive: true, force: true });
  });

  it('f21-acceptance-2: npm ls --prod is empty for the acme fixture', () => {
    expect(build.outcome.exitCode).toBe(0);
    expect(productionDependencies.exitCode, productionDependencies.output).toBe(0);
    expect(productionDependencies.stdout).toContain('acme@0.1.0-alpha.1');
    expect(productionDependencies.stdout).toContain('(empty)');
  });

  it('the built SDK loads by require and by import', async () => {
    const check = "if (typeof m.Acme !== 'function') process.exit(2);";
    const required = await runTool(
      process.execPath,
      ['-e', `const m = require('acme'); ${check}`],
      outputPath,
    );
    const imported = await runTool(
      process.execPath,
      ['--input-type=module', '-e', `const m = await import('acme'); ${check}`],
      outputPath,
    );

    expect(sdkBuild.exitCode, sdkBuild.output).toBe(0);
    expect(existsSync(join(outputPath, 'dist/index.js'))).toBe(true);
    expect(existsSync(join(outputPath, 'dist/index.d.mts'))).toBe(true);
    expect(existsSync(join(outputPath, 'dist-esm'))).toBe(false);
    expect(required.exitCode, required.output).toBe(0);
    expect(imported.exitCode, imported.output).toBe(0);
  });
});

describe('M2c task 120: the runtime matrix on the dual ESM/CJS build (F21 acceptance 1, D72, TS-13)', () => {
  let recordDirectory = '';
  let candidates: IRuntimeCandidate[] = [];
  const matrix: IRuntimeMatrixEntry[] = [];

  beforeAll(async () => {
    // A unique directory per run: lanes and killed runs never collide on one path.
    mkdirSync(scratchRoot, { recursive: true });
    recordDirectory = mkdtempSync(join(scratchRoot, 'f21-acceptance-1-'));
    candidates = discoverRuntimes();
    // One runtime at a time: each run already starts up to four scenario processes.
    for (const [index, candidate] of candidates.entries()) {
      matrix.push(
        await runConformanceOnRuntime(candidate, index === 0, (args) =>
          runConformanceCli(recordDirectory, args),
        ),
      );
    }
    writeFileSync(
      join(recordDirectory, 'matrix.json'),
      `${JSON.stringify(matrix, null, 2)}\n`,
      'utf8',
    );
  }, testTimeoutMs * 8);

  it('f21-acceptance-1 records a result for every runtime found and a gap for each one missing', async ({
    annotate,
  }) => {
    // The record directory is kept, not cleaned: matrix.json is the run's evidence, and `.tmp` is
    // git-ignored scratch. Its path is random, so it is announced here.
    await annotate(`matrix record: ${join(recordDirectory, 'matrix.json')}`);
    expect(matrix.map(({ name }) => name)).toEqual(candidates.map(({ name }) => name));
    for (const entry of matrix) {
      if (entry.executable === null) {
        expect(entry.gap, entry.name).not.toBe('');
        expect(entry.total, entry.name).toBe(0);
      } else {
        expect(entry.gap, entry.name).toBe('');
        expect(entry.passed + entry.failed, entry.name).toBe(entry.total);
        // A run that gave no report has an error; one that gave a report ran something.
        expect(entry.error !== '' || entry.total > 0, `${entry.name} ran no scenario`).toBe(true);
      }
    }
  });

  /**
   * The gate (D64): only Node of the running major gates, and only on scenario failures that
   * survive a rerun. Each scenario that failed the first pass is rerun once on its own through
   * `--scenario`; one that then passes is recorded as `flaky` with its first failure's text and
   * does not fail the gate, one that fails again does. Node 22, Bun and Deno never reach here:
   * their failures and errors are recorded only.
   */
  it('Node of the running major passes every scenario, after one rerun of each that failed (D64 gates it alone)', () => {
    const [defaultNode] = matrix;
    expect(defaultNode?.name).toBe(`node ${process.versions.node.split('.')[0]}`);
    expect(defaultNode?.error).toBe('');
    expect(defaultNode?.failures).toEqual([]);
    expect(defaultNode?.total).toBeGreaterThan(0);
  });
});

describe('M2c task 120: a runtime that fails is recorded, never thrown (D64)', () => {
  const executable = process.execPath;
  const scenarioIdentity = { id: 'f99-stub', fixture: 'stub', row: ContractRow.escapeHatches };

  /** An outcome of the CLI child, with the fields a stub does not set left neutral. */
  function outcomeOf(overrides: Partial<IChildProcessOutcome>): IChildProcessOutcome {
    return {
      exitCode: 0,
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout: '',
      stderr: '',
      output: '',
      outputHead: '',
      outputChars: 0,
      isOutputCut: false,
      ...overrides,
    };
  }

  /** A conformance JSON document whose only scenario passed or failed. */
  function reportOf(isPassed: boolean): IChildProcessOutcome {
    const report: IConformanceJsonReport = {
      schemaVersion: cliResultSchemaVersion,
      target: 'typescript',
      runtime: 'stub 1.0.0',
      results: [
        {
          ...scenarioIdentity,
          outcome: isPassed ? ScenarioOutcomeKind.pass : ScenarioOutcomeKind.fail,
          failures: isPassed ? [] : ['boom'],
        },
      ],
      uncoveredRows: [],
      exceptedRows: [],
      isFailing: !isPassed,
    };
    return outcomeOf({ exitCode: isPassed ? 0 : 1, stdout: JSON.stringify(report) });
  }

  it.each([
    ['timed out', outcomeOf({ timedOut: true, exitCode: null }), 'timed out'],
    ['exited 2', outcomeOf({ exitCode: 2, output: 'usage' }), 'exited 2'],
    ['printed no JSON', outcomeOf({ stdout: 'not json' }), 'printed no JSON'],
    ['printed a wrong document', outcomeOf({ stdout: '{}' }), 'does not fit its schema'],
  ])('a non-gating runtime that %s is an error entry, not a throw', async (_, outcome, cause) => {
    const entry = await runConformanceOnRuntime({ name: 'node 22', executable }, false, () =>
      Promise.resolve(outcome),
    );

    expect(entry.error).toContain(cause);
    expect(entry.isFailing).toBe(true);
    expect(entry.total).toBe(0);
  });

  it('a non-gating runtime with a failed scenario is recorded and not rerun', async () => {
    const invoke = vi.fn(() => Promise.resolve(reportOf(false)));
    const entry = await runConformanceOnRuntime({ name: 'bun', executable }, false, invoke);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(entry.failures).toEqual(['f99-stub: boom']);
    expect(entry.flaky).toEqual([]);
  });

  it('the gating runtime reruns a failed scenario once: a pass is flaky, not failed', async () => {
    const invoke = vi
      .fn<(args: readonly string[]) => Promise<IChildProcessOutcome>>()
      .mockResolvedValueOnce(reportOf(false))
      .mockResolvedValueOnce(reportOf(true));
    const entry = await runConformanceOnRuntime({ name: 'node 24', executable }, true, invoke);

    expect(invoke).toHaveBeenLastCalledWith(['--runtime', executable, '--scenario', 'f99-stub']);
    expect(entry.flaky).toEqual(['f99-stub: boom']);
    expect(entry.failures).toEqual([]);
    expect(entry.isFailing).toBe(false);
  });

  it('the gating runtime that fails the rerun too is failed', async () => {
    const invoke = vi.fn(() => Promise.resolve(reportOf(false)));
    const entry = await runConformanceOnRuntime({ name: 'node 24', executable }, true, invoke);

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(entry.failures).toEqual(['f99-stub: boom']);
    expect(entry.flaky).toEqual([]);
  });
});

/** The client-core unit tests the acme M1 SDK ships: it has pages, and no idempotency header. */
const clientCoreTestFiles = [
  'tests/buildHeaders.test.ts',
  'tests/index.test.ts',
  'tests/pagination.test.ts',
  'tests/retries.test.ts',
  'tests/stringifyQuery.test.ts',
];

describe('M2c tasks 125 and 126: the client-core unit tests pass with no mock server running (Gate TS-8)', () => {
  const scenarioDirectory = join(scratchRoot, 'gate-ts-8-client-core');
  /** The SDK's `node_modules`: a link to stainlex's installation, which holds its devDependencies. */
  let nodeModulesLink = '';
  let outputPath = '';
  let jestRun: IChildProcessOutcome;

  beforeAll(async () => {
    rmSync(scenarioDirectory, { recursive: true, force: true });
    mkdirSync(scenarioDirectory, { recursive: true });
    const directory = copyFixture(acmeFixtureDirectory, join(scenarioDirectory, 'acme'));
    await runJson(directory, ['build', '--skip-tests']);
    outputPath = join(directory, outputRelativePath);
    nodeModulesLink = join(outputPath, 'node_modules');
    symlinkSync(join(repositoryRoot, 'node_modules'), nodeModulesLink, 'junction');
    // `TEST_API_BASE_URL` names an address nothing listens on: a client-core test that read it would fail.
    jestRun = await runBin(
      'jest/bin/jest',
      ['--ci', '--maxWorkers=2', ...clientCoreTestFiles],
      outputPath,
      { TEST_API_BASE_URL: 'http://127.0.0.1:9' },
    );
  }, testTimeoutMs * 2);

  afterAll(() => {
    // The link goes first, so removing the scenario never reaches into stainlex's installation.
    if (nodeModulesLink !== '' && existsSync(nodeModulesLink)) {
      unlinkSync(nodeModulesLink);
    }
    rmSync(scenarioDirectory, { recursive: true, force: true });
  });

  it('the acme SDK has the client-core tests', () => {
    for (const path of clientCoreTestFiles) {
      expect(existsSync(join(outputPath, path)), path).toBe(true);
    }
  });

  it('an SDK with no idempotency header has no idempotency unit test', () => {
    expect(existsSync(join(outputPath, 'tests/idempotency.test.ts'))).toBe(false);
  });

  it('it passes with no mock running', () => {
    expect(jestRun.exitCode, jestRun.output).toBe(0);
    expect(jestRun.output).toMatch(/Tests:\s+\d+ passed, \d+ total/);
    expect(jestRun.output).toContain(
      `Test Suites: ${clientCoreTestFiles.length} passed, ${clientCoreTestFiles.length} total`,
    );
  });
});

describe('M2c task 127: the 30-endpoint fixture, tested through scripts/test of the generated SDK (F35 acceptance 1 to 5)', () => {
  const scenarioDirectory = join(scratchRoot, 'f35-acceptance');
  const endpointsFixtureDirectory = join(repositoryRoot, 'test/fixtures/endpoints-30');
  const skipReason = 'invoices are never deleted against a mock';
  const mockTestsDisabledSetting = 'settings:\n  disable_mock_tests: true\n';
  /** Every endpoint test of the fixture: 30 methods, two tests each. */
  const endpointTestCount = 60;
  /** The two tests of the one method that carries `skip_test_reason`. */
  const configuredSkipCount = 2;
  let unlinkDependencies: ReadonlyArray<() => void> = [];
  let enabledOutputPath = '';
  let disabledOutputPath = '';
  let enabledRun: IGeneratedTestRun;
  let disabledRun: IGeneratedTestRun;
  let externalMockRun: IGeneratedTestRun;

  /**
   * Builds a copy of the fixture without running its tests, and links its dependencies.
   *
   * @param name - the copy's directory name.
   * @param extraConfig - text added to the end of its `stainlex.yml`.
   * @returns the generated SDK's directory.
   */
  async function buildSdk(name: string, extraConfig: string): Promise<string> {
    const directory = copyFixture(endpointsFixtureDirectory, join(scenarioDirectory, name));
    const configPath = join(directory, 'stainlex.yml');
    writeFileSync(configPath, readFileSync(configPath, 'utf8') + extraConfig);
    const build = await runJson(directory, ['build', '--skip-tests']);
    expect(build.outcome.exitCode, build.outcome.output).toBe(0);
    const outputPath = join(directory, outputRelativePath);
    unlinkDependencies = [...unlinkDependencies, linkSdkDependencies(outputPath)];
    return outputPath;
  }

  beforeAll(async () => {
    // An ambient value would decide what acceptances 1 and 3 test, and a child process cannot unset it.
    expect(isTestBaseUrlSet(), 'TEST_API_BASE_URL is set; unset it to run F35 acceptance').toBe(
      false,
    );
    rmSync(scenarioDirectory, { recursive: true, force: true });
    mkdirSync(scenarioDirectory, { recursive: true });
    // One SDK and one Jest run at a time, to keep the machine's load down.
    enabledOutputPath = await buildSdk('enabled', '');
    enabledRun = await runGeneratedSdkTestScript(
      enabledOutputPath,
      join(scenarioDirectory, 'enabled.json'),
      {
        isMockServedElsewhere: false,
      },
    );
    // The first run's Prism left its log behind; acceptance 4 checks that its own run writes none.
    rmSync(join(enabledOutputPath, '.prism.log'), { force: true });
    externalMockRun = await runGeneratedSdkTestScript(
      enabledOutputPath,
      join(scenarioDirectory, 'external.json'),
      { isMockServedElsewhere: true },
    );
    disabledOutputPath = await buildSdk('disabled', mockTestsDisabledSetting);
    disabledRun = await runGeneratedSdkTestScript(
      disabledOutputPath,
      join(scenarioDirectory, 'disabled.json'),
      { isMockServedElsewhere: false },
    );
  }, testTimeoutMs * 4);

  afterAll(() => {
    // The links go first, so removing the scenario never reaches into stainlex's installation.
    for (const unlink of unlinkDependencies) {
      unlink();
    }
    rmSync(scenarioDirectory, { recursive: true, force: true });
  });

  it('f35-acceptance-1: scripts/test runs the 60 endpoint tests of the 30-endpoint fixture against the local mock, and they pass', () => {
    expect(enabledRun.run.exitCode, enabledRun.run.output).toBe(0);
    const { endpoint } = splitAssertions(enabledRun);

    expect(enabledRun.report).toMatchObject({ success: true, numFailedTests: 0 });
    expect(endpoint).toHaveLength(endpointTestCount);
    expect(endpoint.filter(({ status }) => status === 'passed')).toHaveLength(
      endpointTestCount - configuredSkipCount,
    );
    expect(endpoint.filter(({ status }) => status === 'pending')).toHaveLength(configuredSkipCount);
    expect(enabledRun.run.output).toContain('Mock server is running with your OpenAPI spec');
    expect(existsSync(join(enabledOutputPath, '.prism.pid'))).toBe(false);
  });

  it('f35-acceptance-2: a method with skip_test_reason has its reason beside its skipped tests', () => {
    const generated = readFileSync(
      join(enabledOutputPath, 'tests/api-resources/invoices.test.ts'),
      'utf8',
    );
    const skippedTitles = splitAssertions(enabledRun)
      .endpoint.filter(({ status }) => status === 'pending')
      .map(({ title }) => title);

    expect(generated).toContain(
      `// skipped: ${skipReason}\n  test.skip('delete: only required params'`,
    );
    expect(generated).toContain(
      `// skipped: ${skipReason}\n  test.skip('delete: required and optional params'`,
    );
    expect(skippedTitles).toEqual([
      'delete: only required params',
      'delete: required and optional params',
    ]);
  });

  it('f35-acceptance-3: disable_mock_tests skips every endpoint test, and no other test is skipped or fails', () => {
    const { endpoint, unit: unitAssertions } = splitAssertions(disabledRun);

    expect(disabledRun.run.exitCode, disabledRun.run.output).toBe(0);
    // Fails closed: client-core unit tests (task 125) must exist and have run.
    expect(unitAssertions.length).toBeGreaterThan(0);
    expect(endpoint).toHaveLength(endpointTestCount);
    expect(endpoint.every(({ status }) => status === 'pending')).toBe(true);
    expect(disabledRun.report).toMatchObject({ numFailedTests: 0 });
    expect(unitAssertions.every(({ status }) => status === 'passed')).toBe(true);
  });

  it('f35-acceptance-4: with TEST_API_BASE_URL set scripts/test starts no mock server of its own', () => {
    expect(externalMockRun.run.exitCode, externalMockRun.run.output).toBe(0);
    expect(externalMockRun.run.output).toMatch(/Running tests against http:\/\/127\.0\.0\.1:\d+/);
    expect(externalMockRun.run.output).not.toContain('Starting mock server');
    expect(existsSync(join(enabledOutputPath, '.prism.log'))).toBe(false);
    expect(
      splitAssertions(externalMockRun).endpoint.filter(({ status }) => status === 'passed'),
    ).toHaveLength(endpointTestCount - configuredSkipCount);
  });

  it(
    'f35-acceptance-5: a deliberately failing endpoint test makes stainlex build report TestCommandError for typescript',
    async () => {
      // Only the widgets resource is kept, so the build's own Jest run has one test file to run: it
      // takes up to four workers and cannot be capped from here.
      const directory = copyFixture(endpointsFixtureDirectory, join(scenarioDirectory, 'failing'));
      const configPath = join(directory, 'stainlex.yml');
      const config = readFileSync(configPath, 'utf8');
      writeFileSync(
        configPath,
        `${config.slice(0, config.indexOf('  gadgets:'))}${config.slice(config.indexOf('targets:'))}`,
      );
      // A required body integer carries a multipleOf its test value breaks, so Prism answers 422.
      const specPath = join(directory, 'openapi/openapi.yaml');
      const widgetBody =
        '      operationId: create_widget\n      requestBody:\n        required: true\n        content:\n          application/json:\n            schema:\n              type: object\n              required: [name]\n              properties:\n';
      writeFileSync(
        specPath,
        replaceOnce(
          readFileSync(specPath, 'utf8'),
          widgetBody,
          `${widgetBody.replace('[name]', '[name, seats]')}                seats: { type: integer, minimum: 1, multipleOf: 2 }\n`,
        ),
      );

      const build = await runJson(directory, ['build']);

      expect(build.outcome.exitCode).toBe(1);
      expect(build.result.failedTargets).toEqual(['typescript']);
      expect(build.result.diagnostics).toContainEqual(
        expect.objectContaining({ code: 'TestCommandError', target: 'typescript' }),
      );
    },
    testTimeoutMs,
  );
});

/**
 * Every M2c acceptance id, as the Task 137 brief lists them (design §9, D64): F21's criteria 1, 2, 5
 * and 6, F34's 1 to 6 and F35's 1 to 5.
 */
const m2cAcceptanceIds: readonly string[] = [
  'f21-acceptance-1',
  'f21-acceptance-2',
  'f21-acceptance-5',
  'f21-acceptance-6',
  ...[1, 2, 3, 4, 5, 6].map((criterion) => `f34-acceptance-${String(criterion)}`),
  ...[1, 2, 3, 4, 5].map((criterion) => `f35-acceptance-${String(criterion)}`),
];

/** The e2e files that declare M2c acceptance tests (Task 134's moved to their own file, an 800-line cap). */
const m2cAcceptanceFiles: readonly string[] = [
  'test/e2e/m2-typescript-target.e2e.spec.ts',
  'test/e2e/m2-readme-scaffolding.e2e.spec.ts',
];

/**
 * A test title that starts with an acceptance id. Only an `it(` title counts, so the list above and a
 * scratch directory named after an id never match.
 */
const acceptanceTitlePattern = /\bit\(\s*'(f\d+-acceptance-\d+)(?![\d-])/g;

/**
 * Lists every acceptance id the e2e project proves: each `it` title of the M2c files, and each
 * conformance scenario id, which `m2a-conformance.e2e.spec.ts` runs as its own test (F21 acceptance 6
 * is the scenario `client/f21-acceptance-6`, M2c task 117).
 *
 * @returns the ids found.
 */
function listProvedAcceptanceIds(): Set<string> {
  const titleIds = m2cAcceptanceFiles.flatMap((path) =>
    [...readFileSync(join(repositoryRoot, path), 'utf8').matchAll(acceptanceTitlePattern)].map(
      (match) => match[1] ?? '',
    ),
  );
  const scenarioIds = readdirSync(scenariosDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((row) => readdirSync(join(scenariosDirectory, row.name)))
    .filter((fileName) => fileName.endsWith('.yml'))
    .map((fileName) => fileName.slice(0, -'.yml'.length));
  return new Set([...titleIds, ...scenarioIds]);
}

describe('M2c task 137: the M2 proof (design §9, D64)', () => {
  it('every M2c acceptance passes', () => {
    // The e2e run is green only when each test found here passed, so a missing id is the one gap.
    const provedIds = listProvedAcceptanceIds();
    expect(m2cAcceptanceIds.filter((id) => !provedIds.has(id))).toEqual([]);
  });
});

describe('M2c task 138: the request shapes that failed the Cloudflare benchmark pass the build test step against Prism', () => {
  const scenarioDirectory = join(scratchRoot, 'task-138-mock-wire');
  let build: ICliRun;

  beforeAll(async () => {
    rmSync(scenarioDirectory, { recursive: true, force: true });
    mkdirSync(scenarioDirectory, { recursive: true });
    const directory = copyFixture(
      join(repositoryRoot, 'test/fixtures/mock-wire'),
      join(scenarioDirectory, 'wire'),
    );
    build = await runJson(directory, ['build']);
  }, testTimeoutMs * 2);

  afterAll(() => {
    rmSync(scenarioDirectory, { recursive: true, force: true });
  });

  it('every operation is authenticated, a two-item query example is not sent comma-joined, and an invalid content key does not reach Accept', () => {
    const checkFindings = build.result.diagnostics.filter(({ code }) =>
      checkCommandCodes.includes(code),
    );

    expect(checkFindings.map(({ message }) => message)).toEqual([]);
    expect(build.result.failedTargets).toEqual([]);
  });
});
