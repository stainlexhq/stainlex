import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { GitRepositoryService } from '@stainlex/repo';
import {
  BaselineCompileCheckService,
  goBaselineCheckCommands,
  type IBaselineCheckLimits,
  type IBaselineTestFailure,
  type IPublicSurface,
  type ISurfaceReader,
  parsePyrightCheckFailures,
  pythonBaselineTests,
  SurfaceDiffService,
} from '@stainlex/surface';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IProcessRunner,
  type IToolchain,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { goWireCommands } from '../constants/wire-recording.constant.js';
import { ParityTestRunner } from '../enums/parity-test-runner.enum.js';
import type { IParityCheckEnvironmentLessor } from '../ports/parity-check-environment.port.js';
import type { IParityModuleParts } from '../interfaces/i-parity-module-parts.js';
import type { IParityRunnerParts } from '../interfaces/i-parity-runner-parts.js';
import type { IParitySuite } from '../interfaces/i-parity-suite.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { WireComparisonService } from './wire-comparison.service.js';
import { WireRecordingService } from './wire-recording.service.js';
import {
  InheritingProcessRunner,
  InstalledWireToolchain,
  ScriptedMockServer,
} from './wire-recording.spec-support.js';

/** How long one suite or check command may run: a cold `go test` build took 16–19 s alone. */
export const parityCommandTimeoutMs = 120_000;

/** How long one parity test may run: a compile check and two suite runs, each a cold Go build. */
export const parityTestTimeoutMs = 300_000;

/** The bounds of every command a parity spec runs. */
const parityLimits: IBaselineCheckLimits = {
  timeoutMs: parityCommandTimeoutMs,
  outputLimitChars: 20_000,
};

/** Go's settings for a stdlib-only module with no network: no proxy, no toolchain download. */
const offlineGoEnvironment: Readonly<Record<string, string>> = {
  GOPROXY: 'off',
  GOTOOLCHAIN: 'local',
  GOFLAGS: '-mod=mod',
};

/** Go's suite, as `paritySuites` declares it, run offline. */
export const offlineGoSuite: IParitySuite = {
  target: 'go',
  testRunner: ParityTestRunner.goTest,
  checkCommands: goBaselineCheckCommands,
  wireCommands: goWireCommands,
  baselineSuiteFiles: [],
  environment: offlineGoEnvironment,
};

/**
 * Gives the compile check a Python environment made of the toolchain's own interpreter and pyright, so
 * a spec runs the tools it seeds (or scripts) and installs nothing.
 *
 * @param toolchain - finds the interpreter and pyright.
 * @returns the lessor.
 */
export function createToolchainCheckEnvironments(
  toolchain: IToolchain,
): IParityCheckEnvironmentLessor {
  return {
    lease: (target) =>
      Promise.resolve({
        environment:
          target === 'python'
            ? {
                pythonInterpreter: toolchain.resolve(ToolchainKind.python),
                pyright: toolchain.resolve(ToolchainKind.pyright),
              }
            : null,
        release: () => Promise.resolve(),
      }),
  };
}

/**
 * The parity module parts on the developer's toolchains and the scripted mock server.
 *
 * @returns the parts.
 */
export function createParityModuleParts(): IParityModuleParts {
  return {
    processRunner: new InheritingProcessRunner(),
    toolchain: new InstalledWireToolchain(null),
    checkEnvironments: createToolchainCheckEnvironments(new InstalledWireToolchain(null)),
    mockServer: new ScriptedMockServer(),
    limits: parityLimits,
    inheritedPythonPath: null,
  };
}

/** What a parity spec varies: the runner, the toolchain, the readers and the suites. */
export interface IParitySpecParts {
  processRunner: IProcessRunner;
  toolchain: IToolchain;
  readers: readonly ISurfaceReader[];
  suites: readonly IParitySuite[];
}

/**
 * Builds the runner's parts as the module does, on the given runner, toolchain, readers and suites,
 * with the scripted mock server.
 *
 * @param parts - what the spec varies.
 * @returns the runner's parts.
 */
export function createParityRunnerParts(parts: IParitySpecParts): IParityRunnerParts {
  const { processRunner, toolchain } = parts;
  const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
  return {
    gitRepositoryService,
    baselineCompileCheckService: new BaselineCompileCheckService(
      gitRepositoryService,
      processRunner,
      toolchain,
      parityLimits,
    ),
    readers: parts.readers,
    surfaceDiffService: new SurfaceDiffService(),
    wireRecordingService: new WireRecordingService(
      processRunner,
      toolchain,
      new ScriptedMockServer(),
      parityLimits,
    ),
    wireComparisonService: new WireComparisonService(),
    checkEnvironments: createToolchainCheckEnvironments(toolchain),
    suites: parts.suites,
    processRunner,
    toolchain,
    limits: parityLimits,
    inheritedPythonPath: null,
  };
}

/**
 * Writes files below a directory, creating the directories between.
 *
 * @param directory - the root.
 * @param files - each file's text, by its path relative to the root.
 */
export function writeFiles(directory: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
}

/**
 * Commits a directory's files on `main` in a fresh repository, optionally tagging the commit.
 *
 * @param directory - the directory, which becomes the repository.
 * @param tag - the tag to create, or `null` for none.
 */
