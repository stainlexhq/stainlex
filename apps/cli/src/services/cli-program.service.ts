import type { IStainlexCore } from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';
import { Command, Option } from 'commander';

import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliCommandDoc } from '../interfaces/i-cli-command-doc.js';
import type { ICliOptionDoc } from '../interfaces/i-cli-option-doc.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IHostProcess } from '../interfaces/i-host-process.js';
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
 */
export class CliProgramService {
  private readonly commandRegistrationService: CommandRegistrationService;
  private readonly cliCommandDocService = new CliCommandDocService();

  /**
   * @param createStainlexCore - creates the pipeline; called once per run.
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps outcomes and errors to exit codes.
   * @param hostProcess - where SIGINT and SIGTERM arrive and how to exit: the Node process in
   *   production.
   */
  constructor(
    private readonly createStainlexCore: () => IStainlexCore,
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
      stainlexCore = this.createStainlexCore();
    } catch (error) {
      // No program exists yet to parse `--debug`, so the raw arguments are read for it.
      this.diagnosticsReporterService.reportError(error, argv.includes('--debug'));
      return this.exitCodeService.resolveErrorExitCode(error);
    }
    return this.runStoppingOnSignals(stainlexCore, (interruptSignal) =>
      this.runProgram(stainlexCore, argv, startDirectory, interruptSignal),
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
  describeCommands(): readonly ICliCommandDoc[] {
    return this.cliCommandDocService.describeCommands(this.createRegisteredProgram());
  }

  /**
   * Describes the program's global flags, with commander's `-V, --version` and `-h, --help`
   * marked built-in.
   *
   * @returns the flags in registration order.
   */
  describeGlobalOptions(): readonly ICliOptionDoc[] {
    return this.cliCommandDocService.describeGlobalOptions(this.createRegisteredProgram());
  }

  /**
   * The program with every command registered, never parsed. The pipeline it is registered with is
   * created by the same factory a run uses; registering reads nothing from it.
   */
  private createRegisteredProgram(): Command {
    const stainlexCore = this.createStainlexCore();
    const program = this.createProgram(stainlexCore.version);
    this.commandRegistrationService.register(program, {
      stainlexCore,
      startDirectory: '',
      exitCode: ExitCode.success,
      interruptSignal: new AbortController().signal,
    });
    return program;
  }

  /**
   * Runs the command, stopping the pipeline on SIGINT or SIGTERM, killing it outright on a repeat
   * signal, and always stopping it on the way out.
   *
   * @param runCommand - runs the command; the signal it is given is aborted on the first SIGINT
   *   or SIGTERM, which ends a command that runs until stopped (`lint --watch`).
   * @returns the command's exit code, or `130` or `143` when a signal interrupted it.
   */
  private async runStoppingOnSignals(
    stainlexCore: IStainlexCore,
    runCommand: (interruptSignal: AbortSignal) => Promise<ExitCode>,
  ): Promise<ExitCode> {
    const interruptions: ExitCode[] = [];
    const interruptController = new AbortController();
    const handleSignal = (exitCode: ExitCode): void => {
      interruptions.push(exitCode);
      if (interruptions.length === 1) {
        interruptController.abort();
        void stainlexCore.stop();
        return;
      }
      stainlexCore.kill();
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
   * Parses the command line and runs the command it names.
   */
  private async runProgram(
    stainlexCore: IStainlexCore,
    argv: readonly string[],
    startDirectory: string,
    interruptSignal: AbortSignal,
  ): Promise<ExitCode> {
    const program = this.createProgram(stainlexCore.version);
    const commandRun: ICommandRun = {
      stainlexCore,
      startDirectory,
      exitCode: ExitCode.success,
      interruptSignal,
    };
    this.commandRegistrationService.register(program, commandRun);
    try {
      await program.parseAsync([...argv]);
    } catch (error) {
      this.diagnosticsReporterService.reportError(error, program.opts<ICliOptions>().debug);
      commandRun.exitCode = this.exitCodeService.resolveErrorExitCode(error);
    }
    return commandRun.exitCode;
  }

  /**
   * The program with its global flags.
   *
   * @param version - what `--version` prints.
   */
  private createProgram(version: string): Command {
    return new Command('stainlex')
      .description('Generate SDKs from an OpenAPI spec and an unchanged stainless.yml.')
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
        "the config file to read instead of the workspace file's or the stainlex.yml or stainless.yml in the working directory",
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
      .hook('preAction', (_program, actionCommand) => {
        this.diagnosticsReporterService.isDetailShown =
          actionCommand.optsWithGlobals<ICliOptions>().debug;
      })
      .exitOverride()
      .configureOutput({
        writeOut: (text) => this.diagnosticsReporterService.writeOut(text),
        writeErr: (text) => this.diagnosticsReporterService.writeErr(text),
      });
  }
}
