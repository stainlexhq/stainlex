import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { createPythonModule } from '@stainlex/target-python';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IProcessRunner,
  TargetWriterRegistryService,
} from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  checkedSdkLinkName,
  checkEnvironmentLockName,
  pyrightEntryPath,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';

/** A finished child: exit `0` with the given stdout, or the given exit code. */
function toOutcome(exitCode: number, stdout = ''): IChildProcessOutcome {
  return {
    exitCode,
    signal: null,
    timedOut: false,
    spawnError: null,
    stdout,
    stderr: '',
    output: exitCode === 0 ? stdout : 'error: no network',
    outputHead: '',
    outputChars: stdout.length,
    isOutputCut: false,
  };
}

/**
 * A process runner that runs nothing (P8): it records each request, answers the venv Python's
 * `purelib` question with a scratch directory, "installs" pyright where npm's `--prefix` says, and
 * fails every uv command when `failingUv` is set.
 */
class FakeProcessRunner implements IProcessRunner {
  readonly requests: IChildProcessRequest[] = [];

  failingUv = false;

  constructor(private readonly purelib: string) {}

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const { args } = request;
    if (args.includes('-c')) {
      return Promise.resolve(toOutcome(0, `${this.purelib}\n`));
    }
    if (args.includes('--prefix')) {
      const prefix = args[args.indexOf('--prefix') + 1] ?? '';
      mkdirSync(join(prefix, 'node_modules', 'pyright'), { recursive: true });
      writeFileSync(join(prefix, pyrightEntryPath), '// pyright\n');
      return Promise.resolve(toOutcome(0));
    }
    return Promise.resolve(toOutcome(this.failingUv ? 2 : 0));
  }

  /** The first argument of each request, the subcommand of uv and npm's script aside. */
  listSubcommands(): string[] {
    return this.requests.map(({ args }) =>
      args[0]?.endsWith('.js') === true ? 'npm' : (args[0] ?? ''),
    );
  }
}

