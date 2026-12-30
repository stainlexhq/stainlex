import { isAbsolute } from 'node:path';

import type { IStainlexCore } from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';
import { Command, Option } from 'commander';

import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliCommandDoc } from '../interfaces/i-cli-command-doc.js';
import type { ICliOptionDoc } from '../interfaces/i-cli-option-doc.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandLineResult } from '../interfaces/i-command-line-result.js';
import type { ICommandLine } from '../interfaces/i-command-line.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IHostProcess } from '../interfaces/i-host-process.js';
import type { IProgramRunScope } from '../interfaces/i-program-run-scope.js';
import { CliCommandDocService } from './cli-command-doc.service.js';
import { CommandRegistrationService } from './command-registration.service.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';

/**
 * The `stainlex` command line (F42): parses it, runs the pipeline, and returns the exit code.
 *
 * @remarks
 * - A thin front end. Its commands, added by `CommandRegistrationService`, call `@stainlex/core`,
 *   which does all the work (architecture v2, goal 1).
 * - The global flags (`--spec`, repeatable, `--allow-remote-refs`, `--config`, `--format`,
 *   `--fail-on`, `--verbose`, `--debug`, `--version`) may come before or after the command.
 *   `--format` and `--fail-on` are checked against their choices by commander, so an invalid
 *   threshold is a usage error (exit `2`) and never reaches the fail-on policy (ruling G5).
 * - Commander never exits the process or writes to a stream itself: `exitOverride` turns its exits
 *   into errors this service maps to exit codes, and its output goes through the reporter.
 * - The pipeline is created inside the run, so even a failure while wiring it is reported and exits
 *   `3`, rather than escaping as Node's own uncaught error.
 * - No process stainlex started may outlive it. A check command runs in its own process group,
 *   which a terminal's Ctrl+C does not reach, and a mock server is not signalled at all when the
 *   signal comes from `kill` or a supervisor. So:
 *   - on the first SIGINT or SIGTERM the pipeline is stopped gracefully: every child is killed with
 *     its tree, a command that runs until stopped (`lint --watch`) is told to end, the run
 *     finishes with those steps failed, and the exit code is `130` or `143`;
 *   - on a repeat signal, which may arrive during that grace period, every process the pipeline
 *     started is killed at once and synchronously, and stainlex exits `130` or `143` straight away;
 *   - on every exit path the pipeline is stopped again as a safety net, and the handlers stay in
 *     place until that stop has finished, so a signal during it is still handled.
 * - A command may run another command line in-process through `ICommandRun.runCommandLine`, as
 *   `stainlex mcp` runs a tool call (M11 design v2 §2.3). The nested run gets a fresh program,
 *   registration, buffering reporter and pipeline from the same factory, and its pipeline joins the
 *   run's live cores while it runs: the signals above stop or kill every live core, nested ones
 *   included.
 */
export class CliProgramService {
  private readonly commandRegistrationService: CommandRegistrationService;
  private readonly cliCommandDocService = new CliCommandDocService();

  /**
   * @param createStainlexCore - creates the pipeline for the directory stainlex was run in; called once per run.
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps outcomes and errors to exit codes.
   * @param hostProcess - where SIGINT and SIGTERM arrive and how to exit: the Node process in
   *   production.
   */
  constructor(
    private readonly createStainlexCore: (startDirectory: string) => IStainlexCore,
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
    private readonly hostProcess: IHostProcess,
  ) {
    this.commandRegistrationService = new CommandRegistrationService(
      diagnosticsReporterService,
      exitCodeService,
    );
  }

  /**
   * Runs one command line.
   *
   * @param argv - the process arguments, starting with the Node executable and the script.
   * @param startDirectory - where stainlex was run.
   * @returns the exit code.
   */
  async run(argv: readonly string[], startDirectory: string): Promise<ExitCode> {
    let stainlexCore: IStainlexCore;
    try {
      stainlexCore = this.createStainlexCore(startDirectory);
    } catch (error) {
      // No program exists yet to parse `--debug`, so the raw arguments are read for it.
      this.diagnosticsReporterService.reportError(error, argv.includes('--debug'));
      return this.exitCodeService.resolveErrorExitCode(error);
    }
    const liveCores = new Set<IStainlexCore>([stainlexCore]);
    return this.runStoppingOnSignals(stainlexCore, liveCores, (interruptSignal) =>
      this.runProgram({
        stainlexCore,
        argv,
        startDirectory,
        interruptSignal,
        reporter: this.diagnosticsReporterService,
        liveCores,
      }),
    );
  }

  /**
   * Describes every command the program registers, for the generated CLI reference.
   *
   * @remarks
   * Builds the program exactly as a run does, without parsing anything, so the reference can
   * never list a command or option the CLI does not have. The hidden `monitor init --ci` alias and
   * the later-phase stubs are left out.
   *
   * @returns one record per command, parents before their subcommands, in registration order.
   */
  async describeCommands(): Promise<readonly ICliCommandDoc[]> {
    return this.cliCommandDocService.describeCommands(await this.createRegisteredProgram());
  }

