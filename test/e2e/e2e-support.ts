import { cpSync, existsSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  ContractRow,
  EnvService,
  type IChildProcessOutcome,
  type IConformanceReport,
} from '@stainlex/core';
import { createMockServerModule } from '@stainlex/mock-server';
import { Ajv } from 'ajv';

import type { IJsonReport } from '../../apps/cli/src/interfaces/i-json-report.js';
import { cliResultSchema } from '../../apps/cli/src/schemas/cli-result.schema.js';
import {
  compileStrictly,
  type ICompileOutcome,
} from '../../packages/targets/typescript/src/test-support/typescript-compile.spec-support.js';
import {
  resolveFrozenCacheEnvironment,
  resolveReleaseAgeEnvironment,
} from '../../tools/lib/seed-release-age.mjs';
import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';
import { listFiles } from '../support/tree-manifest.mts';

// The tree helpers live in `test/support` so `tools/hash-build-output.mjs` hashes exactly as the suites do.
export { hashTree, listFiles } from '../support/tree-manifest.mts';

/**
 * What the end-to-end suites share: running the built CLI and the toolchain as child processes,
 * copying a fixture into a scratch directory, hashing an output tree and running a generated SDK's
 * own tests against Prism.
 *
 * The CLI runs from its build output under plain Node (`apps/cli/dist/main.js`), exactly as a user
 * runs it; `pnpm check` builds before it runs the suites.
 *
 * Every child process runs asynchronously through `ChildProcessService`, with a time limit that
 * kills its whole process tree. A blocking spawn would stop the event loop that drains Prism's
 * output, and a hung Jest or Prism would hang the suite instead of failing it. A timed-out CLI is
 * sent SIGTERM first and given a longer grace than its own, so it can kill its own check commands
 * (which run in their own process groups) before its group is killed.
 *
 * Each suite copies its fixture below its own directory under `test/e2e/.tmp`, so suites that run
 * in parallel never clear each other's scratch copies.
 */

export const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');
const scratchRoot = join(repositoryRoot, 'test/e2e/.tmp');
const nodeRequire = createRequire(import.meta.url);
const envService = new EnvService();
const childProcessService = new ChildProcessService(envService, childProcessKillGraceMs * 5);

/**
 * The cache directory every CLI and bin child gets as `STAINLEX_CACHE_DIR`, inside the suites' scratch
 * (release 0.1, D-6), so no e2e run writes to the user's own cache. It sits inside the repository, so
 * the conformance builds under it resolve the fixtures' dependencies offline (D78).
 *
 * With it, the seeded offline check environment (task 1350): every `build` of a Python or Go SDK runs its
 * real checks on the seeded uv wheelhouse, pyright and Go module cache, never the network (P8).
 */
export const cacheEnvironment: Readonly<Record<string, string>> = {
  STAINLEX_CACHE_DIR: join(scratchRoot, 'cache'),
  ...resolveSeededCheckEnvironment(repositoryRoot),
};

/** How long one child process may run before its tree is killed and the test fails. */
const childTimeoutMs = 240_000;

/** A test's own limit: above one child's and its kill grace, so the child's timeout reports a hang. */
export const testTimeoutMs = 300_000;

/**
 * The cap on the CLI's kept output: its `--format json` document, a few KB for a fixture. A
 * document cut by the cap would fail `JSON.parse` loudly rather than pass silently.
 */
const cliOutputLimitChars = 1_000_000;

/** The cap on other commands' kept output: enough to read a failure. */
const toolOutputLimitChars = 20_000;

/** The counts of Jest's `--json` result that the suites check. */
export interface IJestSummary {
  /** Whether every test suite passed. */
  success: boolean;
  /** How many tests ran. */
  numTotalTests: number;
  /** How many passed. */
  numPassedTests: number;
  /** How many failed. */
  numFailedTests: number;
  /** How many were skipped. */
  numPendingTests: number;
  /** Each test file's result. */
  testResults: readonly IJestFileResult[];
}

