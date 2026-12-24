import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type IChildProcessOutcome, stainlexVersion } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IToolchainPackageLock } from '../../apps/action/tools/toolchain-lockfile.mjs';
import type { IConformanceJsonReport } from '../../apps/cli/src/interfaces/i-conformance-json-report.js';
import type { IJsonReport } from '../../apps/cli/src/interfaces/i-json-report.js';
import { checkCommandCodes, repositoryRoot, testTimeoutMs } from './e2e-support.js';
import type { IDenoSetupOutcome, IMonitorWriteOutcome } from '../../packages/monitor/src/index.js';
import type { IScriptedServerHandle } from '../../packages/monitor/src/test-support/monitor.spec-support.js';
import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';
import { startEgressSentinel } from '../support/egress-sentinel.mts';
import type { IEgressSentinel } from '../support/interfaces/i-egress-sentinel.js';
import type { IDenoMirror, IInstalledCli } from './interfaces/i-release-tarball.js';
import {
  cardsListRoute,
  cardsSourceArguments,
  egressControlAttempt,
  importBucket,
  listAnnouncedUrls,
  listCheckOutcomes,
  listHostSetupUrls,
  listNonLoopbackUrls,
  listPrintedUrls,
  provideCheckVariables,
  resolveDenoAsset,
  runEgressControl,
  signedQuery,
  startBucketServer,
  startDenoMirror,
  toMonitorRunArguments,
  toSetupEnvironment,
  toWatchedEnvironment,
  writeProductionEnvironment,
} from './release-tarball-monitor-support.js';
import {
  hashTimeoutMs,
  installPackedCli,
  listInstalledTree,
  listTreeDifferences,
  runInstalledCli,
  runIsolatedNode,
  suiteScratchRoot,
} from './release-tarball-support.js';

/**
 * Release 0.1, R3, tasks 1122 and 1123: the packed `@stainlex/cli` installed with npm, never pnpm, into an empty
 * project outside the repository, offline, the way a user installs it from a registry; then the
 * installed CLI prints its version, builds the determinism fixtures byte-identical to the repository
 * build, runs the TypeScript checks with the tsc and Jest it installed, and runs a webhook and a
 * WebSocket conformance scenario whose SDKs resolve `ws`, `standardwebhooks` and `@types/ws` from the
 * CLI's own install, and Python and Go conformance, whose environments it builds on first use (M18 task
 * 1355). How the tarball is published and installed is in `release-tarball-support.ts`.
 *
 * Then every monitor command family runs from the install (task 1123): `import runscope`, `generate` and `run`
 * against scripted servers; `setup` (with `--platform linux-x64` too) from a loopback mirror of the seeded Deno zips
 * and registry files, its refusal of a tampered zip, and a scripted check on what it set up; `init --target github`
 * and `bundle --target aws-lambda`. Nothing leaves the machine. The mirror is in `release-tarball-monitor-support.ts`.
 *
 * Needs `pnpm build` (the pack bundles the build) and `pnpm seed:release-install` (the offline npm
 * cache); the suite fails naming the seed command when the seed is missing. The Python and Go conformance
 * cases also need uv and Go on `PATH` and the seeded caches (`pnpm seed:python`, `pnpm seed:go`), as CI has.
 */

/** The TypeScript fixture whose build runs the generated SDK's checks. */
const checkedFixture = join(repositoryRoot, 'test/fixtures/acme/m0');

/** The conformance scenarios that need the CLI's own `standardwebhooks`, `ws` and `@types/ws`. */
const dependencyScenarios = ['f17-acceptance-1', 'f14-websocket-exchange'];

/** The scenario the Python and Go drivers run from the package: one call, on both of each driver's variants. */
const packageScenario = 'f10-acceptance-1-a';

/** The project, the copied npm cache and `STAINLEX_CACHE_DIR`: outside the repository. */
const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-release-tarball-'));

let installed: IInstalledCli;

