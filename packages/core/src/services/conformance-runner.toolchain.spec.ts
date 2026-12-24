import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ContractRow,
  type ILoadedScenario,
  ScenarioOutcomeKind,
  type IScenarioResult,
  type IScenarioRunContext,
} from '@stainlex/conformance';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  ConformanceSeedMissingException,
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IConformanceDriver,
  type IConformancePythonEnvironment,
  type IToolchain,
  type IToolCommand,
  singleConformanceBuildVariants,
  singleConformanceRunVariants,
  ToolchainKind,
  UnresolvableToolchainException,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { externalToolchains } from '../constants/external-toolchains.constant.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { ConformanceFixtureBuildException } from '../exceptions/conformance-fixture-build.exception.js';
import { ConformanceRuntimeInvalidException } from '../exceptions/conformance-runtime-invalid.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import { UncompiledBinaryDriverException } from '../exceptions/uncompiled-binary-driver.exception.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IConformanceEnvironmentRequest } from '../interfaces/i-conformance-environment-request.js';
import type { IConformanceRequest } from '../interfaces/i-conformance-request.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { ConformanceRunnerService } from './conformance-runner.service.js';
import { writeFixtureSources } from './conformance-runner.spec-support.js';

/** Where the stub toolchain says Python is installed. */
const stubPythonExecutable = join('/toolchains', 'python3');

/** A toolchain with stainlex's own Node and a stub Python, and nothing else installed. */
const pythonToolchain: IToolchain = {
  resolve: (kind) => {
    if (kind === ToolchainKind.nodePackage) {
      return process.execPath;
    }
    if (kind === ToolchainKind.python) {
      return stubPythonExecutable;
    }
    if (kind === ToolchainKind.builtBinary) {
      throw new UnresolvableToolchainException(kind);
    }
    throw new ToolchainNotFoundException(externalToolchains[kind]);
  },
};

/** A toolchain with only stainlex's own Node: Python is not installed. */
const nodeOnlyToolchain: IToolchain = {
  resolve: (kind) => {
    if (kind === ToolchainKind.nodePackage) {
      return process.execPath;
    }
    if (kind === ToolchainKind.builtBinary) {
      throw new UnresolvableToolchainException(kind);
    }
    throw new ToolchainNotFoundException(externalToolchains[kind]);
  },
};

/** The stub Python driver's compile command: byte-compiles its sources with the Python it runs on. */
const pythonCompileCommand: IToolCommand = {
  command: 'compileall',
  toolchain: ToolchainKind.python,
  args: ['-m', 'compileall', '-q', 'conformance'],
};

/** A stub `python` driver: one script, compiled and run on the Python toolchain. */
const pythonDriver: IConformanceDriver = {
  target: 'python',
  sdkDirectoryName: 'sdk',
  runVariants: singleConformanceRunVariants,
  buildVariants: singleConformanceBuildVariants,
  prepareCommands: () => [pythonCompileCommand],
  files: () => [{ path: 'conformance/driver.py', content: '# the driver\n' }],
  runCommand: (directory) => ({
    command: join(directory, 'conformance', 'driver.py'),
    toolchain: ToolchainKind.python,
    args: [],
  }),
};

/** The stub Go executable a toolchain with Go installed resolves to. */
const stubGoExecutable = join('/toolchains', 'go');

/** A toolchain with stainlex's own Node and a stub Go. */
const goToolchain: IToolchain = {
  resolve: (kind) => {
    if (kind === ToolchainKind.nodePackage) {
      return process.execPath;
    }
    if (kind === ToolchainKind.go) {
      return stubGoExecutable;
    }
    if (kind === ToolchainKind.builtBinary) {
      throw new UnresolvableToolchainException(kind);
    }
    throw new ToolchainNotFoundException(externalToolchains[kind]);
  },
};

/** The stub Go driver's compile command: builds the driver once into `build/`. */
const goCompileCommand: IToolCommand = {
  command: 'go',
  toolchain: ToolchainKind.go,
  args: ['-C', 'conformance', 'build', '-o', '../build/driver', '.'],
};

/** A stub `go` driver: compiled once on Go, then run as the built binary (ON-11). */
const builtBinaryDriver: IConformanceDriver = {
  target: 'go',
  sdkDirectoryName: 'sdk-go',
  runVariants: singleConformanceRunVariants,
  buildVariants: singleConformanceBuildVariants,
  prepareCommands: () => [goCompileCommand],
  files: () => [{ path: 'conformance/main.go', content: 'package main\n' }],
  runCommand: (directory) => ({
    command: join(directory, 'build', 'driver'),
    toolchain: ToolchainKind.builtBinary,
    args: [],
  }),
};