/** One test file's result in Jest's `--json` output. */
export interface IJestFileResult {
  /** The file's absolute path. */
  name: string;
  /** Each test in it. */
  assertionResults: readonly IJestAssertionResult[];
}

/** One test's result in Jest's `--json` output. */
export interface IJestAssertionResult {
  /** The test's title. */
  title: string;
  /** How it ended: `pending` is a skipped test. */
  status: 'passed' | 'failed' | 'pending' | 'todo' | 'skipped' | 'disabled' | 'focused';
}

/** A run's tests in two groups: those that call the mock server, and the rest. */
export interface ISplitAssertions {
  /** The endpoint tests: every test in a file under `tests/api-resources/`. */
  endpoint: readonly IJestAssertionResult[];
  /** The other tests: the SDK's client-core unit tests (M2c tasks 125, 126). */
  unit: readonly IJestAssertionResult[];
}

/** What a run of a generated SDK's own Jest suite against Prism, or of its `scripts/test`, reported. */
export interface IGeneratedTestRun {
  /** How Jest ended and what it printed. */
  run: IChildProcessOutcome;
  /** Jest's `--json` result, read from its output file; `null` when Jest wrote none. */
  report: IJestSummary | null;
}

/** How `runGeneratedSdkTestScript` reaches the mock server, and what else the script's run sets. */
export interface IGeneratedScriptOptions {
  /**
   * Whether a mock server this helper starts serves the tests, with `TEST_API_BASE_URL` pointing at
   * it, so `scripts/test` starts none; otherwise `scripts/test` starts its own.
   */
  isMockServedElsewhere: boolean;
  /**
   * Variables set on top of the inherited environment, such as `offlineInstallEnvironment` for an
   * SDK installed from the local store. None by default.
   */
  environment?: Readonly<Record<string, string>>;
}

/**
 * Leaves the generated MCP server's row out of a report, for the suites of the other targets: none of them runs
 * one (`addMcpRowExceptions`, M9 task 762).
 *
 * @param report - the report of an unfiltered run.
 * @returns the report with the results and the excepted rows of every other row.
 */
export function withoutMcpRow(report: IConformanceReport): IConformanceReport {
  return {
    ...report,
    results: report.results.filter(({ row }) => row !== ContractRow.mcp),
    exceptedRows: report.exceptedRows.filter((row) => row !== ContractRow.mcp),
  };
}

/**
 * Keeps a package manager to what its local store already holds, with no network (M2-Q33): npm's
 * `npm_config_offline` and pnpm 11's own `pnpm_config_offline`, because pnpm 11 no longer reads the
 * `npm_config_` spelling. pnpm resolves with the seed's own release-age cutoff, so it chooses what the seed chose (R86).
 */
export const offlineInstallEnvironment: Readonly<Record<string, string>> = {
  npm_config_offline: 'true',
  pnpm_config_offline: 'true',
  ...resolveReleaseAgeEnvironment(new EnvService().resolveProcessEnvironment(), new Date()),
};

/** The same for an install frozen to a lockfile, which resolves nothing and reads a cache of its own. */
export const frozenInstallEnvironment: Readonly<Record<string, string>> = {
  npm_config_offline: 'true',
  pnpm_config_offline: 'true',
  ...resolveFrozenCacheEnvironment(new EnvService().resolveProcessEnvironment()),
};

/**
 * How many Jest workers a generated SDK's `scripts/test` may use here: the e2e suites run on a
 * laptop that shut down from too many Node processes.
 */
const sdkScriptJestWorkers = 2;

/** One CLI run: how it ended and its result, validated against the published result schema. */
export interface ICliRun {
  /** How the CLI ended and what it printed. */
  outcome: IChildProcessOutcome;
  /** Its `--format json` result. */
  result: IJsonReport;
}

/**
 * One item a feature spec documents, such as an error status or a pagination kind, and the scenario
 * that proves it (F20 acceptance 1, M2b task 85).
 */
export interface IDocumentedItemScenario {
  /** The item, as a failure names it: `status 418`, `handler break`. */
  item: string;
  /** The id of the scenario that must pass for it. */
  scenarioId: string;
}