/**
 * What the installed CLI's Python and Go conformance runs get (M18 task 1355), since the isolated child
 * has only `PATH`, `SYSTEMROOT`, `TEMP` and `TMP`: the seeded offline environment, so the first-use install
 * reaches the seeded wheelhouse, interpreters and module proxy instead of the network (P8), and a home,
 * uv cache and Go build cache in the scratch directory. The determinism builds get it too: their Python and
 * Go fixtures run their checks (task 1350), and `go build` refuses to run with no build cache and no home.
 *
 * @param stainlexCacheDirectory - the run's `STAINLEX_CACHE_DIR`.
 * @returns the variables.
 */
function toPackageConformanceEnvironment(
  stainlexCacheDirectory: string,
): Readonly<Record<string, string>> {
  const home = join(installed.scratchDirectory, 'home');
  return {
    ...resolveSeededCheckEnvironment(repositoryRoot),
    STAINLEX_CACHE_DIR: stainlexCacheDirectory,
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: join(home, 'local'),
    APPDATA: join(home, 'roaming'),
    UV_CACHE_DIR: join(installed.scratchDirectory, 'uv-cache'),
    GOCACHE: join(installed.scratchDirectory, 'go-build'),
    GOPATH: join(installed.scratchDirectory, 'go'),
  };
}

beforeAll(async () => {
  rmSync(suiteScratchRoot, { recursive: true, force: true });
  installed = await installPackedCli(scratchDirectory);
}, testTimeoutMs);

afterAll(() => {
  // `rmSync` removes a link, it never follows one.
  rmSync(scratchDirectory, { recursive: true, force: true });
  rmSync(suiteScratchRoot, { recursive: true, force: true });
});

