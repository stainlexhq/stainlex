import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';

import {
  ContractRow,
  type ILoadedScenario,
  type IScenarioRunContext,
  ScenarioOutcomeKind,
} from '@stainlex/conformance';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import type { IChildProcessRequest } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { auditedContractRows } from '../constants/audited-contract-rows.constant.js';
import { resolveConformanceConcurrency } from '../constants/conformance-concurrency.constant.js';
import { ConformanceDriverMissingException } from '../exceptions/conformance-driver-missing.exception.js';
import { childProcessStoppingRefusal } from '../constants/child-process-stopping-refusal.constant.js';
import { ConformanceFixtureBuildException } from '../exceptions/conformance-fixture-build.exception.js';
import { ConformanceStoppedException } from '../exceptions/conformance-stopped.exception.js';
import { ScenarioPatternUnmatchedException } from '../exceptions/scenario-pattern-unmatched.exception.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import { ConformanceRuntimeInvalidException } from '../exceptions/conformance-runtime-invalid.exception.js';
import type { IConformanceReport } from '../interfaces/i-conformance-report.js';
import type { IConformanceRequest } from '../interfaces/i-conformance-request.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { ConformanceRunnerService } from './conformance-runner.service.js';
import {
  createLoadedScenario,
  fakeDriver,
  nodeToolchain,
  passingChildOutcome,
  passingOutcome,
  toPassedResult,
  writeFixtureSources,
  unfilteredRequest,
} from './conformance-runner.spec-support.js';

/** The same run, isolated in its own run directory (OD-68(b)). */
const isolatedRequest: IConformanceRequest = {
  ...unfilteredRequest,
  isIsolated: true,
};

/** Everything each fake recorded. */
interface IRecorded {
  /** The builds asked for. */
  builds: IBuildRequest[];
  /** The compile commands run. */
  compiles: IChildProcessRequest[];
  /** The context of each scenario run. */
  contexts: IScenarioRunContext[];
}

/** Fake parts and what they record. */
interface IFakeParts {
  /** The parts to construct the service with. */
  parts: IConformanceRunnerParts;
  /** What the fakes record. */
  recorded: IRecorded;
}

/**
 * A stand-in runtime executable: a file named `<name>.exe` in a fresh folder.
 *
 * @param root - the folder the runtime's folder goes in.
 * @param name - the runtime's name, which is the file's base name.
 * @returns the file's path.
 */