  /**
   * Describes the program's global flags, with commander's `-V, --version` and `-h, --help`
   * marked built-in.
   *
   * @returns the flags in registration order.
   */
  async describeGlobalOptions(): Promise<readonly ICliOptionDoc[]> {
    return this.cliCommandDocService.describeGlobalOptions(await this.createRegisteredProgram());
  }

  /**
   * The program with every command registered, never parsed. The pipeline it is registered with is
   * created by the same factory a run uses; registering reads nothing from it.
   */
  private async createRegisteredProgram(): Promise<Command> {
    const stainlexCore = this.createStainlexCore('.');
    const program = this.createProgram(stainlexCore.version, this.diagnosticsReporterService);
    const describedRun: ICommandRun = {
      stainlexCore,
      startDirectory: '',
      commandArguments: [],
      exitCode: ExitCode.success,
      interruptSignal: new AbortController().signal,
      hostProcess: this.hostProcess,
      runCommandLine: () => Promise.reject(new Error('A described program runs no command line.')),
      killLiveCores: () => undefined,
    };
    await this.commandRegistrationService.register(program, describedRun, null);
    return program;
  }

  /**
   * Runs the command, stopping every live pipeline on SIGINT or SIGTERM, killing them all outright
   * on a repeat signal, and always stopping the run's own pipeline on the way out.
   *
   * @param stainlexCore - the run's own pipeline.
   * @param liveCores - every pipeline still running: the run's own and each nested one.
   * @param runCommand - runs the command; the signal it is given is aborted on the first SIGINT
   *   or SIGTERM, which ends a command that runs until stopped (`lint --watch`).
   * @returns the command's exit code, or `130` or `143` when a signal interrupted it.
   */
  private async runStoppingOnSignals(
    stainlexCore: IStainlexCore,
    liveCores: ReadonlySet<IStainlexCore>,
    runCommand: (interruptSignal: AbortSignal) => Promise<ExitCode>,
  ): Promise<ExitCode> {
    const interruptions: ExitCode[] = [];
    const interruptController = new AbortController();
    const handleSignal = (exitCode: ExitCode): void => {
      interruptions.push(exitCode);
      if (interruptions.length === 1) {
        interruptController.abort();
        for (const liveCore of [...liveCores]) {
          void liveCore.stop();
        }
        return;
      }
      this.killEveryCore(liveCores);
      this.hostProcess.exit(exitCode);
    };
    const onInterrupt = (): void => handleSignal(ExitCode.interrupted);
    const onTerminate = (): void => handleSignal(ExitCode.terminated);
    this.hostProcess.on('SIGINT', onInterrupt);
    this.hostProcess.on('SIGTERM', onTerminate);
    try {
      const exitCode = await runCommand(interruptController.signal);
      return interruptions[0] ?? exitCode;
    } finally {
      await stainlexCore.stop();
      this.hostProcess.off('SIGINT', onInterrupt);
      this.hostProcess.off('SIGTERM', onTerminate);
    }
  }

  /**
   * Kills every pipeline in the set at once and synchronously.
   */
  private killEveryCore(liveCores: ReadonlySet<IStainlexCore>): void {
    for (const liveCore of [...liveCores]) {
      liveCore.kill();
    }
  }

  /**
   * Parses the command line and runs the command it names.
   *
   * @param scope - what to parse, with which pipeline and reporter, and the run's live cores.
   */
  private async runProgram(scope: IProgramRunScope): Promise<ExitCode> {
    const { stainlexCore, reporter, liveCores } = scope;
    const program = this.createProgram(stainlexCore.version, reporter);
    const commandRun: ICommandRun = {
      stainlexCore,
      startDirectory: scope.startDirectory,
      commandArguments: scope.argv.slice(2),
      exitCode: ExitCode.success,
      interruptSignal: scope.interruptSignal,
      hostProcess: this.hostProcess,
      runCommandLine: (commandLine) => this.runNestedCommandLine(commandLine, scope),
      killLiveCores: () => this.killEveryCore(liveCores),
    };
    const registrationService = new CommandRegistrationService(reporter, this.exitCodeService);
    try {
      await registrationService.register(program, commandRun, scope.argv);
      await program.parseAsync([...scope.argv]);
    } catch (error) {
      reporter.reportError(error, program.opts<ICliOptions>().debug);
      commandRun.exitCode = this.exitCodeService.resolveErrorExitCode(error);
    }
    return commandRun.exitCode;
  }