/** A toolchain with stainlex's own Node, a stub Go and a stub uv, as an installed package's user has. */
const packageToolchain: IToolchain = {
  resolve: (kind) =>
    kind === ToolchainKind.uv ? join('/toolchains', 'uv') : goToolchain.resolve(kind),
};

/** What a stub driver run from the installed package asks the runner to prepare (M18 task 1355). */
const cachedEnvironment: IConformancePythonEnvironment = {
  pythonVersion: '3.14',
  requirements: ['pydantic>=2'],
  venvDirectoryName: '.venv',
};

/** A stub built-binary driver run from the installed package: the runner prepares its venv. */
const packageDriver: IConformanceDriver = {
  ...builtBinaryDriver,
  prepareCommands: () => [],
  resolveCachedEnvironment: () => cachedEnvironment,
};

/** A run of the stub `go` driver's one scenario in the shared directories. */
const goRequest: IConformanceRequest = {
  target: 'go',
  scenarioPatterns: ['smoke'],
  runtime: null,
  isIsolated: false,
  buildVariant: null,
};

/** How a cache probe on a cold module cache ends. */
const failedProbeOutcome: IChildProcessOutcome = {
  exitCode: 1,
  signal: null,
  timedOut: false,
  spawnError: null,
  stdout: '',
  stderr: 'module lookup disabled by GOPROXY=off',
  output: 'module lookup disabled by GOPROXY=off',
  outputHead: '',
  outputChars: 0,
  isOutputCut: false,
};

/** The one scenario the stub driver runs. */
const scenario: ILoadedScenario = {
  row: ContractRow.harness,
  id: 'smoke',
  path: 'packages/conformance/scenarios/harness/smoke.yml',
  scenario: {
    fixture: 'basic',
    description: 'smoke',
    client: {},
    routes: [],
    calls: [],
    expect: { requests: [], outcomes: [] },
    divergences: [],
    targetExceptions: [],
  },
  fixtureEditions: [],
};

/** What the fake parts record. */
interface IToolchainRecorded {
  /** The builds asked for. */
  builds: IBuildRequest[];
  /** The compile commands run. */
  compiles: IChildProcessRequest[];
  /** The context of each scenario run. */
  contexts: IScenarioRunContext[];
}

/** Fake parts over a toolchain, and what they record. */
interface IToolchainFakeParts {
  /** The parts to construct the service with. */
  parts: IConformanceRunnerParts;
  /** What the fakes record. */
  recorded: IToolchainRecorded;
}

/**
 * A `python` driver plugs into the conformance runner through `IToolchain` (M4 task 315): its compile
 * and run commands run on the executable the toolchain resolves, never `process.execPath`.
 */