export function commitRepository(directory: string, tag: string | null): void {
  const git = (...args: string[]): void => {
    execFileSync(gitExecutable, args, { cwd: directory, stdio: 'ignore' });
  };
  git('init', '--quiet', '--initial-branch=main');
  git('add', '--all');
  git('-c', 'user.name=bot', '-c', 'user.email=b@x.invalid', 'commit', '-qm', 'R0');
  if (tag !== null) {
    git('tag', tag);
  }
}

/** A Python surface reader that reads every tree as empty, so a stubbed run needs no Python. */
export class EmptyPythonSurfaceReader implements ISurfaceReader {
  readonly target = 'python';

  readonly baselineTests = pythonBaselineTests;

  read(): Promise<IPublicSurface> {
    return Promise.resolve({ target: 'python', symbols: [] });
  }

  parseCheckFailures(output: string): IBaselineTestFailure[] {
    return parsePyrightCheckFailures(output);
  }
}

/** pytest's usage error, as the scripted Python runner prints it. */
const pytestUsageOutput =
  'ERROR: usage: python -m pytest [options] [file_or_dir] [file_or_dir] [...]\npython -m pytest: error: unrecognized arguments: -n\n';

/** A clean pyright report. */
const cleanPyrightReport = '{"generalDiagnostics":[],"summary":{"errorCount":0}}';

/**
 * Answers pyright with a clean report, the import guard with each package's `__init__.py` under an
 * import root, and pytest with exit code `4`, `USAGE_ERROR` in pytest 9.0.2's `ExitCode`, so a
 * Python run reaches each step with no venv. The usage text is illustrative of a missing
 * pytest-xdist under `-n 0` (UNCONFIRMED: never observed); only the exit code is read.
 */
export class ScriptedPythonProcessRunner implements IProcessRunner {
  /** Every request, in order. */
  readonly requests: IChildProcessRequest[] = [];

  /**
   * @param importRoot - where the guard says every package was imported from, or `null` for the
   *   run's own tree's `src`, as a correctly pinned run reports.
   * @param pinnedTree - a tree whose guard always reports its own `src`, or `null` for none.
   * @param pyrightErrorFiles - the files, relative to the tree pyright runs in, that pyright reports
   *   one error in. As the seeded pyright 1.1.399 does (M7 parity round 2): given file arguments, it
   *   reports only those files; given none, it checks the whole project.
   * @param keepErrorsWithFile - a file that must exist in the tree pyright runs in for it to report
   *   those errors, which tells a check of the new SDK from the same check of the baseline itself
   *   (a head-only file), or `null` for errors in every tree.
   */
  constructor(
    private readonly importRoot: string | null,
    private readonly pinnedTree: string | null = null,
    private readonly pyrightErrorFiles: readonly string[] = [],
    private readonly keepErrorsWithFile: string | null = null,
  ) {}

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const isPytest = request.args.includes('pytest');
    const output = isPytest ? pytestUsageOutput : this.answer(request);
    const isPyrightFailure = !isPytest && output.includes('"severity":"error"');
    return Promise.resolve({
      exitCode: isPytest ? 4 : Number(isPyrightFailure),
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout: output,
      stderr: '',
      output,
      outputHead: output,
      outputChars: output.length,
      isOutputCut: false,
    });
  }

  /**
   * Answers the import guard or pyright.
   *
   * @param request - the command.
   * @returns each guarded package's file, one per line, or a clean pyright report.
   */
  private answer(request: IChildProcessRequest): string {
    const guardIndex = request.args.indexOf('-c');
    if (guardIndex === -1) {
      return this.answerPyright(request);
    }
    const sourceRoot = join(request.cwd, 'src');
    const ownRoot = existsSync(sourceRoot) ? sourceRoot : request.cwd;
    const root = request.cwd === this.pinnedTree ? ownRoot : (this.importRoot ?? ownRoot);
    return request.args
      .slice(guardIndex + 2)
      .map((name) => `${name}=${join(root, name, '__init__.py')}`)
      .join('\n');
  }

  /**
   * Answers pyright: one error in each scripted error file it checks, every one with no file
   * arguments, else the ones it was given.
   *
   * @param request - the pyright command.
   * @returns its JSON report, clean when it was given no such file.
   */
  private answerPyright(request: IChildProcessRequest): string {
    const isProjectWide = !request.args.some((arg) => arg.endsWith('.py'));
    const reportsErrors =
      this.keepErrorsWithFile === null || existsSync(join(request.cwd, this.keepErrorsWithFile));
    const diagnostics = (reportsErrors ? this.pyrightErrorFiles : [])
      .map((path) => join(request.cwd, path))
      .filter((file) => isProjectWide || request.args.includes(file))
      .map((file) =>
        JSON.stringify({
          file,
          severity: 'error',
          message: 'Argument of type "Literal[\'a\']" cannot be assigned to parameter "x"',
          rule: 'reportArgumentType',
        }),
      );
    return diagnostics.length === 0
      ? cleanPyrightReport
      : `{"generalDiagnostics":[${diagnostics.join(',')}],"summary":{"errorCount":${String(diagnostics.length)}}}`;
  }
}

/** Resolves every toolchain to its bare name, for a stubbed runner that never spawns anything. */
export class BareNameToolchain implements IToolchain {
  resolve(kind: ToolchainKind): string {
    return kind;
  }
}

/**
 * Resolves every toolchain to the Node running the spec, so a `nodePackage` command (stainlex's
 * installed `typescript/bin/tsc`) runs on it.
 */
export class RunningNodeToolchain implements IToolchain {
  resolve(): string {
    return process.execPath;
  }
}