/** The codes only `build` can raise: its target's check commands, which `lint` never runs. */
export const checkCommandCodes: readonly string[] = ['LinterCommandError', 'TestCommandError'];

const ajv = new Ajv({ allErrors: true });
const validateCliResult = ajv.compile(cliResultSchema);

/**
 * Returns a suite's scratch directory, `test/e2e/.tmp/<suite>`.
 *
 * @param suite - the suite's directory name.
 * @returns the directory; it is not created.
 */
export function resolveSuiteScratchRoot(suite: string): string {
  return join(scratchRoot, suite);
}

/**
 * Copies a fixture, workspace file included, into a fresh scratch directory.
 *
 * @param fixtureDirectory - the fixture.
 * @param directory - the scratch directory; anything already there is removed first.
 * @returns the scratch directory.
 */
export function copyFixture(fixtureDirectory: string, directory: string): string {
  rmSync(directory, { recursive: true, force: true });
  cpSync(fixtureDirectory, directory, { recursive: true });
  return directory;
}

/**
 * Runs the CLI with `--format json` and validates its result against `cliResultSchema`, the schema
 * `stainlex schema --result` prints (F42 acceptance 5).
 *
 * @param cwd - where it runs.
 * @param args - the command line after `stainlex`, without `--format`.
 * @param timeoutMs - how long it may run; defaults to one child's limit.
 * @param environment - as `runCli` takes it.
 * @returns how it ended and its result.
 */
export async function runJson(
  cwd: string,
  args: readonly string[],
  timeoutMs: number = childTimeoutMs,
  environment: Readonly<Record<string, string>> = {},
): Promise<ICliRun> {
  const outcome = await runCli(cwd, [...args, '--format', 'json'], timeoutMs, environment);
  return { outcome, result: parseCliReport(outcome.stdout) };
}

/**
 * Parses what `--format json` printed, and validates it against `cliResultSchema`.
 *
 * @param stdout - the output.
 * @returns the result.
 * @throws Error when it is no JSON, or does not fit the schema.
 */
export function parseCliReport(stdout: string): IJsonReport {
  const parsed: unknown = JSON.parse(stdout);
  if (!validateCliResult(parsed)) {
    throw new Error(
      `the result does not fit the result schema: ${ajv.errorsText(validateCliResult.errors)}`,
    );
  }
  return parsed;
}

/**
 * Drops the findings only a build's check commands raise.
 *
 * @param result - a `build` result.
 * @returns its other findings, in order.
 */
export function withoutCheckCommandFindings(result: IJsonReport): IJsonReport['diagnostics'] {
  return result.diagnostics.filter(({ code }) => !checkCommandCodes.includes(code));
}

/**
 * Runs the built `stainlex` CLI under plain Node.
 *
 * @param cwd - where it runs.
 * @param args - the command line after `stainlex`.
 * @param timeoutMs - how long it may run; defaults to one child's limit.
 * @param environment - variables to set on top of the inherited environment and
 *   `STAINLEX_CACHE_DIR`, which points into the suites' scratch unless this sets it.
 * @returns how it ended and what it printed.
 */
export function runCli(
  cwd: string,
  args: readonly string[],
  timeoutMs: number = childTimeoutMs,
  environment: Readonly<Record<string, string>> = {},
): Promise<IChildProcessOutcome> {
  return childProcessService.run({
    command: process.execPath,
    args: [cliPath, ...args],
    cwd,
    environment: { ...cacheEnvironment, ...environment },
    timeoutMs,
    outputLimitChars: cliOutputLimitChars,
    isEnvironmentIsolated: false,
  });
}

/**
 * Runs a package bin from stainlex's root installation, the way the build's check steps do.
 *
 * @param bin - the bin's module specifier, for example `typescript/bin/tsc`.
 * @param args - its arguments.
 * @param cwd - where it runs.
 * @param environment - variables to set on top of the inherited environment and
 *   `STAINLEX_CACHE_DIR`, which points into the suites' scratch unless this sets it.
 * @returns how it ended and what it printed.
 */