describe('PythonCheckEnvironmentService (M18 task 1350)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-python-check-environment-'));
  const { pythonWriter } = createPythonModule(new ModelNamingService());
  let cacheDirectory: string;
  let sdkPath: string;
  let purelib: string;
  let runner: FakeProcessRunner;
  let collector: DiagnosticCollector;
  let counter = 0;

  /** The service over the fake runner, with the cache directory `STAINLEX_CACHE_DIR` names. */
  function createService(): PythonCheckEnvironmentService {
    return new PythonCheckEnvironmentService({
      processRunner: runner,
      toolchainService: new ToolchainService(new EnvService()),
      cacheDirectory,
      timeoutMs: 1_000,
    });
  }

  beforeEach(() => {
    counter += 1;
    const root = join(temporaryRoot, `run ${counter}`);
    cacheDirectory = join(root, 'cache');
    sdkPath = join(root, 'sdk');
    mkdirSync(sdkPath, { recursive: true });
    writeFileSync(join(sdkPath, 'pyproject.toml'), '[project]\nname = "acme"\n');
    purelib = join(root, 'site-packages');
    mkdirSync(purelib, { recursive: true });
    runner = new FakeProcessRunner(purelib);
    collector = new DiagnosticCollector(diagnosticCatalogue);
    vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
    // Any executable file stands for uv: the fake runner never starts it.
    vi.stubEnv('STAINLEX_TOOLCHAIN_UV', process.execPath);
    vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('writes the SDK and warns when uv is not found', async () => {
    vi.stubEnv('STAINLEX_TOOLCHAIN_UV', join(temporaryRoot, 'no-uv-here'));
    const processes = new ChildProcessService(new EnvService(), 1_000);
    const checkRunner = new CheckCommandRunnerService(
      new TargetWriterRegistryService([pythonWriter]),
      processes,
      new ToolchainService(new EnvService()),
      1_000,
    );
    const targetCheckService = new TargetCheckService({
      checkCommandRunnerService: checkRunner,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        processes,
        checkRunner,
        1_000,
      ),
      mockServer: createMockServerModule(processes).mockServer,
      pythonCheckEnvironmentService: createService(),
    });

    const outcome = await targetCheckService.check(
      {
        selectedTarget: {
          writer: pythonWriter,
          artefactsModule: createArtefactsModule(
            pythonWriter.languageProfile,
            new SpecPointerService(),
          ),
          registryPublishers: [],
          outputPath: sdkPath,
        },
        model: await buildAcmeSdkModel(),
        sdkPath,
        mockSpecPath: join(sdkPath, 'scripts', 'mock-spec.json'),
        readmeContent: null,
        isTestStepSkipped: false,
        isOffline: false,
      },
      collector,
    );

    expect(outcome).toEqual({
      outcome: TargetCheckOutcome.notChecked,
      uncheckedReason: 'uv was not found',
    });
    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]).toMatchObject({
      code: 'Toolchain/NotFound',
      severity: DiagnosticSeverity.warning,
      target: 'python',
    });
    expect(collector.list()[0]?.message).toMatch(
      /^The python SDK was written but not checked: uv was not found\./u,
    );
    expect(runner.requests).toEqual([]);
  }, 60_000);

  it('needs no environment for a writer with no python or pyright command (Go)', async () => {
    const { goWriter } = createGoModule(new ModelNamingService());
    const lease = await createService().prepare(
      { writer: goWriter, sdkPath, isOffline: false },
      collector,
    );

    expect(lease.state).toBe(CheckEnvironmentState.notNeeded);
    expect(runner.requests).toEqual([]);
  });

  it('installs a cold environment and pyright online once, then reuses both and relinks the SDK', async () => {
    writeFileSync(join(sdkPath, '.python-version'), '3.9.18\n');
    const service = createService();
    const first = await service.prepare(
      { writer: pythonWriter, sdkPath, isOffline: false },
      collector,
    );
    await first.release();

    expect(first.state).toBe(CheckEnvironmentState.ready);
    expect(runner.listSubcommands()).toEqual(['npm', 'venv', 'pip', '-I']);
    expect(runner.requests[1]?.args).toEqual(
      expect.arrayContaining(['venv', '--clear', '--python', '3.9']),
    );
    const install = runner.requests[2]?.args ?? [];
    expect(install).toEqual(
      expect.arrayContaining(['-r', join(sdkPath, 'pyproject.toml'), '--extra', 'aiohttp']),
    );
    expect(install).toEqual(
      expect.arrayContaining(['mypy==1.17', 'pytest', 'pytest-xdist>=3.6.1']),
    );
    expect(install.some((argument) => argument.startsWith('pyright'))).toBe(false);
    expect(first.environment?.pyright).toBe(
      join(cacheDirectory, 'pyright', '1.1.399', pyrightEntryPath),
    );
    expect(readFileSync(join(purelib, checkedSdkLinkName), 'utf8')).toBe(
      `${join(sdkPath, 'src')}\n`,
    );

    runner.requests.length = 0;
    const second = await service.prepare(
      { writer: pythonWriter, sdkPath, isOffline: true },
      collector,
    );
    await second.release();

    expect(second.state).toBe(CheckEnvironmentState.ready);
    expect(runner.listSubcommands()).toEqual(['-I']);
    expect(collector.list()).toEqual([]);
  });

  it('keys the environment by pyproject.toml and the lock', async () => {
    const service = createService();
    const first = await service.prepare(
      { writer: pythonWriter, sdkPath, isOffline: false },
      collector,
    );
    await first.release();
    writeFileSync(join(sdkPath, 'requirements-dev.lock'), 'mypy==1.17.0\n');
    runner.requests.length = 0;

    const second = await service.prepare(
      { writer: pythonWriter, sdkPath, isOffline: false },
      collector,
    );
    await second.release();

    expect(runner.listSubcommands()).toEqual(['venv', 'pip', '-I']);
    expect(second.environment?.pythonInterpreter).not.toBe(first.environment?.pythonInterpreter);
  });

  it('fails the target with an EnvironmentUnavailable Error under --offline with a cold cache', async () => {
    const lease = await createService().prepare(
      { writer: pythonWriter, sdkPath, isOffline: true },
      collector,
    );

    expect(lease.state).toBe(CheckEnvironmentState.unavailable);
    expect(runner.requests).toEqual([]);
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Toolchain/EnvironmentUnavailable',
        severity: DiagnosticSeverity.error,
        message:
          'The python SDK was not checked: pyright 1.1.399 is not in the cache, and --offline installs nothing; build once without --offline to install it.',
      }),
    ]);
  });

  it('writes the SDK unchecked with an EnvironmentUnavailable Warning when the online install fails', async () => {
    runner.failingUv = true;

    const lease = await createService().prepare(
      { writer: pythonWriter, sdkPath, isOffline: false },
      collector,
    );

    expect(lease).toMatchObject({
      state: CheckEnvironmentState.notChecked,
      uncheckedReason: 'its check environment could not be installed',
    });
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Toolchain/EnvironmentUnavailable',
        severity: DiagnosticSeverity.warning,
      }),
    ]);
    expect(collector.list()[0]?.message).toMatch(
      /^The python SDK was written but not checked: its check environment could not be installed: uv venv exited with code 2\n/u,
    );
    const lockFiles = runner.requests.map(({ cwd }) => join(cwd, checkEnvironmentLockName));
    expect(lockFiles.some((lockFile) => existsSync(lockFile))).toBe(false);
  });

  it('holds the lock until the lease is released, so a second build of the SDK waits', async () => {
    const service = createService();
    const first = await service.prepare(
      { writer: pythonWriter, sdkPath, isOffline: false },
      collector,
    );
    let isSecondReady = false;
    const second = service
      .prepare({ writer: pythonWriter, sdkPath, isOffline: false }, collector)
      .then((lease) => {
        isSecondReady = true;
        return lease;
      });

    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(isSecondReady).toBe(false);
    await first.release();
    await (await second).release();
    expect(isSecondReady).toBe(true);
  });

  it('runs the pyright STAINLEX_TOOLCHAIN_PYRIGHT names, never installing one', async () => {
    vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', process.execPath);

    const lease = await createService().prepare(
      { writer: pythonWriter, sdkPath, isOffline: false },
      collector,
    );
    await lease.release();

    expect(lease.environment?.pyright).toBe(process.execPath);
    expect(runner.listSubcommands()).toEqual(['venv', 'pip', '-I']);
  });
});
