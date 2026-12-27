import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cwd, env, stderr, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  createStainlexCore,
  type IBuildOutcome,
  type IBuildRequest,
  type IStainlexCore,
} from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { ICommandLineResult } from '../interfaces/i-command-line-result.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import { cliResultSchema } from '../schemas/cli-result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { CommandRegistrationService } from './command-registration.service.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

const passingOutcome: IBuildOutcome = {
  diagnostics: [],
  writtenTargets: [],
  failedTargets: [],
  error: null,
  isFailing: false,
};

/** A fake pipeline that hangs in `lint` and `build` until it is stopped or killed, and says when it started. */
interface IHangingCore {
  readonly stainlexCore: IStainlexCore;
  /** Resolves once `lint` or `build` was called. */
  readonly started: Promise<void>;
}

/** What a spec's nested-run driver is given, and the pipelines the factory makes after the outer one. */
interface INestedRunHarness {
  /** Makes each nested pipeline, in order. */
  readonly createNestedCore: () => IStainlexCore;
  /** Runs while the outer `lint` is in progress: it calls the run's nested-run methods. */
  readonly drive: (commandRun: ICommandRun) => Promise<void>;
  /** Where the outer run's signals arrive. */
  readonly hostProcess: FakeHostProcess;
  /** The `<name>:stop` and `<name>:kill` calls of every fake pipeline, in order. */
  readonly events: string[];
}

/**
 * A fake pipeline whose `lint` and `build` call `runCommand`, and which records its `stop` and `kill` calls.
 *
 * @param name - the prefix of its recorded events.
 * @param events - where its `stop` and `kill` calls are recorded.
 * @param runCommand - what `lint` and `build` do.
 */
function createFakeCore(
  name: string,
  events: string[],
  runCommand: (request: IBuildRequest) => Promise<IBuildOutcome>,
): IStainlexCore {
  return {
    ...uncalledWorkspaceWatchAndConformanceMethods,
    version: '9.9.9',
    build: runCommand,
    lint: runCommand,
    transformSpec: () => Promise.reject(new Error('This spec runs no spec --transformed.')),
    configSchema: {},
    stop: (): Promise<void> => {
      events.push(`${name}:stop`);
      return Promise.resolve();
    },
    kill: (): void => {
      events.push(`${name}:kill`);
    },
  };
}

/**
 * A fake nested pipeline that hangs until the call it ends on.
 *
 * @param events - where its `stop` and `kill` calls are recorded, as `nested:<call>`.
 * @param endsOn - `stop` for a pipeline that ends gracefully, `kill` for one that ignores a stop.
 */
function createHangingCore(events: string[], endsOn: 'stop' | 'kill'): IHangingCore {
  const { promise: ended, resolve: end } = Promise.withResolvers<void>();
  const { promise: started, resolve: start } = Promise.withResolvers<void>();
  const hang = async (): Promise<IBuildOutcome> => {
    start();
    await ended;
    return passingOutcome;
  };
  const stainlexCore = createFakeCore('nested', events, hang);
  return {
    started,
    stainlexCore: {
      ...stainlexCore,
      stop: async (): Promise<void> => {
        await stainlexCore.stop();
        if (endsOn === 'stop') {
          end();
        }
      },
      kill: (): void => {
        stainlexCore.kill();
        end();
      },
    },
  };
}

/**
 * Runs `stainlex lint` on a fake outer pipeline whose `lint` hands the run to `harness.drive`, so a spec can run
 * nested command lines while a real top-level run is live, with its signal handling in place.
 *
 * @param harness - the nested pipelines, the driver, the host process and the event log.
 * @returns the outer run's exit code.
 */
async function runWithNestedDriver(harness: INestedRunHarness): Promise<ExitCode> {
  // A spy calls through to the real registration and keeps each parse's run: the first is the top-level one.
  const register = vi.spyOn(CommandRegistrationService.prototype, 'register');
  const outerCore = createFakeCore('outer', harness.events, async () => {
    const topLevelRun = register.mock.calls[0]?.[1];
    if (topLevelRun === undefined) {
      throw new Error('The top-level run registered no commands.');
    }
    await harness.drive(topLevelRun);
    return passingOutcome;
  });
  let createdCores = 0;
  const createCore = (): IStainlexCore => {
    createdCores += 1;
    return createdCores === 1 ? outerCore : harness.createNestedCore();
  };
  return new CliProgramService(
    createCore,
    new CapturingReporter(),
    new ExitCodeService(),
    harness.hostProcess,
  ).run(['node', 'stainlex', 'lint'], cwd());
}