export function runBin(
  bin: string,
  args: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>> = {},
): Promise<IChildProcessOutcome> {
  return childProcessService.run({
    command: process.execPath,
    args: [nodeRequire.resolve(bin), ...args],
    cwd,
    environment: { ...cacheEnvironment, ...environment },
    timeoutMs: childTimeoutMs,
    outputLimitChars: toolOutputLimitChars,
    isEnvironmentIsolated: false,
  });
}

/**
 * Runs any command as a child process under the suite's time and output limits.
 *
 * @param command - the executable.
 * @param args - its arguments.
 * @param cwd - where it runs.
 * @param environment - variables to set on top of the inherited environment.
 * @returns how it ended and what it printed.
 */
export function runTool(
  command: string,
  args: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>> = {},
): Promise<IChildProcessOutcome> {
  return childProcessService.run({
    command,
    args,
    cwd,
    environment,
    timeoutMs: childTimeoutMs,
    outputLimitChars: toolOutputLimitChars,
    isEnvironmentIsolated: false,
  });
}

/**
 * Type-checks a built SDK, as it sits on disk, under both kinds of consumer's flags (R35): the
 * SDK's own, then a tsconfig that sets only `strict`, with `skipLibCheck` off. Its `src/` and
 * generated `tests/` are checked, the tests against the SDK's own entry point.
 *
 * @param outputPath - the directory the build wrote the SDK to.
 * @param scratchDirectory - an existing directory to compile in, kept apart from the build.
 * @param packageName - the SDK's package name, which its generated tests import.
 * @returns tsc's exit status and its output, which is empty on success.
 */
export function compileBuiltSdk(
  outputPath: string,
  scratchDirectory: string,
  packageName: string,
): ICompileOutcome {
  const files = listFiles(outputPath).map((path) => ({
    path,
    content: readFileSync(join(outputPath, path), 'utf8'),
  }));
  return compileStrictly(files, scratchDirectory, packageName);
}

/**
 * Asks the operating system for a free localhost port.
 *
 * @returns the port, already released.
 */
async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') {
    throw new Error('no TCP address was assigned');
  }
  return address.port;
}

/**
 * The port whose listener is the lock on the shared mock address, `127.0.0.1:4010`, that a generated
 * SDK's `scripts/test` starts its own Prism on (OD-68(b)). The e2e files run in parallel, and that
 * address is fixed in the generated scripts, so two such runs at once would share, and stop, one
 * Prism. The port next to it, so it is easy to tell what holds it.
 */
const sharedMockAddressLockPort = 4011;

/** How long a run waiting for the shared mock address sleeps between attempts to take it. */
const sharedMockAddressPollMs = 500;

/**
 * Takes the lock on the shared mock address: listens on {@link sharedMockAddressLockPort}, and waits
 * while anything else listens there, another e2e worker or another checkout's on this machine.
 *
 * @returns the listener; closing it releases the lock.
 * @throws Error when the lock is still taken after one test's time limit.
 * @remarks
 * A listening port rather than a lock file: the operating system frees it when its process ends, so
 * a killed run never leaves a stale lock behind.
 */
async function lockSharedMockAddress(): Promise<Server> {
  const deadline = Date.now() + testTimeoutMs;
  for (;;) {
    const server = createServer();
    const isListening = await new Promise<boolean>((resolve, reject) => {
      server.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE') {
          resolve(false);
          return;
        }
        reject(error);
      });
      server.listen(sharedMockAddressLockPort, '127.0.0.1', () => resolve(true));
    });
    if (isListening) {
      return server;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `the shared mock address lock (127.0.0.1:${String(sharedMockAddressLockPort)}) stayed taken for ${String(testTimeoutMs)} ms`,
      );
    }
    await delay(sharedMockAddressPollMs);
  }
}

/** The folder of a generated SDK's endpoint tests, as a forward-slash path fragment. */
const endpointTestDirectory = '/tests/api-resources/';

