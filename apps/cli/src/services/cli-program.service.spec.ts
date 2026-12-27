import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  CheckCommandUnavailableException,
  ChildProcessService,
  EnvService,
  type IBuildOutcome,
  type IBuildRequest,
  type ILaunchedProcess,
  type ISpecOutcome,
  type IStainlexCore,
  type IWrittenTarget,
  MissingOutputPathException,
  MissingTargetWriterException,
} from '@stainlex/core';
import {
  DiagnosticSeverity,
  FailOnThreshold,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { Ajv, type SchemaObject } from 'ajv';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { laterPhaseCommands } from '../constants/later-phase-commands.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { cliResultSchema } from '../schemas/cli-result.schema.js';
import { resultSchema } from '../schemas/result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/**
 * A child that starts a long-running grandchild, records the grandchild's PID in the file named by
 * its first argument, ignores SIGTERM and runs forever.
 *
 * @remarks
 * Each PID file in this spec is written to a temporary file and renamed into place, so it appears
 * whole: written in place, it exists (empty) before the PID is in it, and on a loaded machine the spec
 * could read `''` as PID `0` (M4 task 327).
 */
const parentOfGrandchildScript = [
  "const { spawn } = require('node:child_process');",
  "const { renameSync, writeFileSync } = require('node:fs');",
  "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
  "writeFileSync(process.argv[1] + '.tmp', String(grandchild.pid));",
  "renameSync(process.argv[1] + '.tmp', process.argv[1]);",
  "process.on('SIGTERM', () => {});",
  'setInterval(() => {}, 1000);',
].join('\n');

/**
 * A stand-in for Prism: a server process that records its own PID in the file named by its first
 * argument, ignores SIGTERM and runs until it is killed.
 */
const mockServerStandInScript = [
  "require('node:fs').writeFileSync(process.argv[1] + '.tmp', String(process.pid));",
  "require('node:fs').renameSync(process.argv[1] + '.tmp', process.argv[1]);",
  "process.on('SIGTERM', () => {});",
  'setInterval(() => {}, 1000);',
].join('\n');

const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-'));

afterAll(() => {
  // A killed child tree can hold its working directory on Windows (EPERM, EBUSY) for a while after it
  // is reported gone when the machine is loaded: retry for up to about 6 s, as the core process spec does.
  rmSync(temporaryRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/**
 * Says whether a process is still running.
 *
 * @param pid - the process.
 * @returns `false` once it has gone.
 */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Waits up to 15 s for a condition.
 *
 * @param condition - what to wait for.
 * @returns whether it held in time.
 */
async function waitFor(condition: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (condition()) {
      return true;
    }
    await delay(100);
  }
  return condition();
}

/**
 * A stand-in for a build whose check command hangs, the way Jest can: it runs the
 * grandchild-starting child through the given service and reports the target as failed once that
 * child has been killed.
 *
 * @param childProcessService - the service the fake pipeline runs its child through.
 * @param pidFile - where the child records its grandchild's PID.
 * @returns a failing outcome, once the child has ended.
 */
async function runHangingCheck(
  childProcessService: ChildProcessService,
  pidFile: string,
): Promise<IBuildOutcome> {
  await childProcessService.run({
    command: process.execPath,
    args: ['-e', parentOfGrandchildScript, pidFile],
    cwd: temporaryRoot,
    environment: {},
    timeoutMs: 120_000,
    outputLimitChars: 1_000,
    isEnvironmentIsolated: false,
  });
  return { ...passingOutcome, failedTargets: ['typescript'], isFailing: true };
}

/**
 * Launches the Prism stand-in through the service, as the mock-server adapter launches Prism once
 * core binds `IProcessLauncher` to it (G47-I6).
 *
 * @param childProcessService - the service the mock server is launched through.
 * @param pidFile - where the stand-in records its own PID.
 * @returns the launched stand-in.
 */
function launchMockServerStandIn(
  childProcessService: ChildProcessService,
  pidFile: string,
): ILaunchedProcess {
  return childProcessService.launch({
    command: process.execPath,
    args: ['-e', mockServerStandInScript, pidFile],
    cwd: temporaryRoot,
    environment: {},
  });
}

/** One CLI run: its exit code, what it printed, and what the pipeline was asked. */
interface ICliRunResult {
  exitCode: ExitCode;
  reporter: CapturingReporter;
  requests: IBuildRequest[];
}

const passingOutcome: IBuildOutcome = {
  diagnostics: [],
  writtenTargets: [],
  failedTargets: [],
  error: null,
  isFailing: false,
};

/** What the fake pipeline gives as its config schema. */
const fakeConfigSchema = { title: 'stainless.yml', type: 'object' };

const passingSpecOutcome: ISpecOutcome = {
  diagnostics: [],
  document: { openapi: '3.0.3', paths: {} },
  isFailing: false,
};

/** The result's list keys an outcome that wrote, skipped and applied nothing prints empty. */
const emptyReportParts = {
  writtenTargets: [],
  failedTargets: [],
  skipped: [],
  applied: [],
  import: null,
  existingConfig: null,
};

/**
 * Runs one command line against a fake pipeline.
 *
 * @param args - the arguments after `stainlex`.
 * @param runPipeline - what both `build` and `lint` do.
 * @returns the exit code, what was printed and the requests the pipeline received.
 */
async function runCli(
  args: readonly string[],
  runPipeline: (request: IBuildRequest) => Promise<IBuildOutcome> = () =>
    Promise.resolve(passingOutcome),
): Promise<ICliRunResult> {
  const requests: IBuildRequest[] = [];
  const recordAndRun = (request: IBuildRequest): Promise<IBuildOutcome> => {
    requests.push(request);
    return runPipeline(request);
  };
  const stainlexCore: IStainlexCore = {
    version: '9.9.9',
    build: recordAndRun,
    lint: recordAndRun,
    transformSpec: (request) => {
      requests.push(request);
      return Promise.resolve(passingSpecOutcome);
    },
    configSchema: fakeConfigSchema,
    stop: () => Promise.resolve(),
    kill: () => undefined,
    ...uncalledWorkspaceWatchAndConformanceMethods,
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args], '/work');
  return { exitCode, reporter, requests };
}

describe('CliProgramService build --target (D110)', () => {
  it.each([
    [
      'build --integrate --target python',
      ['build', '--integrate', '--target', 'python'],
      ['python'],
    ],
    [
      'repeated --target, in order',
      ['build', '--target', 'python', '--integrate', '--target', 'typescript'],
      ['python', 'typescript'],
    ],
    ['plain build --target go', ['build', '--target', 'go'], ['go']],
    [
      'a comma is part of the name, not a separator',
      ['build', '--target', 'go,python'],
      ['go,python'],
    ],
    ['no --target', ['build', '--integrate'], undefined],
  ])(
    'passes the --target selection to the pipeline: %s',
    async (_name, args: string[], expectedSelectedTargets?: string[]) => {
      const { exitCode, requests } = await runCli(args);

      expect(exitCode).toBe(ExitCode.success);
      expect(requests).toHaveLength(1);
      expect(requests[0]?.selectedTargets).toEqual(expectedSelectedTargets);
    },
  );
});

/** A target written with its checks passed. */
const writtenTypescriptTarget: IWrittenTarget = {
  target: 'typescript',
  outputPath: 'out/typescript',
  fileCount: 3,
  hasCheckCommands: true,
  uncheckedReason: null,
  ownedOutput: null,
};

describe('CliProgramService build checks (M18 task 1350)', () => {
  it('passes --offline to the pipeline, and online without it', async () => {
    const offline = await runCli(['build', '--offline']);
    const online = await runCli(['build']);

    expect(offline.requests[0]?.isOffline).toBe(true);
    expect(online.requests[0]?.isOffline).toBe(false);
  });

  it('never says that tests passed when --skip-tests left them out', async () => {
    const { reporter } = await runCli(['build', '--skip-tests'], () =>
      Promise.resolve({
        ...passingOutcome,
        writtenTargets: [{ ...writtenTypescriptTarget, areTestsSkipped: true }],
      }),
    );

    expect(reporter.stdout).toContain('(3 files); lint passed, tests not run.');
    expect(reporter.stdout).not.toContain('tests passed');
  });

  it('never says that all passed when the check of the MCP server did not (R93)', async () => {
    const packageCheckNote = 'the MCP server failed its check';
    const summarise = async (target: Partial<IWrittenTarget>): Promise<string> => {
      const { reporter } = await runCli(['build'], () =>
        Promise.resolve({
          ...passingOutcome,
          writtenTargets: [{ ...writtenTypescriptTarget, packageCheckNote, ...target }],
        }),
      );
      return reporter.stdout;
    };

    const full = await summarise({});
    expect(full).toContain(
      `(3 files); the SDK passed its lint and its tests, but ${packageCheckNote}.`,
    );
    expect(full).not.toContain('lint and tests passed');
    expect(await summarise({ areTestsSkipped: true })).toContain(
      `(3 files); the SDK passed its lint, its tests were not run, and ${packageCheckNote}.`,
    );
  });

  it('says what the check of a docs site looked at, never that its tests passed', async () => {
    const checkedSummary = 'the site was not built; only its HTTP samples were checked';
    const { reporter } = await runCli(['build', '--skip-tests'], () =>
      Promise.resolve({
        ...passingOutcome,
        writtenTargets: [{ ...writtenTypescriptTarget, target: 'docs', checkedSummary }],
      }),
    );

    expect(reporter.stdout).toContain(`(3 files); ${checkedSummary}.`);
    expect(reporter.stdout).not.toContain('tests passed');
  });

  it('says a target was written but not checked, and why, instead of "no lint or test"', async () => {
    const { reporter } = await runCli(['build'], () =>
      Promise.resolve({
        ...passingOutcome,
        writtenTargets: [
          {
            target: 'python',
            outputPath: 'out/python',
            fileCount: 3,
            hasCheckCommands: true,
            uncheckedReason: 'uv was not found',
            ownedOutput: null,
          },
        ],
      }),
    );

    expect(reporter.stdout).toContain(
      'Wrote python to out/python (3 files); not checked (uv was not found).',
    );
    expect(reporter.stdout).not.toContain('no lint or test');
  });
});

describe('CliProgramService', () => {
  /** The services the signal cases create, killed after each case even when an assertion failed. */
  const signalledServices: ChildProcessService[] = [];

  afterEach(() => {
    signalledServices.splice(0).forEach((service) => {
      service.killAllNow();
    });
  });

  it('passes the global flags, before or after the command, to the pipeline', async () => {
    const { exitCode, requests } = await runCli([
      '--spec',
      'a.yml',
      'build',
      '--config',
      'c.yml',
      '--fail-on',
      'warning',
    ]);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toMatchObject([
      {
        startDirectory: '/work',
        configOverride: 'c.yml',
        specOverrides: ['a.yml'],
        isVerbose: false,
        allowRemoteRefs: false,
        failOn: FailOnThreshold.warning,
        isTestStepSkipped: false,
      },
    ]);
  });

  it.each([
    ['build --skip-tests', ['build', '--skip-tests'], true],
    ['build alone', ['build'], false],
    ['lint', ['lint'], false],
  ])(
    'passes isTestStepSkipped to the pipeline: %s',
    async (_name, args: string[], expectedIsTestStepSkipped) => {
      const { requests } = await runCli(args);

      expect(requests).toEqual([
        expect.objectContaining({ isTestStepSkipped: expectedIsTestStepSkipped }),
      ]);
    },
  );

  it('passes every --spec in order, --verbose and --allow-remote-refs to the pipeline', async () => {
    const { exitCode, requests } = await runCli([
      'lint',
      '--spec',
      'a.yml',
      '--verbose',
      '--spec',
      'b.yml',
      '--allow-remote-refs',
    ]);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      expect.objectContaining({
        specOverrides: ['a.yml', 'b.yml'],
        isVerbose: true,
        allowRemoteRefs: true,
      }),
    ]);
  });

  it.each([
    ['a failing run', { ...passingOutcome, isFailing: true }, ExitCode.failed, true],
    ['a passing run', passingOutcome, ExitCode.success, false],
    [
      'a deliberate usage failure',
      { ...passingOutcome, error: new MissingOutputPathException('typescript'), isFailing: true },
      ExitCode.usage,
      false,
    ],
  ])(
    'isFailing is true exactly when the exit code is 1: %s',
    async (_name, outcome: IBuildOutcome, expectedExitCode, expectedIsFailing) => {
      const { exitCode, reporter } = await runCli(['build', '--format', 'json'], () =>
        Promise.resolve(outcome),
      );

      expect(exitCode).toBe(expectedExitCode);
      expect(JSON.parse(reporter.stdout)).toMatchObject({
        schemaVersion: 8,
        isFailing: expectedIsFailing,
      });
    },
  );

  it('schema prints the config schema, and schema --result the result schema, as two-space JSON with a final LF', async () => {
    const config = await runCli(['schema']);
    const result = await runCli(['schema', '--result']);

    expect(config.exitCode).toBe(ExitCode.success);
    expect(config.reporter.stdout).toBe(`${JSON.stringify(fakeConfigSchema, null, 2)}\n`);
    expect(result.exitCode).toBe(ExitCode.success);
    expect(result.reporter.stdout).toBe(`${JSON.stringify(resultSchema, null, 2)}\n`);
  });

  it('schema --result keeps $schema and title at its root only: draft-07 forbids $schema in a subschema', async () => {
    const { reporter } = await runCli(['schema', '--result']);

    const printed = JSON.parse(reporter.stdout) as SchemaObject;
    const members = printed.anyOf as SchemaObject[];

    expect(printed.$schema).toBe('http://json-schema.org/draft-07/schema#');
    expect(members).toHaveLength(11);
    for (const member of members) {
      expect(member).not.toHaveProperty('$schema');
      expect(member).not.toHaveProperty('title');
    }
  });

  it('spec --transformed prints the document as JSON under --format json, and the diagnostics on stderr', async () => {
    const { exitCode, reporter, requests } = await runCli([
      'spec',
      '--transformed',
      '--format',
      'json',
      '--spec',
      'a.yml',
    ]);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([expect.objectContaining({ specOverrides: ['a.yml'] })]);
    expect(reporter.stdout).toBe(`${JSON.stringify(passingSpecOutcome.document, null, 2)}\n`);
    expect(reporter.stderr).toBe('[]\n');
  });

  it.each([
    [
      'a deliberate failure in error',
      { ...passingOutcome, error: new MissingOutputPathException('typescript'), isFailing: true },
    ],
    [
      'a written target',
      {
        ...passingOutcome,
        writtenTargets: [writtenTypescriptTarget],
      },
    ],
  ])(
    'the result validates against the result schema with %s',
    async (_name, outcome: IBuildOutcome) => {
      const validate = new Ajv({ allErrors: true }).compile(cliResultSchema);
      const { reporter } = await runCli(['build', '--format', 'json'], () =>
        Promise.resolve(outcome),
      );

      const isValid = validate(JSON.parse(reporter.stdout));

      expect(validate.errors ?? []).toEqual([]);
      expect(isValid).toBe(true);
    },
  );

  it('spec without --transformed is invalid usage', async () => {
    const { exitCode, requests } = await runCli(['spec']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(requests).toEqual([]);
  });

  it('exits 1 when the outcome is failing, and prints the diagnostics as JSON', async () => {
    const failingOutcome: IBuildOutcome = {
      diagnostics: [
        {
          code: 'Config/SchemaViolation',
          severity: DiagnosticSeverity.error,
          message: 'bad',
          location: { spec: null, config: null, surface: null },
          target: null,
          fix: null,
        },
      ],
      writtenTargets: [],
      failedTargets: [],
      error: null,
      isFailing: true,
    };

    const { exitCode, reporter } = await runCli(['lint', '--format', 'json'], () =>
      Promise.resolve(failingOutcome),
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(reporter.stdout).toContain('"code": "Config/SchemaViolation"');
    expect(reporter.stdout).toContain('"error": null');
    expect(reporter.stderr).toBe('');
  });

  it.each([
    [['lint', '--fail-on', 'loud']],
    [['lint', '--format', 'yaml']],
    [['frobnicate']],
    [[]],
  ])('exits 2 on invalid usage: %j', async (args) => {
    const { exitCode, requests } = await runCli(args);

    expect(exitCode).toBe(ExitCode.usage);
    expect(requests).toEqual([]);
  });

  it('answers a later-phase command with "lands in phase N" and exit 2', async () => {
    const { exitCode, reporter } = await runCli(['studio']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(reporter.stderr).toBe('error: stainlex studio lands in phase 4 (F43).\n');
  });

  it('prints the version and exits 0', async () => {
    const { exitCode, reporter } = await runCli(['--version']);

    expect(exitCode).toBe(ExitCode.success);
    expect(reporter.stdout).toBe('9.9.9\n');
  });

  it("exits with a DomainException's own code", async () => {
    const stop = new PipelineStoppedException({
      code: 'OpenAPISpecFatalError',
      severity: DiagnosticSeverity.fatal,
      message: 'gone',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    });

    const { exitCode, reporter } = await runCli(['build'], () => Promise.reject(stop));

    expect(exitCode).toBe(ExitCode.failed);
    expect(reporter.stderr).toContain('gone');
  });

  it('exits 3 on an internal fault, with the stack only under --debug', async () => {
    const fault = (): Promise<IBuildOutcome> => Promise.reject(new TypeError('a stainlex bug'));

    const plain = await runCli(['build'], fault);
    const debug = await runCli(['build', '--debug'], fault);

    expect(plain.exitCode).toBe(ExitCode.internal);
    expect(plain.reporter.stderr).toContain('internal error: a stainlex bug');
    expect(plain.reporter.stderr).not.toContain('cli-program.service.spec');
    expect(debug.exitCode).toBe(ExitCode.internal);
    expect(debug.reporter.stderr).toContain('cli-program.service.spec');
  });

  it("prints the collected diagnostics with a deliberate failure and exits with the failure's code", async () => {
    const outcome: IBuildOutcome = {
      diagnostics: [
        {
          code: 'Config/UndocumentedKey',
          severity: DiagnosticSeverity.warning,
          message: 'client_setings is not a documented Stainless config key.',
          location: { spec: null, config: null, surface: null },
          target: null,
          fix: null,
        },
      ],
      writtenTargets: [],
      failedTargets: [],
      error: new MissingOutputPathException('typescript'),
      isFailing: true,
    };

    const json = await runCli(['build', '--format', 'json'], () => Promise.resolve(outcome));
    const pretty = await runCli(['build'], () => Promise.resolve(outcome));

    expect(json.exitCode).toBe(ExitCode.usage);
    expect(json.reporter.stderr).toBe('');
    const report: unknown = JSON.parse(json.reporter.stdout);
    expect(report).toEqual({
      schemaVersion: 8,
      isFailing: false,
      diagnostics: [expect.objectContaining({ code: 'Config/UndocumentedKey' })],
      ...emptyReportParts,
      error: {
        code: 'missingOutputPath',
        message: expect.stringContaining('targets.typescript.output_path') as unknown,
        exitCode: 2,
      },
    });
    expect(pretty.exitCode).toBe(ExitCode.usage);
    expect(pretty.reporter.stdout).toContain('Config/UndocumentedKey');
    expect(pretty.reporter.stderr).toContain('error: The typescript target has no output path.');
  });

  it('says a failed target was not written, naming both causes, and exits 1', async () => {
    const outcome: IBuildOutcome = {
      ...passingOutcome,
      failedTargets: ['typescript'],
      isFailing: true,
    };

    const { exitCode, reporter } = await runCli(['build', '--fail-on', 'never'], () =>
      Promise.resolve(outcome),
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(reporter.stdout).toContain(
      'Did not write typescript: it has a shape it cannot write yet (Unsupported/NotYetWritten) or a failed lint or test step, so its output path is unchanged.',
    );
  });

  it('exits 1 for a missing toolchain (ruling F-1), and 3 for a target with no registered writer', async () => {
    const missingToolchain = await runCli(['build'], () =>
      Promise.resolve({
        ...passingOutcome,
        error: new CheckCommandUnavailableException(
          'typescript',
          'typescript/bin/tsc is not installed with stainlex',
        ),
        isFailing: true,
      }),
    );
    const missingWriter = await runCli(['build'], () =>
      Promise.reject(new MissingTargetWriterException('python')),
    );

    expect(missingToolchain.exitCode).toBe(ExitCode.failed);
    expect(missingToolchain.reporter.stderr).toContain('error: Cannot run a check command');
    expect(missingToolchain.reporter.stderr).not.toContain('internal error');
    expect(missingWriter.exitCode).toBe(ExitCode.internal);
    expect(missingWriter.reporter.stderr).toContain('internal error: Cannot run a check command');
  });

  it('exits 3 when the pipeline itself cannot be created', async () => {
    const reporter = new CapturingReporter();
    const failingFactory = (): IStainlexCore => {
      throw new TypeError('cannot read package.json');
    };

    const exitCode = await new CliProgramService(
      failingFactory,
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', 'build'], '/work');

    expect(exitCode).toBe(ExitCode.internal);
    expect(reporter.stderr).toContain('internal error: cannot read package.json');
  });

  it.each([
    ['SIGTERM', ExitCode.terminated],
    ['SIGINT', ExitCode.interrupted],
  ] as const)(
    'on %s, kills the check commands and the mock server it started with their whole tree, then exits %i',
    { timeout: 60_000 },
    async (signal, expectedExitCode) => {
      const hostProcess = new FakeHostProcess();
      const childProcessService = new ChildProcessService(new EnvService(), 1_000);
      signalledServices.push(childProcessService);
      const pidFile = join(temporaryRoot, `grandchild-${signal}.pid`);
      const mockServerPidFile = join(temporaryRoot, `mock-server-${signal}.pid`);
      // Prism is detached in its own process group on POSIX, so a terminal's signal never reaches
      // it: only the CLI's stop on the first signal can end it.
      const mockServer = launchMockServerStandIn(childProcessService, mockServerPidFile);
      // A stand-in for a check command such as Jest: it starts a worker that runs forever, and
      // ignores SIGTERM itself, so only the tree kill can end it.
      const hangingBuild = (): Promise<IBuildOutcome> =>
        runHangingCheck(childProcessService, pidFile);
      const stainlexCore: IStainlexCore = {
        version: '9.9.9',
        build: hangingBuild,
        lint: hangingBuild,
        transformSpec: () => Promise.resolve(passingSpecOutcome),
        configSchema: {},
        stop: () => childProcessService.stopAll(),
        kill: () => {
          childProcessService.killAllNow();
        },
        ...uncalledWorkspaceWatchAndConformanceMethods,
      };

      const running = new CliProgramService(
        () => stainlexCore,
        new CapturingReporter(),
        new ExitCodeService(),
        hostProcess,
      ).run(['node', 'stainlex', 'build'], temporaryRoot);
      expect(await waitFor(() => existsSync(pidFile) && existsSync(mockServerPidFile))).toBe(true);
      const grandchildPid = Number(readFileSync(pidFile, 'utf8'));
      const mockServerPid = Number(readFileSync(mockServerPidFile, 'utf8'));
      expect(isRunning(grandchildPid) && isRunning(mockServerPid)).toBe(true);
      hostProcess.emit(signal);

      expect(await running).toBe(expectedExitCode);
      expect(await waitFor(() => !isRunning(grandchildPid))).toBe(true);
      await mockServer.exited;
      expect(mockServer.hasExited()).toBe(true);
      expect(await waitFor(() => !isRunning(mockServerPid))).toBe(true);
      expect(hostProcess.exitCodes).toEqual([]);
      expect(hostProcess.listenerCount('SIGINT') + hostProcess.listenerCount('SIGTERM')).toBe(0);
    },
  );

  it(
    'on a repeat signal during the graceful stop, kills every child tree and the mock server at once, then exits',
    { timeout: 60_000 },
    async () => {
      const hostProcess = new FakeHostProcess();
      // A grace far longer than the test, so only the repeat signal's kill can end the child.
      const childProcessService = new ChildProcessService(new EnvService(), 600_000);
      signalledServices.push(childProcessService);
      const pidFile = join(temporaryRoot, 'grandchild-repeat.pid');
      const mockServerPidFile = join(temporaryRoot, 'mock-server-repeat.pid');
      // Launched through the registry, as Prism is: the one killAllNow must reach it too.
      const mockServer = launchMockServerStandIn(childProcessService, mockServerPidFile);
      const hangingBuild = (): Promise<IBuildOutcome> =>
        runHangingCheck(childProcessService, pidFile);
      const stainlexCore: IStainlexCore = {
        version: '9.9.9',
        build: hangingBuild,
        lint: hangingBuild,
        transformSpec: () => Promise.resolve(passingSpecOutcome),
        configSchema: {},
        stop: () => childProcessService.stopAll(),
        kill: () => {
          childProcessService.killAllNow();
        },
        ...uncalledWorkspaceWatchAndConformanceMethods,
      };

      const running = new CliProgramService(
        () => stainlexCore,
        new CapturingReporter(),
        new ExitCodeService(),
        hostProcess,
      ).run(['node', 'stainlex', 'build'], temporaryRoot);
      expect(await waitFor(() => existsSync(pidFile) && existsSync(mockServerPidFile))).toBe(true);
      const grandchildPid = Number(readFileSync(pidFile, 'utf8'));
      const mockServerPid = Number(readFileSync(mockServerPidFile, 'utf8'));
      expect(isRunning(grandchildPid) && isRunning(mockServerPid)).toBe(true);

      hostProcess.emit('SIGTERM');
      hostProcess.emit('SIGTERM');

      expect(hostProcess.exitCodes).toEqual([ExitCode.terminated]);
      expect(await waitFor(() => !isRunning(grandchildPid))).toBe(true);
      expect(await waitFor(() => !isRunning(mockServerPid))).toBe(true);
      await mockServer.exited;
      expect(mockServer.hasExited()).toBe(true);
      expect(await running).toBe(ExitCode.terminated);
      expect(hostProcess.listenerCount('SIGINT') + hostProcess.listenerCount('SIGTERM')).toBe(0);
    },
  );
});

describe('the adopt command', () => {
  it('no longer lists adopt as a later-phase command', () => {
    expect(laterPhaseCommands.map(({ name }) => name)).not.toContain('adopt');
  });
});

describe('the migrate command', () => {
  it('no longer lists migrate as a later-phase command', () => {
    expect(laterPhaseCommands.map(({ name }) => name)).not.toContain('migrate');
  });
});

describe('a diagnostic with a detail (design v1 §5.2, task 1311)', () => {
  const detailedOutcome: IBuildOutcome = {
    diagnostics: [
      {
        code: 'Unsupported/NotYetWritten',
        severity: DiagnosticSeverity.error,
        message: 'The python SDK cannot include `pets.retrieve` yet: a shape.',
        location: { spec: null, config: null, surface: null },
        target: 'python',
        fix: null,
        detail: 'Owner: F22 (M5). Reason: method pets.retrieve: a shape.',
      },
    ],
    writtenTargets: [],
    failedTargets: ['python'],
    error: null,
    isFailing: true,
  };
  const runDetailed = (args: readonly string[]): Promise<ICliRunResult> =>
    runCli(args, () => Promise.resolve(detailedOutcome));

  it('prints the detail with --debug', async () => {
    const plain = await runDetailed(['lint']);
    const debug = await runDetailed(['lint', '--debug']);

    expect(plain.reporter.stdout).not.toContain('F22');
    expect(debug.reporter.stdout).toContain(
      [
        'error Unsupported/NotYetWritten [python]',
        '  The python SDK cannot include `pets.retrieve` yet: a shape.',
        '  detail: Owner: F22 (M5). Reason: method pets.retrieve: a shape.',
      ].join('\n'),
    );
  });

  it('prints the detail with --debug given before the command', async () => {
    const { reporter } = await runDetailed(['--debug', 'lint']);

    expect(reporter.stdout).toContain(
      '  detail: Owner: F22 (M5). Reason: method pets.retrieve: a shape.',
    );
  });

  it('writes detail in --format json', async () => {
    const validate = new Ajv({ allErrors: true }).compile(cliResultSchema);
    const { reporter } = await runDetailed(['lint', '--format', 'json']);
    const report: unknown = JSON.parse(reporter.stdout);

    expect(validate(report)).toBe(true);
    expect(report).toMatchObject({
      diagnostics: [{ detail: 'Owner: F22 (M5). Reason: method pets.retrieve: a shape.' }],
    });
  });
});