/** A real pipeline, as `main.ts` creates it but with a fixed clock and randomness. */
function createRealCore(): IStainlexCore {
  return createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
}

describe('CliProgramService nested command-line runs (M11 task 841)', () => {
  let workspace: string;
  let events: string[];
  let hostProcess: FakeHostProcess;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'stainlex-nested-run-spec-'));
    cpSync(fixtureDirectory, workspace, { recursive: true });
    events = [];
    hostProcess = new FakeHostProcess();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(workspace, { recursive: true, force: true });
  });

  /**
   * Runs one nested command line, never cancelled, from inside a live top-level run.
   *
   * @param commandArguments - the arguments after `stainlex`.
   * @param createNestedCore - makes the nested pipeline.
   * @param startDirectory - the nested run's start directory.
   * @returns the nested run's result.
   */
  async function runNested(
    commandArguments: readonly string[],
    createNestedCore: () => IStainlexCore = createRealCore,
    startDirectory: string = workspace,
  ): Promise<ICommandLineResult> {
    const results: ICommandLineResult[] = [];
    const outerExitCode = await runWithNestedDriver({
      createNestedCore,
      hostProcess,
      events,
      drive: async (commandRun) => {
        results.push(
          await commandRun.runCommandLine({
            arguments: commandArguments,
            startDirectory,
            cancelSignal: new AbortController().signal,
          }),
        );
      },
    });
    expect(outerExitCode).toBe(ExitCode.success);
    const [result] = results;
    if (result === undefined) {
      throw new Error('The nested run returned nothing.');
    }
    return result;
  }

  it('returns the stdout of a nested lint --format json', async () => {
    const result = await runNested(['lint', '--format=json']);

    expect(result.exitCode).toBe(ExitCode.success);
    expect(result.stderr).toBe('');
    const report: unknown = JSON.parse(result.stdout);
    expect(new Ajv({ allErrors: true }).validate(cliResultSchema, report)).toBe(true);
    expect(report).toMatchObject({ isFailing: false, error: null });
  });

  it('writes nothing to the process streams during a nested run', async () => {
    const stdoutWrite = vi.spyOn(stdout, 'write');
    const stderrWrite = vi.spyOn(stderr, 'write');

    const pretty = await runNested(['lint']);
    const usage = await runNested(['lint', '--no-such-option']);

    expect(pretty.stdout).not.toBe('');
    expect(usage.stderr).not.toBe('');
    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });

  it('a cancel stops only the nested core', async () => {
    const nested = createHangingCore(events, 'stop');
    const cancel = new AbortController();
    const eventsAtResult: string[] = [];
    const results: ICommandLineResult[] = [];

    const outerExitCode = await runWithNestedDriver({
      createNestedCore: () => nested.stainlexCore,
      hostProcess,
      events,
      drive: async (commandRun) => {
        const running = commandRun.runCommandLine({
          arguments: ['lint', '--format=json'],
          startDirectory: workspace,
          cancelSignal: cancel.signal,
        });
        await nested.started;
        cancel.abort();
        results.push(await running);
        eventsAtResult.push(...events);
      },
    });

    expect(results.map(({ exitCode }) => exitCode)).toEqual([ExitCode.interrupted]);
    expect(eventsAtResult).toContain('nested:stop');
    expect(eventsAtResult.filter((event) => !event.startsWith('nested:'))).toEqual([]);
    expect(outerExitCode).toBe(ExitCode.success);
  });

  it('a repeat SIGINT kills every live core, nested ones included', async () => {
    const nested = createHangingCore(events, 'kill');

    const outerExitCode = await runWithNestedDriver({
      createNestedCore: () => nested.stainlexCore,
      hostProcess,
      events,
      drive: async (commandRun) => {
        const running = commandRun.runCommandLine({
          arguments: ['lint'],
          startDirectory: workspace,
          cancelSignal: new AbortController().signal,
        });
        await nested.started;
        hostProcess.emit('SIGINT');
        expect(events).toEqual(['outer:stop', 'nested:stop']);
        hostProcess.emit('SIGINT');
        expect(events).toEqual(['outer:stop', 'nested:stop', 'outer:kill', 'nested:kill']);
        await running;
      },
    });

    expect(hostProcess.exitCodes).toEqual([ExitCode.interrupted]);
    expect(outerExitCode).toBe(ExitCode.interrupted);
    expect(hostProcess.listenerCount('SIGINT') + hostProcess.listenerCount('SIGTERM')).toBe(0);
  });

  it('killLiveCores kills a running nested core synchronously', async () => {
    const nested = createHangingCore(events, 'kill');
    const results: ICommandLineResult[] = [];

    await runWithNestedDriver({
      createNestedCore: () => nested.stainlexCore,
      hostProcess,
      events,
      drive: async (commandRun) => {
        const running = commandRun.runCommandLine({
          arguments: ['lint'],
          startDirectory: workspace,
          cancelSignal: new AbortController().signal,
        });
        await nested.started;
        commandRun.killLiveCores();
        expect(events).toEqual(['outer:kill', 'nested:kill']);
        results.push(await running);
      },
    });

    expect(results.map(({ exitCode }) => exitCode)).toEqual([ExitCode.success]);
  });

  it('returns 130 without creating a core for an already-cancelled call', async () => {
    const cancel = new AbortController();
    cancel.abort();
    let nestedCoresCreated = 0;
    const results: ICommandLineResult[] = [];

    await runWithNestedDriver({
      createNestedCore: () => {
        nestedCoresCreated += 1;
        return createFakeCore('nested', events, () => Promise.resolve(passingOutcome));
      },
      hostProcess,
      events,
      drive: async (commandRun) => {
        results.push(
          await commandRun.runCommandLine({
            arguments: ['build', '--format=json'],
            startDirectory: workspace,
            cancelSignal: cancel.signal,
          }),
        );
      },
    });

    expect(results).toEqual([{ exitCode: ExitCode.interrupted, stdout: '', stderr: '' }]);
    expect(nestedCoresCreated).toBe(0);
    expect(events.filter((event) => event.startsWith('nested:'))).toEqual([]);
  });

  it('returns exit 2 and the usage text for an unknown option', async () => {
    const result = await runNested(['lint', '--no-such-option'], () =>
      createFakeCore('nested', events, () => Promise.resolve(passingOutcome)),
    );

    expect(result.exitCode).toBe(ExitCode.usage);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain("error: unknown option '--no-such-option'");
  });

  it('leaves process.env and process.cwd unchanged after a nested run', async () => {
    const environmentBefore = { ...env };
    const directoryBefore = cwd();

    const result = await runNested(['lint', '--format=json']);

    expect(result.exitCode).toBe(ExitCode.success);
    expect(workspace).not.toBe(directoryBefore);
    expect(cwd()).toBe(directoryBefore);
    expect({ ...env }).toEqual(environmentBefore);
  });

  it('hands Prism an absolute spec path', async () => {
    // Prism resolves a relative spec path against process.cwd() (prism.mock-server.ts:152), the launch directory,
    // and the mock spec path is joined under the build's output path, which is resolved from the start directory
    // (target-build.service.ts:333). So a nested run reaches the pipeline only with an absolute start directory.
    // This proves that precondition (an absolute start directory, or a refusal), not Prism's own launch.
    const requests: IBuildRequest[] = [];
    const recordingCore = (): IStainlexCore =>
      createFakeCore('nested', events, (request) => {
        requests.push(request);
        return Promise.resolve(passingOutcome);
      });

    const absolute = await runNested(['build', '--format=json'], recordingCore);
    const relative = await runNested(['build', '--format=json'], recordingCore, 'acme');

    expect(absolute.exitCode).toBe(ExitCode.success);
    expect(requests.map(({ startDirectory }) => startDirectory)).toEqual([workspace]);
    expect(relative.exitCode).toBe(ExitCode.internal);
    expect(relative.stderr).toContain('needs an absolute start directory, not acme');
  });
});