/**
 * Splits a run's tests into the endpoint tests, which call the mock, and the others: the SDK's
 * client-core unit tests. A suite pins its endpoint-test count this way, so a client-core test
 * added to the SDK changes no suite's expectation.
 *
 * @param testRun - a run of the SDK's Jest suite or of its `scripts/test`.
 * @returns each group's tests, with their status; both empty when Jest wrote no result.
 */
export function splitAssertions(testRun: IGeneratedTestRun): ISplitAssertions {
  const files = testRun.report?.testResults ?? [];
  const toAssertions = (isEndpoint: boolean): readonly IJestAssertionResult[] =>
    files
      .filter(
        ({ name }) => name.replaceAll('\\', '/').includes(endpointTestDirectory) === isEndpoint,
      )
      .flatMap(({ assertionResults }) => assertionResults);
  return { endpoint: toAssertions(true), unit: toAssertions(false) };
}

/**
 * Serves a spec with Prism while something runs.
 *
 * @param specPath - the spec.
 * @param use - what runs, given the server's address.
 * @returns what it returned; the server is stopped, also when it throws.
 */
export async function serveMock<TResult>(
  specPath: string,
  use: (baseUrl: string) => TResult | Promise<TResult>,
): Promise<TResult> {
  const { mockServer } = createMockServerModule(childProcessService);
  const handle = await mockServer.start(specPath, await findFreePort());
  try {
    return await use(handle.baseUrl);
  } finally {
    await handle.stop();
  }
}

/**
 * Runs a generated SDK's own Jest suite against Prism serving its bundled spec, with
 * `TEST_API_BASE_URL` pointing at it.
 *
 * @param outputPath - the generated SDK.
 * @param resultPath - where Jest writes its full `--json` result: only a bounded tail of a child's
 *   output is kept.
 * @returns how Jest ended and its result, `null` when it wrote none.
 */
export async function runGeneratedTests(
  outputPath: string,
  resultPath: string,
): Promise<IGeneratedTestRun> {
  return serveMock(join(outputPath, 'scripts/mock-spec.json'), async (baseUrl) => {
    const run = await runBin(
      'jest/bin/jest',
      ['--ci', '--json', `--outputFile=${resultPath}`, 'tests'],
      outputPath,
      { TEST_API_BASE_URL: baseUrl },
    );
    const report = existsSync(resultPath)
      ? (JSON.parse(readFileSync(resultPath, 'utf8')) as IJestSummary)
      : null;
    return { run, report };
  });
}

/**
 * Installs a generated SDK's dependencies with no network: a `node_modules` link to stainlex's own
 * installation, which holds the SDK's devDependencies (Jest, ts-jest, Prism, TypeScript). This is the
 * offline install of M2-Q33 for the e2e suites that run an SDK's own scripts.
 *
 * @param outputPath - the generated SDK.
 * @returns a function that removes the link only, so removing the SDK afterwards never reaches into
 *   stainlex's installation.
 */
export function linkSdkDependencies(outputPath: string): () => void {
  const link = join(outputPath, 'node_modules');
  symlinkSync(join(repositoryRoot, 'node_modules'), link, 'junction');
  return () => {
    if (existsSync(link)) {
      unlinkSync(link);
    }
  };
}

/**
 * Clones a generated SDK as a fresh repository, the way a user gets it (F34 acceptance 5, M2-Q33):
 * a copy of the output is committed to a repository of its own beside the clone, then cloned, so the
 * build's output itself is left as written. Line endings are kept as written, so the bash scripts
 * keep their LF endings on Windows.
 *
 * @param outputPath - the generated SDK.
 * @param clonePath - where the clone goes; it must not exist yet. It must sit outside stainlex's
 *   repository, or the package manager installs into stainlex's own workspace instead.
 * @returns how the clone ended.
 */