  /**
   * Runs a command line in-process (M11 design v2 §2.3): a fresh pipeline from the same factory, a
   * reporter that writes to buffers, and the program parsed exactly as {@link run} parses it.
   *
   * @param commandLine - the arguments, the absolute start directory and the cancel signal.
   * @param outer - the parse whose command asked for the run: its interrupt and its live cores.
   * @returns the exit code and what the run printed.
   * @remarks
   * - The nested pipeline is in `outer.liveCores` while it runs, so a signal reaches it; it is
   *   stopped, then removed, on every way out.
   * - A cancel stops only this pipeline and aborts only this run's interrupt; the run exits `130`.
   *   A call already cancelled when it arrives exits `130` at once, creating no pipeline.
   * - A relative start directory is refused as an internal fault, before any pipeline exists: it
   *   would resolve against `process.cwd()`, which is the launch directory, not the caller's.
   */
  private async runNestedCommandLine(
    commandLine: ICommandLine,
    outer: IProgramRunScope,
  ): Promise<ICommandLineResult> {
    // An abort listener never fires for a signal that is already aborted, so a call cancelled while it was queued
    // would otherwise run in full; it ends here, before any pipeline exists.
    if (commandLine.cancelSignal.aborted) {
      return { exitCode: ExitCode.interrupted, stdout: '', stderr: '' };
    }
    const output = { stdout: '', stderr: '' };
    const reporter = this.diagnosticsReporterService.withOutputStreams({
      writeOut: (text) => {
        output.stdout += text;
      },
      writeErr: (text) => {
        output.stderr += text;
      },
    });
    let nestedCore: IStainlexCore;
    try {
      nestedCore = this.createNestedCore(commandLine);
    } catch (error) {
      reporter.reportError(error, false);
      return { exitCode: this.exitCodeService.resolveErrorExitCode(error), ...output };
    }
    const exitCode = await this.runNestedProgram(commandLine, outer, nestedCore, reporter);
    return { exitCode, ...output };
  }

  /**
   * Creates a nested run's pipeline once its start directory is known to be absolute.
   */
  private createNestedCore(commandLine: ICommandLine): IStainlexCore {
    if (!isAbsolute(commandLine.startDirectory)) {
      throw new Error(
        `A nested command line needs an absolute start directory, not ${commandLine.startDirectory}.`,
      );
    }
    return this.createStainlexCore(commandLine.startDirectory);
  }

  /**
   * Parses a nested command line with its pipeline live, stopping that pipeline alone on a cancel.
   *
   * @returns the command's exit code, or `130` when the run was cancelled.
   */
  private async runNestedProgram(
    commandLine: ICommandLine,
    outer: IProgramRunScope,
    nestedCore: IStainlexCore,
    reporter: DiagnosticsReporterService,
  ): Promise<ExitCode> {
    const { cancelSignal } = commandLine;
    const stopOnCancel = (): void => void nestedCore.stop();
    outer.liveCores.add(nestedCore);
    cancelSignal.addEventListener('abort', stopOnCancel, { once: true });
    try {
      const exitCode = await this.runProgram({
        stainlexCore: nestedCore,
        argv: ['node', 'stainlex', ...commandLine.arguments],
        startDirectory: commandLine.startDirectory,
        interruptSignal: AbortSignal.any([outer.interruptSignal, cancelSignal]),
        reporter,
        liveCores: outer.liveCores,
      });
      return cancelSignal.aborted ? ExitCode.interrupted : exitCode;
    } finally {
      cancelSignal.removeEventListener('abort', stopOnCancel);
      try {
        await nestedCore.stop();
      } finally {
        outer.liveCores.delete(nestedCore);
      }
    }
  }

  /**
   * The program with its global flags.
   *
   * @param version - what `--version` prints.
   * @param reporter - where commander's help, version and usage errors go.
   */
  private createProgram(version: string, reporter: DiagnosticsReporterService): Command {
    return new Command('stainlex')
      .description(
        'Generate SDKs, an MCP server, a CLI and docs from an OpenAPI spec, watch your API, and run a status page.',
      )
      .version(version)
      .addOption(
        new Option(
          '--spec <path>',
          "an OpenAPI spec to read instead of the workspace file's or the openapi.yml or openapi.json in the working directory; repeat it for several specs",
        )
          .argParser((path: string, paths: string[]) => [...paths, path])
          .default([]),
      )
      .option('--allow-remote-refs', 'fetch remote $ref documents over HTTPS', false)
      .option(
        '--config <path>',
        "the config file to read instead of the workspace file's or the stainlex.yml in the working directory",
      )
      .addOption(
        new Option(
          '--format <format>',
          'how results are printed: jsonl is for lint --watch, preview --watch and monitor daemon only, and junit for monitor run only',
        )
          .choices(Object.values(OutputFormat))
          .default(OutputFormat.pretty),
      )
      .addOption(
        new Option(
          '--fail-on <severity>',
          'the lowest diagnostic severity that fails the run with exit 1, or never to not fail on diagnostics',
        )
          .choices(Object.values(FailOnThreshold))
          .default(FailOnThreshold.error),
      )
      .option('--verbose', 'report each discovery step and the resolved editions as notes', false)
      .option(
        '--debug',
        "print the stack trace of an internal error and each diagnostic's detail (owner, phase and evidence)",
        false,
      )
      .exitOverride()
      .configureOutput({
        writeOut: (text) => reporter.writeOut(text),
        writeErr: (text) => reporter.writeErr(text),
      });
  }
}