describe('the packed CLI installed with npm', () => {
  it('installs the tarball with npm into an empty project, offline', () => {
    const lock = JSON.parse(
      readFileSync(join(installed.projectDirectory, 'package-lock.json'), 'utf8'),
    ) as IToolchainPackageLock;

    expect(installed.installOutput).toMatch(/added \d+ packages/);
    expect(existsSync(installed.binPath)).toBe(true);
    expect(lock.packages['node_modules/@stainlex/cli']).toMatchObject({
      version: stainlexVersion,
      hasShrinkwrap: true,
    });
  });

  it(
    'installs exactly the shrinkwrapped tree',
    async () => {
      const tree = await listInstalledTree(installed);

      expect(listTreeDifferences(tree, installed.shrinkwrap)).toEqual([]);
    },
    testTimeoutMs,
  );

  it(
    'prints the release version',
    async () => {
      const run = await runInstalledCli(installed, installed.projectDirectory, ['--version']);

      expect(run.exitCode).toBe(0);
      expect(run.stdout.trim()).toBe(stainlexVersion);
    },
    testTimeoutMs,
  );

  it(
    'builds the TypeScript fixture byte-identical to the repository build',
    async () => {
      const manifests = join(installed.scratchDirectory, 'manifests');
      const hash = (label: string, cliPath: string): ReturnType<typeof runIsolatedNode> =>
        runIsolatedNode(
          ['tools/hash-build-output.mjs', '--cli', cliPath, '--out', manifests, '--os', label],
          repositoryRoot,
          toPackageConformanceEnvironment(installed.cacheDirectory),
          hashTimeoutMs,
        );
      const installedRun = await hash('installed', installed.binPath);
      const repositoryRun = await hash('repository', join(repositoryRoot, 'apps/cli/dist/main.js'));
      const comparison = await runIsolatedNode(
        [
          'tools/compare-determinism.mjs',
          join(manifests, 'determinism-repository.json'),
          join(manifests, 'determinism-installed.json'),
        ],
        repositoryRoot,
        {},
      );

      expect([installedRun.exitCode, repositoryRun.exitCode], installedRun.output).toEqual([0, 0]);
      expect(comparison.exitCode, comparison.output).toBe(0);
    },
    hashTimeoutMs * 2 + testTimeoutMs,
  );

  it(
    'runs the TypeScript checks with the installed tsc and jest',
    async () => {
      const directory = join(installed.scratchDirectory, 'acme-m0');
      cpSync(checkedFixture, directory, { recursive: true });

      const run = await runInstalledCli(installed, directory, ['build', '--format', 'json']);
      const report = JSON.parse(run.stdout) as IJsonReport;

      expect(run.exitCode, run.output).toBe(0);
      expect(report.diagnostics.filter(({ code }) => checkCommandCodes.includes(code))).toEqual([]);
      expect(existsSync(join(directory, 'out/typescript/package.json'))).toBe(true);
    },
    testTimeoutMs,
  );

  it(
    'runs a webhook and a WebSocket conformance scenario on its own dependencies',
    async () => {
      const run = await runInstalledCli(installed, installed.scratchDirectory, [
        'conformance',
        '--target',
        'typescript',
        '--isolated',
        ...dependencyScenarios.flatMap((scenario) => ['--scenario', scenario]),
        '--format',
        'json',
      ]);
      const report = JSON.parse(run.stdout) as IConformanceJsonReport;

      expect(run.exitCode, run.output).toBe(0);
      expect(report.results.map(({ id, outcome }) => `${id} ${outcome}`).sort()).toEqual(
        dependencyScenarios.map((id) => `${id} pass`).sort(),
      );
    },
    testTimeoutMs,
  );

  it.each(['python', 'go'])(
    'runs %s conformance from the package, building its environment on first use',
    async (target) => {
      const run = await runInstalledCli(
        installed,
        installed.scratchDirectory,
        [
          'conformance',
          '--target',
          target,
          '--isolated',
          '--scenario',
          packageScenario,
          '--format',
          'json',
        ],
        toPackageConformanceEnvironment(installed.cacheDirectory),
      );
      const report = JSON.parse(run.stdout) as IConformanceJsonReport;

      expect(run.exitCode, run.output).toBe(0);
      expect(report.results.length).toBe(2);
      expect(report.results.map(({ outcome }) => outcome)).toEqual(['pass', 'pass']);
    },
    testTimeoutMs,
  );

  // Go's cold cache is the unit specs' (`go.conformance-driver.spec`, the runner's toolchain spec): here its
  // SDK's own checks would warm the module cache from the seeded proxy before the driver's probe.
  it(
    'refuses python conformance with exit 2 under --offline before its environment is cached',
    async () => {
      const run = await runInstalledCli(
        installed,
        installed.scratchDirectory,
        [
          'conformance',
          '--target',
          'python',
          '--isolated',
          '--scenario',
          packageScenario,
          '--offline',
        ],
        toPackageConformanceEnvironment(join(installed.scratchDirectory, 'cold-cache')),
      );

      expect(run.exitCode, run.output).toBe(2);
      expect(run.output).toContain(
        'python conformance needs its environment in the cache, and --offline installs nothing',
      );
      expect(run.output).toContain('docs/cli/commands/conformance.md');
    },
    testTimeoutMs,
  );
});

/** The lines `monitor setup` prints after the URLs once it has set this machine up. */
const setUpLabels = ['Deno', 'Script libraries'];

/** The first four bytes of an ELF executable, the Linux Deno the `aws-lambda` layer ships. */
const elfMagic = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);

/** This machine's pinned Deno zip. */
const hostAsset = resolveDenoAsset(`${process.platform}-${process.arch}`);