export async function cloneSdkRepository(
  outputPath: string,
  clonePath: string,
): Promise<IChildProcessOutcome> {
  const originPath = `${clonePath}-origin`;
  cpSync(outputPath, originPath, { recursive: true });
  // Isolated, so a `GIT_DIR` inherited from a git hook (the pre-push `pnpm check`) cannot point these
  // commands at stainlex's own repository instead of the copy.
  const git = (args: readonly string[], cwd: string): Promise<IChildProcessOutcome> =>
    childProcessService.run({
      command: 'git',
      args: ['-c', 'core.autocrlf=false', ...args],
      cwd,
      environment: {},
      timeoutMs: childTimeoutMs,
      outputLimitChars: toolOutputLimitChars,
      isEnvironmentIsolated: true,
    });
  await git(['init', '--quiet'], originPath);
  await git(['add', '--all'], originPath);
  await git(
    [
      '-c',
      'user.name=stainlex e2e',
      '-c',
      'user.email=e2e@stainlex.invalid',
      'commit',
      '--quiet',
      '-m',
      'Generated SDK',
    ],
    originPath,
  );
  return git(['clone', '--quiet', originPath, clonePath], originPath);
}

/**
 * Installs a cloned SDK's dependencies with its own `scripts/bootstrap`, from the local package
 * store only (M2-Q33): unlike `linkSdkDependencies`, the SDK's own devDependencies are installed into
 * its own `node_modules`, as a user's bootstrap does.
 *
 * @param sdkPath - the cloned SDK.
 * @returns how the script ended and what it printed.
 */
export function installSdkDependenciesOffline(sdkPath: string): Promise<IChildProcessOutcome> {
  return runTool('bash', ['scripts/bootstrap'], sdkPath, offlineInstallEnvironment);
}

/**
 * Runs a generated SDK's own `scripts/test`, as a user does, with Jest's `--json` result written
 * to a file and its workers capped.
 *
 * @param outputPath - the generated SDK, with its dependencies linked.
 * @param resultPath - where Jest writes its full `--json` result.
 * @param options - how the mock server is reached.
 * @returns how the script ended and Jest's result, `null` when Jest wrote none.
 * @remarks
 * `scripts/test` passes its arguments to Jest, which is how `--maxWorkers` reaches it. Without a mock
 * served elsewhere the run sets no `TEST_API_BASE_URL`: an empty one would defeat the generated
 * tests' `??` fallback to the shared mock address, so the variable must not be set in the
 * environment the suite runs in. A script that starts its own mock does so on the shared mock address,
 * so it runs only while it holds that address's lock: one at a time across the e2e files (OD-68(b)).
 */
export async function runGeneratedSdkTestScript(
  outputPath: string,
  resultPath: string,
  options: IGeneratedScriptOptions,
): Promise<IGeneratedTestRun> {
  const { mockServer } = createMockServerModule(childProcessService);
  const handle = options.isMockServedElsewhere
    ? await mockServer.start(join(outputPath, 'scripts/mock-spec.json'), await findFreePort())
    : null;
  const sharedMockAddressLock = handle === null ? await lockSharedMockAddress() : null;
  try {
    const run = await runTool(
      'bash',
      [
        'scripts/test',
        '--ci',
        '--json',
        `--outputFile=${resultPath}`,
        `--maxWorkers=${String(sdkScriptJestWorkers)}`,
      ],
      outputPath,
      {
        ...options.environment,
        ...(handle === null ? {} : { TEST_API_BASE_URL: handle.baseUrl }),
      },
    );
    const report = existsSync(resultPath)
      ? (JSON.parse(readFileSync(resultPath, 'utf8')) as IJestSummary)
      : null;
    return { run, report };
  } finally {
    sharedMockAddressLock?.close();
    await handle?.stop();
  }
}

/**
 * Says whether `TEST_API_BASE_URL` is set in the environment the suite runs in. Every child process
 * inherits it and none can unset it, so a run of a generated SDK's `scripts/test` against its own
 * mock must not start with it set.
 *
 * @returns `true` when it is set, to anything, the empty string included.
 */
export function isTestBaseUrlSet(): boolean {
  return 'TEST_API_BASE_URL' in envService.resolveChildEnvironment({});
}