describe('ConformanceRunnerService, a driver on another toolchain', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-conformance-toolchain-'));
  let model: ISdkModel;
  let counter = 0;

  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Builds parts whose every collaborator is a recording fake, over a fresh directory.
   *
   * @param toolchain - the toolchain the runner resolves executables through.
   * @returns the parts and what they record.
   */
  function createParts(toolchain: IToolchain): IToolchainFakeParts {
    counter += 1;
    const recorded: IToolchainRecorded = { builds: [], compiles: [], contexts: [] };
    const parts: IConformanceRunnerParts = {
      buildWithModel: (request) => {
        recorded.builds.push(request);
        return Promise.resolve({
          outcome: {
            diagnostics: [],
            isFailing: false,
            writtenTargets: [],
            failedTargets: [],
            error: null,
          },
          model,
        });
      },
      loadScenarios: () => Promise.resolve([scenario]),
      runScenario: (loaded, context): Promise<IScenarioResult> => {
        recorded.contexts.push(context);
        return Promise.resolve({
          id: loaded.id,
          fixture: loaded.scenario.fixture,
          row: loaded.row,
          outcome: ScenarioOutcomeKind.pass,
          failures: [],
        });
      },
      runChildProcess: (request) => {
        recorded.compiles.push(request);
        return Promise.resolve({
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
        });
      },
      resolveInstalledPath: (_target, specifier) => join('/installed', specifier),
      toolchain,
      drivers: [pythonDriver, builtBinaryDriver],
      fixturesDirectory: join(temporaryRoot, `run-${counter}`, 'fixtures'),
      builtFixturesDirectory: join(temporaryRoot, `run-${counter}`, '.fixtures'),
      cpuCount: 2,
      compileTimeoutMs: 1_000,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
    };
    writeFixtureSources(parts.fixturesDirectory, [scenario]);
    return { parts, recorded };
  }

  it('compiles and runs the driver on the resolved Python, its compile args given directly', async () => {
    const { parts, recorded } = createParts(pythonToolchain);

    const report = await new ConformanceRunnerService(parts).run({
      target: 'python',
      scenarioPatterns: ['smoke'],
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });

    const fixtureRoot = join(parts.builtFixturesDirectory, 'python-default', 'basic');
    expect(report.isFailing).toBe(false);
    expect(recorded.compiles.map(({ command, args, cwd }) => ({ command, args, cwd }))).toEqual([
      { command: stubPythonExecutable, args: pythonCompileCommand.args, cwd: fixtureRoot },
    ]);
    expect(recorded.contexts).toEqual([
      {
        target: 'python',
        fixtureDirectory: fixtureRoot,
        executable: stubPythonExecutable,
        runCommand: pythonDriver.runCommand(fixtureRoot, 'default'),
      },
    ]);
  });

  it('a Python that is not installed is Toolchain/NotFound before any fixture is built', async () => {
    const { parts, recorded } = createParts(nodeOnlyToolchain);

    const running = new ConformanceRunnerService(parts).run({
      target: 'python',
      scenarioPatterns: null,
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });

    await expect(running).rejects.toThrow(ToolchainNotFoundException);
    await expect(running).rejects.toThrow('STAINLEX_TOOLCHAIN_PYTHON');
    await expect(running).rejects.toMatchObject({
      diagnosticCode: 'Toolchain/NotFound',
      exitCode: 1,
    });
    expect(recorded.builds).toEqual([]);
    expect(recorded.compiles).toEqual([]);
  });

  it('--runtime is refused for a driver that does not run on Node, before any fixture is built', async () => {
    const { parts, recorded } = createParts(pythonToolchain);

    const running = new ConformanceRunnerService(parts).run({
      target: 'python',
      scenarioPatterns: null,
      runtime: join(temporaryRoot, 'bun.exe'),
      isIsolated: false,
      buildVariant: null,
    });

    await expect(running).rejects.toThrow(ConformanceRuntimeInvalidException);
    await expect(running).rejects.toThrow(
      '--runtime applies only to a driver that runs on Node, and the python driver runs on python',
    );
    expect(recorded.builds).toEqual([]);
  });

  it('a built-binary driver compiles on Go once, then each scenario runs the binary of its fixture', async () => {
    const { parts, recorded } = createParts(goToolchain);

    const report = await new ConformanceRunnerService(parts).run({
      target: 'go',
      scenarioPatterns: ['smoke'],
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });

    const fixtureRoot = join(parts.builtFixturesDirectory, 'go-default', 'basic');
    expect(report.isFailing).toBe(false);
    expect(recorded.compiles.map(({ command, args, cwd }) => ({ command, args, cwd }))).toEqual([
      { command: stubGoExecutable, args: goCompileCommand.args, cwd: fixtureRoot },
    ]);
    expect(recorded.contexts).toEqual([
      {
        target: 'go',
        fixtureDirectory: fixtureRoot,
        executable: join(fixtureRoot, 'build', 'driver'),
        runCommand: builtBinaryDriver.runCommand(fixtureRoot, 'default'),
      },
    ]);
  });

  it('a built-binary driver whose Go is not installed is Toolchain/NotFound before any build', async () => {
    const { parts, recorded } = createParts(nodeOnlyToolchain);

    const running = new ConformanceRunnerService(parts).run({
      target: 'go',
      scenarioPatterns: null,
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });

    await expect(running).rejects.toThrow(ToolchainNotFoundException);
    await expect(running).rejects.toThrow('STAINLEX_TOOLCHAIN_GO');
    expect(recorded.builds).toEqual([]);
    expect(recorded.compiles).toEqual([]);
  });

  it('a built-binary driver with no prepare command is a wiring fault, before any build', async () => {
    const { parts, recorded } = createParts(goToolchain);
    const uncompiledDriver: IConformanceDriver = {
      ...builtBinaryDriver,
      prepareCommands: () => [],
    };

    const running = new ConformanceRunnerService({ ...parts, drivers: [uncompiledDriver] }).run({
      target: 'go',
      scenarioPatterns: null,
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });

    await expect(running).rejects.toThrow(UncompiledBinaryDriverException);
    expect(recorded.builds).toEqual([]);
  });

  it('prepares the environment a driver asks for outside a checkout, in the fixture, before it runs', async () => {
    const { parts, recorded } = createParts(packageToolchain);
    const environmentRequests: IConformanceEnvironmentRequest[] = [];

    const report = await new ConformanceRunnerService({
      ...parts,
      drivers: [packageDriver],
      prepareCachedEnvironment: (request): Promise<void> => {
        environmentRequests.push(request);
        return Promise.resolve();
      },
    }).run({ ...goRequest, isOffline: true });

    const fixtureRoot = join(parts.builtFixturesDirectory, 'go-default', 'basic');
    expect(report.isFailing).toBe(false);
    expect(environmentRequests).toEqual([
      {
        environment: cachedEnvironment,
        sdkPath: join(fixtureRoot, 'sdk-go'),
        fixtureRoot,
        isOffline: true,
      },
    ]);
    expect(recorded.compiles).toEqual([]);
  });

  it('refuses with exit 2 when the environment is not cached under --offline', async () => {
    const { parts } = createParts(packageToolchain);

    const running = new ConformanceRunnerService({
      ...parts,
      drivers: [packageDriver],
      prepareCachedEnvironment: (): Promise<void> =>
        Promise.reject(new CheckEnvironmentUnavailableException('not in the cache', true)),
    }).run({ ...goRequest, isOffline: true });

    await expect(running).rejects.toThrow(ConformanceSeedMissingException);
    await expect(running).rejects.toThrow('go conformance needs its environment in the cache');
  });

  it('fails the fixture build when installing the environment fails', async () => {
    const { parts } = createParts(packageToolchain);

    const running = new ConformanceRunnerService({
      ...parts,
      drivers: [packageDriver],
      prepareCachedEnvironment: (): Promise<void> =>
        Promise.reject(new CheckEnvironmentUnavailableException('uv pip install failed', false)),
    }).run(goRequest);

    await expect(running).rejects.toThrow(ConformanceFixtureBuildException);
    await expect(running).rejects.toThrow('uv pip install failed');
  });

  it("adds a prepare command's appended GOFLAGS to the user's own", async () => {
    const { parts, recorded } = createParts(goToolchain);
    const appendingDriver: IConformanceDriver = {
      ...builtBinaryDriver,
      prepareCommands: () => [
        { ...goCompileCommand, env: [{ name: 'GOFLAGS', value: '-mod=mod', isAppended: true }] },
      ],
    };

    await new ConformanceRunnerService({
      ...parts,
      drivers: [appendingDriver],
      resolveProcessEnvironment: (): NodeJS.ProcessEnv => ({ GOFLAGS: '-tags=netgo' }),
    }).run(goRequest);

    expect(recorded.compiles.map(({ environment }) => environment.GOFLAGS)).toEqual([
      '-tags=netgo -mod=mod',
    ]);
  });

  it.each([
    {
      ending: 'a missing module is the refusal, exit 2',
      output: 'go: github.com/tidwall/gjson@v1.18.0: module lookup disabled by GOPROXY=off',
      refusal: ConformanceSeedMissingException,
    },
    {
      ending: 'any other failure is a fixture build failure',
      output:
        'conformance/main.go:3:1: syntax error: non-declaration statement outside function body',
      refusal: ConformanceFixtureBuildException,
    },
  ])('a failed cache probe, before the compile: $ending', async ({ output, refusal }) => {
    const { parts, recorded } = createParts(goToolchain);
    const probingDriver: IConformanceDriver = {
      ...builtBinaryDriver,
      prepareCommands: () => [
        {
          ...goCompileCommand,
          args: ['-C', 'conformance', 'list', '-deps', '.'],
          cacheMissPattern: /module lookup disabled by GOPROXY=off/u,
        },
        goCompileCommand,
      ],
    };

    const running = new ConformanceRunnerService({
      ...parts,
      drivers: [probingDriver],
      runChildProcess: (request): Promise<IChildProcessOutcome> => {
        recorded.compiles.push(request);
        return Promise.resolve({ ...failedProbeOutcome, stderr: output, output });
      },
    }).run({ ...goRequest, isOffline: true });

    await expect(running).rejects.toThrow(refusal);
    expect(recorded.compiles.map(({ args }) => args)).toEqual([
      ['-C', 'conformance', 'list', '-deps', '.'],
    ]);
  });
});