function createRuntimeFile(root: string, name: string): string {
  const directory = join(root, `runtime-${name}`);
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${name}.exe`);
  writeFileSync(path, '');
  return path;
}

/**
 * An unfiltered run of the `fake` target on a runtime.
 *
 * @param parts - the service's collaborators.
 * @param runtime - the `--runtime` path.
 */
function runOnRuntime(
  parts: IConformanceRunnerParts,
  runtime: string,
): Promise<IConformanceReport> {
  return new ConformanceRunnerService(parts).run({
    target: 'fake',
    scenarioPatterns: null,
    runtime,
    isIsolated: false,
    buildVariant: null,
  });
}

describe('ConformanceRunnerService', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-conformance-runner-'));
  let model: ISdkModel;
  let counter = 0;

  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Builds parts whose every collaborator is a recording fake over a fresh directory.
   *
   * @param scenarios - what the loader returns.
   * @param overrides - fakes to use instead of the passing defaults.
   * @returns the parts and what they record.
   */
  function createParts(
    scenarios: ILoadedScenario[],
    overrides: Partial<IConformanceRunnerParts> = {},
  ): IFakeParts {
    counter += 1;
    const recorded: IRecorded = { builds: [], compiles: [], contexts: [] };
    const parts: IConformanceRunnerParts = {
      buildWithModel: (request) => {
        recorded.builds.push(request);
        return Promise.resolve({ outcome: passingOutcome, model });
      },
      loadScenarios: () => Promise.resolve(scenarios),
      runScenario: (loaded, context) => {
        recorded.contexts.push(context);
        return Promise.resolve(toPassedResult(loaded));
      },
      runChildProcess: (request) => {
        recorded.compiles.push(request);
        return Promise.resolve(passingChildOutcome);
      },
      resolveInstalledPath: (_target, specifier) => join('/installed', specifier),
      toolchain: nodeToolchain,
      drivers: [fakeDriver],
      fixturesDirectory: join(temporaryRoot, `run-${counter}`, 'fixtures'),
      builtFixturesDirectory: join(temporaryRoot, `run-${counter}`, '.fixtures'),
      cpuCount: 8,
      compileTimeoutMs: 1_000,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
      ...overrides,
    };
    writeFixtureSources(parts.fixturesDirectory, scenarios);
    return { parts, recorded };
  }

  it('two scenarios on one fixture build it once', async () => {
    const { parts, recorded } = createParts([
      createLoadedScenario('first', 'basic'),
      createLoadedScenario('second', 'basic'),
    ]);

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['*'],
    });

    expect(recorded.builds.map((request) => request.startDirectory)).toEqual([
      join(parts.builtFixturesDirectory, 'fake-default', 'basic', 'source'),
    ]);
    expect(recorded.builds[0]?.isTestStepSkipped).toBe(true);
    expect(recorded.compiles).toHaveLength(1);
    expect(recorded.compiles[0]?.command).toBe(process.execPath);
    expect(recorded.compiles[0]?.args).toEqual([
      join('/installed', 'fake-compiler/bin/compile'),
      '--project',
      'conformance',
    ]);
    expect(recorded.compiles[0]?.cwd).toBe(
      join(parts.builtFixturesDirectory, 'fake-default', 'basic'),
    );
    expect(recorded.contexts.map((context) => context.fixtureDirectory)).toEqual([
      join(parts.builtFixturesDirectory, 'fake-default', 'basic'),
      join(parts.builtFixturesDirectory, 'fake-default', 'basic'),
    ]);
    expect(report).toEqual({
      target: 'fake',
      results: [
        toPassedResult(createLoadedScenario('first', 'basic')),
        toPassedResult(createLoadedScenario('second', 'basic')),
      ],
      runtime: null,
      uncoveredRows: [],
      exceptedRows: [],
      isFailing: false,
    });
    expect(recorded.contexts.map((context) => context.executable)).toEqual([
      process.execPath,
      process.execPath,
    ]);
  });

  it('a failing build throws ConformanceFixtureBuildException naming the fixture', async () => {
    const failingOutcome: IBuildOutcome = {
      ...passingOutcome,
      isFailing: true,
      diagnostics: [
        {
          code: 'Config/Something',
          severity: DiagnosticSeverity.warning,
          message: 'only a warning',
          location: { spec: null, config: null, surface: null },
          target: null,
          fix: null,
        },
        {
          code: 'Config/Broken',
          severity: DiagnosticSeverity.error,
          message: 'the config is broken',
          location: { spec: null, config: null, surface: null },
          target: null,
          fix: null,
        },
      ],
    };
    const { parts } = createParts([createLoadedScenario('first', 'broken')], {
      buildWithModel: () => Promise.resolve({ outcome: failingOutcome, model: null }),
    });

    const running = new ConformanceRunnerService(parts).run(unfilteredRequest);

    await expect(running).rejects.toThrow(ConformanceFixtureBuildException);
    await expect(running).rejects.toThrow(
      "The conformance fixture 'broken' did not build: Config/Broken: the config is broken",
    );
  });

  it('a driver that does not compile throws ConformanceFixtureBuildException quoting the start of its output', async () => {
    const { parts } = createParts([createLoadedScenario('first', 'basic')], {
      runChildProcess: () =>
        Promise.resolve({
          ...passingChildOutcome,
          exitCode: 2,
          outputHead: 'driver.ts(1,1): error TS2307 first\n',
          output: 'driver.ts(9,9): error TS2304 last\n',
          isOutputCut: true,
        }),
    });

    const running = new ConformanceRunnerService(parts).run(unfilteredRequest);

    await expect(running).rejects.toThrow(
      "The conformance fixture 'basic' did not build: the driver compile exited with code 2: driver.ts(1,1): error TS2307 first\n…",
    );
  });

  it('a stop during the driver compile is a stopped run, not a fixture that did not build', async () => {
    const { parts } = createParts([createLoadedScenario('first', 'basic')], {
      runChildProcess: () =>
        Promise.resolve({
          ...passingChildOutcome,
          exitCode: null,
          spawnError: childProcessStoppingRefusal,
        }),
    });

    const running = new ConformanceRunnerService(parts).run(unfilteredRequest);

    await expect(running).rejects.toThrow(ConformanceStoppedException);
  });

  it('an unknown target throws ConformanceDriverMissingException', async () => {
    const { parts, recorded } = createParts([createLoadedScenario('first', 'basic')]);

    await expect(
      new ConformanceRunnerService(parts).run({
        target: 'cobol',
        scenarioPatterns: null,
        runtime: null,
        isIsolated: false,
        buildVariant: null,
      }),
    ).rejects.toThrow(ConformanceDriverMissingException);
    expect(recorded.builds).toEqual([]);
  });

  it('conformance/, build/ and runs/ are cleared before writing', async () => {
    const { parts } = createParts([createLoadedScenario('first', 'basic')]);
    const fixtureRoot = join(parts.builtFixturesDirectory, 'fake-default', 'basic');
    for (const directory of ['conformance', 'build', 'runs', 'sdk']) {
      mkdirSync(join(fixtureRoot, directory), { recursive: true });
      writeFileSync(join(fixtureRoot, directory, 'stale.txt'), 'from the last run');
    }

    await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(existsSync(join(fixtureRoot, 'conformance', 'stale.txt'))).toBe(false);
    expect(existsSync(join(fixtureRoot, 'build', 'stale.txt'))).toBe(false);
    expect(existsSync(join(fixtureRoot, 'runs', 'stale.txt'))).toBe(false);
    expect(existsSync(join(fixtureRoot, 'sdk', 'stale.txt'))).toBe(true);
    expect(readFileSync(join(fixtureRoot, 'conformance', 'src', 'driver.js'), 'utf8')).toBe(
      '// the driver\n',
    );
  });

  it('at most resolveConformanceConcurrency(n) run at once', async () => {
    const scenarios = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => createLoadedScenario(id, 'basic'));
    let running = 0;
    let mostRunning = 0;
    const { parts } = createParts(scenarios, {
      cpuCount: 3,
      runScenario: async (loaded) => {
        running += 1;
        mostRunning = Math.max(mostRunning, running);
        await yieldToEventLoop();
        await yieldToEventLoop();
        running -= 1;
        return toPassedResult(loaded);
      },
    });

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(resolveConformanceConcurrency(3)).toBe(2);
    expect(mostRunning).toBe(2);
    expect(report.results).toHaveLength(6);
    expect([1, 2, 3, 4, 5, 8, 64].map(resolveConformanceConcurrency)).toEqual([
      1, 1, 2, 3, 4, 4, 4,
    ]);
  });

  it('results come in path order', async () => {
    const scenarios = ['a', 'b', 'c', 'd'].map((id) => createLoadedScenario(id, 'basic'));
    const { parts } = createParts(scenarios, {
      runScenario: async (loaded) => {
        // The first scenario finishes last.
        const turns = scenarios.length - scenarios.indexOf(loaded);
        for (let turn = 0; turn < turns; turn += 1) {
          await yieldToEventLoop();
        }
        return toPassedResult(loaded);
      },
    });

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(report.results.map((result) => result.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('--scenario retries/* runs only that row', async () => {
    const { parts, recorded } = createParts([
      createLoadedScenario('backoff', 'basic', ContractRow.retries),
      createLoadedScenario('retry-count', 'other', ContractRow.retries),
      createLoadedScenario('retries-header', 'basic', ContractRow.timeouts),
    ]);

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['retries/*'],
    });

    expect(report.results.map((result) => `${result.row}/${result.id}`)).toEqual([
      'retries/backoff',
      'retries/retry-count',
    ]);
    expect(recorded.builds).toHaveLength(2);
    expect(report.uncoveredRows).toEqual([]);
    expect(report.isFailing).toBe(false);
  });

  it('a pattern matches <id> as well as <row>/<id>, and * never crosses /', async () => {
    const { parts } = createParts([
      createLoadedScenario('backoff', 'basic', ContractRow.retries),
      createLoadedScenario('retry-count', 'basic', ContractRow.retries),
      createLoadedScenario('slow', 'basic', ContractRow.timeouts),
    ]);
    const runner = new ConformanceRunnerService(parts);

    const report = await runner.run({
      ...unfilteredRequest,
      scenarioPatterns: ['retry-*', 'timeouts/slow', 'slow'],
    });

    expect(report.results.map((result) => result.id)).toEqual(['retry-count', 'slow']);
    await expect(
      runner.run({ ...unfilteredRequest, scenarioPatterns: ['*backoff'] }),
    ).resolves.toMatchObject({ results: [{ id: 'backoff' }] });
    await expect(
      runner.run({ ...unfilteredRequest, scenarioPatterns: ['retries*'] }),
    ).rejects.toThrow(ScenarioPatternUnmatchedException);
  });

  it('a pattern matching nothing exits 2', async () => {
    const { parts, recorded } = createParts([
      createLoadedScenario('first', 'basic'),
      createLoadedScenario('second', 'other'),
    ]);

    const running = new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      scenarioPatterns: ['missing', 'second', 'gone/*', 'missing'],
    });

    await expect(running).rejects.toThrow(ScenarioPatternUnmatchedException);
    await expect(running).rejects.toMatchObject({
      exitCode: 2,
      patterns: ['missing', 'gone/*'],
    });
    expect(recorded.builds).toEqual([]);
  });

  it('an unfiltered run with no webhooks scenario reports uncoveredRows [webhooks] and exits 1', async () => {
    const coveredRows = auditedContractRows.filter((row) => row !== ContractRow.webhooks);
    const { parts } = createParts([
      ...coveredRows.map((row) => createLoadedScenario(`${row}-1`, 'basic', row)),
      createLoadedScenario('harness-1', 'basic'),
    ]);

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(report.results.every(({ outcome }) => outcome === ScenarioOutcomeKind.pass)).toBe(true);
    expect(report.uncoveredRows).toEqual([ContractRow.webhooks]);
    expect(report.isFailing).toBe(true);
  });

  it('a row whose only scenario fails is uncovered on an unfiltered run, and a filtered run is not audited', async () => {
    const scenarios = auditedContractRows.map((row) =>
      createLoadedScenario(`${row}-1`, 'basic', row),
    );
    const { parts } = createParts(scenarios, {
      runScenario: (loaded) =>
        Promise.resolve(
          loaded.row === ContractRow.errors
            ? {
                ...toPassedResult(loaded),
                outcome: ScenarioOutcomeKind.fail,
                failures: ['wrong status'],
              }
            : toPassedResult(loaded),
        ),
    });
    const runner = new ConformanceRunnerService(parts);

    const unfiltered = await runner.run(unfilteredRequest);
    const filtered = await runner.run({ ...unfilteredRequest, scenarioPatterns: ['client/*'] });

    expect(auditedContractRows).toHaveLength(13);
    expect(auditedContractRows).toContain(ContractRow.mcp);
    expect(auditedContractRows).not.toContain(ContractRow.harness);
    expect(unfiltered.uncoveredRows).toEqual([ContractRow.errors]);
    expect(unfiltered.isFailing).toBe(true);
    expect(filtered).toMatchObject({ uncoveredRows: [], isFailing: false });
  });

  it('the report names runtime and version, and the scenarios run on that executable', async () => {
    const executable = createRuntimeFile(temporaryRoot, 'bun');
    const { parts, recorded } = createParts([createLoadedScenario('first', 'basic')], {
      runChildProcess: (request) => {
        recorded.compiles.push(request);
        const isVersionAsk = request.command === executable;
        return Promise.resolve({
          ...passingChildOutcome,
          stdout: isVersionAsk ? '1.2.19\n' : '',
        });
      },
    });

    const report = await new ConformanceRunnerService(parts).run({
      target: 'fake',
      scenarioPatterns: ['*'],
      runtime: executable,
      isIsolated: false,
      buildVariant: null,
    });

    expect(report.runtime).toBe('bun 1.2.19');
    expect(recorded.compiles[0]).toMatchObject({ command: executable, args: ['--version'] });
    expect(recorded.contexts.map((context) => context.executable)).toEqual([executable]);
  });

  it('--runtime naming a missing file throws ConformanceRuntimeInvalidException before any build', async () => {
    const { parts, recorded } = createParts([createLoadedScenario('first', 'basic')]);
    const missing = join(temporaryRoot, 'no-such-runtime.exe');

    const running = runOnRuntime(parts, missing);

    await expect(running).rejects.toThrow(ConformanceRuntimeInvalidException);
    await expect(running).rejects.toThrow(`'${missing}'`);
    expect(recorded.builds).toEqual([]);
  });

  it('a runtime whose --version fails throws ConformanceRuntimeInvalidException', async () => {
    const executable = createRuntimeFile(temporaryRoot, 'broken');
    const { parts } = createParts([createLoadedScenario('first', 'basic')], {
      runChildProcess: () => Promise.resolve({ ...passingChildOutcome, exitCode: 1 }),
    });

    await expect(runOnRuntime(parts, executable)).rejects.toThrow(
      ConformanceRuntimeInvalidException,
    );
  });

  it('a relative --runtime is resolved once, and the probe and the scenarios get the absolute path', async () => {
    const executable = createRuntimeFile(temporaryRoot, 'relative');
    // The working directory is the temporary root: the repository's may be on another drive than
    // the temp directory (a Windows runner), where no relative path reaches the runtime.
    const workingDirectory = vi.spyOn(process, 'cwd').mockReturnValue(temporaryRoot);
    const relativePath = relative(process.cwd(), executable);
    const { parts, recorded } = createParts([createLoadedScenario('first', 'basic')], {
      runChildProcess: (request) => {
        recorded.compiles.push(request);
        return Promise.resolve({ ...passingChildOutcome, stdout: '3.0.0\n' });
      },
    });

    const report = await new ConformanceRunnerService(parts)
      .run({
        target: 'fake',
        scenarioPatterns: ['*'],
        runtime: relativePath,
        isIsolated: false,
        buildVariant: null,
      })
      .finally(() => workingDirectory.mockRestore());

    expect(isAbsolute(relativePath)).toBe(false);
    expect(report.runtime).toBe('relative 3.0.0');
    expect(recorded.compiles[0]?.command).toBe(executable);
    expect(recorded.contexts.map((context) => context.executable)).toEqual([executable]);
  });

  it.each(['.cmd', '.bat', '.CMD'])(
    'a %s shim is refused with ConformanceRuntimeInvalidException, not left to fail at spawn',
    async (extension) => {
      const shim = join(temporaryRoot, `shim${extension}`);
      const { parts, recorded } = createParts([createLoadedScenario('first', 'basic')]);

      const running = runOnRuntime(parts, shim);

      await expect(running).rejects.toThrow(ConformanceRuntimeInvalidException);
      await expect(running).rejects.toThrow('a .cmd or .bat shim cannot be run without a shell');
      expect(recorded.compiles).toEqual([]);
    },
  );
});

describe('ConformanceRunnerService, an isolated run (OD-68(b))', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-conformance-isolated-'));
  const fixturesDirectory = join(temporaryRoot, 'fixtures');
  const builtFixturesDirectory = join(temporaryRoot, '.fixtures');
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildAcmeSdkModel();
    writeFixtureSources(fixturesDirectory, [
      createLoadedScenario('first', 'basic'),
      createLoadedScenario('second', 'other'),
    ]);
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Parts over the shared fixtures, whose build checks the fixture's config was copied first.
   *
   * @param scenarios - what the loader returns.
   * @param isBuildFailing - whether every build fails.
   * @returns the parts and what they record.
   */
  function createIsolatedParts(scenarios: ILoadedScenario[], isBuildFailing = false): IFakeParts {
    const recorded: IRecorded = { builds: [], compiles: [], contexts: [] };
    const parts: IConformanceRunnerParts = {
      buildWithModel: (request) => {
        recorded.builds.push(request);
        expect(existsSync(join(request.startDirectory, 'stainlex.yml'))).toBe(true);
        return Promise.resolve({
          outcome: { ...passingOutcome, isFailing: isBuildFailing },
          model,
        });
      },
      loadScenarios: () => Promise.resolve(scenarios),
      runScenario: (loaded, context) => {
        recorded.contexts.push(context);
        return Promise.resolve(toPassedResult(loaded));
      },
      runChildProcess: (request) => {
        recorded.compiles.push(request);
        return Promise.resolve(passingChildOutcome);
      },
      resolveInstalledPath: (_target, specifier) => join('/installed', specifier),
      toolchain: nodeToolchain,
      drivers: [fakeDriver],
      fixturesDirectory,
      builtFixturesDirectory,
      cpuCount: 8,
      compileTimeoutMs: 1_000,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
    };
    return { parts, recorded };
  }

  it('builds each fixture from its staged copy in a fresh run directory under the built fixtures, and removes it after', async () => {
    const { parts, recorded } = createIsolatedParts([
      createLoadedScenario('first', 'basic'),
      createLoadedScenario('second', 'other'),
    ]);

    const report = await new ConformanceRunnerService(parts).run({
      target: 'fake',
      scenarioPatterns: ['*'],
      runtime: null,
      isIsolated: true,
      buildVariant: null,
    });

    const runDirectory = relative(builtFixturesDirectory, recorded.builds[0]?.startDirectory ?? '')
      .split(sep)
      .at(0);
    expect(runDirectory).toMatch(/^run-/);
    const runRoot = join(builtFixturesDirectory, runDirectory ?? '');
    const variantRoot = join(runRoot, 'fake-default');
    expect(recorded.builds.map((request) => request.startDirectory)).toEqual([
      join(variantRoot, 'basic', 'source'),
      join(variantRoot, 'other', 'source'),
    ]);
    expect(recorded.compiles.map((request) => request.cwd)).toEqual([
      join(variantRoot, 'basic'),
      join(variantRoot, 'other'),
    ]);
    expect(recorded.contexts.map((context) => context.fixtureDirectory)).toEqual([
      join(variantRoot, 'basic'),
      join(variantRoot, 'other'),
    ]);
    expect(report.isFailing).toBe(false);
    expect(existsSync(runRoot)).toBe(false);
    expect(existsSync(join(builtFixturesDirectory, 'basic'))).toBe(false);
  });

  it('two isolated runs never share a run directory', async () => {
    const first = createIsolatedParts([createLoadedScenario('first', 'basic')]);
    const second = createIsolatedParts([createLoadedScenario('first', 'basic')]);

    await Promise.all([
      new ConformanceRunnerService(first.parts).run(isolatedRequest),
      new ConformanceRunnerService(second.parts).run(isolatedRequest),
    ]);

    expect(first.recorded.builds[0]?.startDirectory).not.toBe(
      second.recorded.builds[0]?.startDirectory,
    );
  });

  it('a fixture that fails to build still has its run directory removed', async () => {
    const { parts } = createIsolatedParts([createLoadedScenario('first', 'basic')], true);

    await expect(new ConformanceRunnerService(parts).run(isolatedRequest)).rejects.toThrow(
      ConformanceFixtureBuildException,
    );
    expect(readdirSync(builtFixturesDirectory)).toEqual([]);
  });
});