describe('the monitor commands of the installed CLI', () => {
  /** What every watched command printed: `generate`, `run`, `setup`, `init` and `bundle`. */
  const requestingOutputs: string[] = [];
  const servers: IScriptedServerHandle[] = [];
  let mirror: IDenoMirror;
  let sentinel: IEgressSentinel;

  /**
   * Runs the installed CLI in the scratch directory behind the egress sentinel's proxy, and keeps what it printed for
   * the loopback case.
   *
   * @param args - the command line after `stainlex`.
   * @param environment - the run's own variables.
   * @returns how it ended.
   */
  async function runRequesting(
    args: readonly string[],
    environment: Readonly<Record<string, string>> = {},
  ): Promise<IChildProcessOutcome> {
    const run = await runInstalledCli(installed, installed.scratchDirectory, args, {
      ...toWatchedEnvironment(sentinel),
      ...environment,
    });
    requestingOutputs.push(run.output);
    return run;
  }

  beforeAll(async () => {
    [mirror, sentinel] = await Promise.all([startDenoMirror(), startEgressSentinel()]);
    // The control: the sentinel must see what the installed CLI requests, or an empty record proves nothing.
    expect(await runEgressControl(installed, sentinel)).toEqual([egressControlAttempt]);
  }, testTimeoutMs);

  afterAll(async () => {
    await Promise.all(
      [mirror.release, mirror.registry, sentinel, ...servers].map((server) => server.stop()),
    );
  });

  it(
    'imports a Runscope export, generates checks and runs them against the scripted server',
    async () => {
      const server = await startBucketServer('auth-chain-bucket', [cardsListRoute]);
      servers.push(server);
      const imported = join(installed.scratchDirectory, 'auth-chain');
      const generated = join(installed.scratchDirectory, 'cards');

      const importRun = await importBucket(installed, 'auth-chain-bucket', imported, server.origin);
      const generateArgs = ['--format', 'json', ...cardsSourceArguments, 'monitor', 'generate'];
      const generateRun = await runRequesting([...generateArgs, '--out', generated]);
      writeProductionEnvironment(generated, server.origin);
      const importedRun = await runRequesting(
        toMonitorRunArguments(imported, []),
        provideCheckVariables(imported),
      );
      const generatedRun = await runRequesting(
        [...toMonitorRunArguments(generated, cardsSourceArguments), '--environment', 'production'],
        { CARDS_TOKEN: 'release-tarball-token' },
      );

      expect(importRun.exitCode, importRun.output).toBe(0);
      expect(generateRun.exitCode, generateRun.output).toBe(0);
      expect((JSON.parse(generateRun.stdout) as IMonitorWriteOutcome).writtenPaths.length).toBe(1);
      expect(importedRun.exitCode, importedRun.output).toBe(0);
      expect(listCheckOutcomes(importedRun.stdout)).toEqual([
        'basic-auth-admin passed',
        'header-secrets passed',
        'token-then-resource passed',
      ]);
      expect(generatedRun.exitCode, generatedRun.output).toBe(0);
      expect(listCheckOutcomes(generatedRun.stdout)).toEqual(['cards passed']);
    },
    testTimeoutMs,
  );

  it(
    'writes a GitHub workflow and an aws-lambda bundle',
    async () => {
      const server = await startBucketServer('scripted-bucket');
      servers.push(server);
      const cacheDirectory = join(installed.scratchDirectory, 'bundle-cache');
      const environment = toSetupEnvironment(mirror, cacheDirectory, 'release');
      const checks = join(installed.scratchDirectory, 'scripted-bundle');
      const bundle = join(installed.scratchDirectory, 'bundle');

      const setupArgs = ['monitor', 'setup', '--platform', 'linux-x64'];
      const setup = await runRequesting(setupArgs, environment);
      const importRun = await importBucket(installed, 'scripted-bucket', checks, server.origin);
      const initArgs = ['monitor', 'init', '--target', 'github', '--dir', checks];
      const init = await runRequesting(initArgs);
      const bundleArgs = ['monitor', 'bundle', '--target', 'aws-lambda', '--dir', checks];
      const bundleRun = await runRequesting([...bundleArgs, '--out', bundle], environment);

      expect(setup.exitCode, setup.output).toBe(0);
      expect(listAnnouncedUrls(setup.stdout)).toContain(
        `${mirror.release.origin}/release/${resolveDenoAsset('linux-x64')}`,
      );
      expect(importRun.exitCode, importRun.output).toBe(0);
      expect(init.exitCode, init.output).toBe(0);
      const workflow = join(installed.scratchDirectory, '.github/workflows/stainlex-monitor.yml');
      expect(readFileSync(workflow, 'utf8')).toContain('monitor run --due');
      expect(bundleRun.exitCode, bundleRun.output).toBe(0);
      expect(readFileSync(join(bundle, 'layer/bin/deno')).subarray(0, 4)).toEqual(elfMagic);
      expect(JSON.parse(readFileSync(join(bundle, 'bundle-summary.json'), 'utf8'))).toMatchObject({
        target: 'aws-lambda',
        scripts: 7,
      });
    },
    testTimeoutMs,
  );

  it(
    'sets up Deno from a local server and runs a scripted check',
    async () => {
      const server = await startBucketServer('scripted-bucket');
      servers.push(server);
      const cacheDirectory = join(installed.scratchDirectory, 'setup-cache');
      const environment = toSetupEnvironment(mirror, cacheDirectory, 'release');
      const checks = join(installed.scratchDirectory, 'scripted');

      const setup = await runRequesting(['monitor', 'setup'], environment);
      const importRun = await importBucket(installed, 'scripted-bucket', checks, server.origin);
      const run = await runRequesting(toMonitorRunArguments(checks, []), {
        STAINLEX_CACHE_DIR: cacheDirectory,
        ...provideCheckVariables(checks),
      });
      const announced = listAnnouncedUrls(setup.stdout);
      const lines = setup.stdout.trimEnd().split('\n');

      expect(setup.exitCode, setup.output).toBe(0);
      expect([...announced].sort()).toEqual(listHostSetupUrls(mirror));
      expect(lines.slice(0, announced.length)).toEqual(announced.map((url) => `fetching ${url}`));
      expect(lines.slice(announced.length).map((line) => line.split(':')[0])).toEqual(setUpLabels);
      expect(importRun.exitCode, importRun.output).toBe(0);
      expect(run.exitCode, run.output).toBe(0);
      expect(listCheckOutcomes(run.stdout)).toEqual([
        'collection-checks passed',
        'dates-and-hashes passed',
        'signed-request passed',
      ]);
    },
    testTimeoutMs,
  );

  it(
    'refuses a tampered Deno archive with Monitor/DenoDownloadMismatch',
    async () => {
      const cacheDirectory = join(installed.scratchDirectory, 'tampered-cache');
      const run = await runRequesting(
        ['--format', 'json', 'monitor', 'setup'],
        toSetupEnvironment(mirror, cacheDirectory, 'tampered'),
      );
      const outcome = JSON.parse(run.stdout) as IDenoSetupOutcome;

      expect(run.exitCode, run.output).toBe(1);
      expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoDownloadMismatch']);
      expect(outcome.fetchedUrls).toEqual([`${mirror.release.origin}/tampered/${hostAsset}`]);
      expect(existsSync(cacheDirectory) ? readdirSync(cacheDirectory) : []).toEqual([]);
    },
    testTimeoutMs,
  );

  /*
   * No request leaves loopback, by three records: the egress sentinel saw no attempt from any watched run (its
   * refusing proxy, honoured by the CLI's `fetch` and by `deno cache`, which inherits the CLI's environment); every
   * URL any watched run printed is loopback; and every request the mirror received was announced first.
   * Named limits: `import runscope` of local files runs unwatched (it reads files only), and a script's own Deno is
   * started with an isolated environment, so a request a script made would reach neither the proxy nor a log.
   */
  it('makes no request outside loopback', () => {
    const printed = listPrintedUrls(requestingOutputs);
    const announced = new Set(requestingOutputs.flatMap((output) => listAnnouncedUrls(output)));
    const received = [mirror.release, mirror.registry].flatMap(({ origin, requests }) =>
      requests.map(({ path }) => `${origin}${new URL(path, origin).pathname}`),
    );

    expect(sentinel.attempts).toEqual([]);
    expect(printed.length).toBeGreaterThan(0);
    expect(listNonLoopbackUrls(printed)).toEqual([]);
    expect(requestingOutputs.filter((output) => output.includes(signedQuery))).toEqual([]);
    expect(received.filter((url) => !announced.has(url))).toEqual([]);
    expect(listHostSetupUrls(mirror).filter((url) => !received.includes(url))).toEqual([]);
  });
});
