import { StainlessFileScanService } from '@stainlex/config';
import type { IBuildOutcome, IBuildRequest } from '@stainlex/core';
import type { Command } from 'commander';

import { laterPhaseCommands } from '../constants/later-phase-commands.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { CommandNotYetAvailableException } from '../exceptions/command-not-yet-available.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { ILintCommandOptions } from '../interfaces/i-lint-command-options.js';
import type { IPreviewCommandOptions } from '../interfaces/i-preview-command-options.js';
import type { ISchemaCommandOptions } from '../interfaces/i-schema-command-options.js';
import { resultSchema } from '../schemas/result.schema.js';
import { AdoptCommandService } from './adopt-command.service.js';
import { ConformanceCommandService } from './conformance-command.service.js';
import { DiffCommandService } from './diff-command.service.js';
import { DocsCommandService } from './docs-command.service.js';
import { ExplainCommandService } from './explain-command.service.js';
import { InitCommandService } from './init-command.service.js';
import { BuildCommandRegistrationService } from './build-command-registration.service.js';
import { McpCommandService } from './mcp-command.service.js';
import { MigrateCommandService } from './migrate-command.service.js';
import { MonitorCommandService } from './monitor-command.service.js';
import { PostmanCommandService } from './postman-command.service.js';
import { PreviewCommandService } from './preview-command.service.js';
import { ReleaseCommandService } from './release-command.service.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { WorkspaceCommandService } from './workspace-command.service.js';

/**
 * Adds F42's commands to the `stainlex` program, each calling the pipeline and recording its exit
 * code on the run.
 *
 * @remarks
 * - `build` and `lint` run the pipeline and print the outcome (`build --skip-tests` skips each
 *   SDK's test step only; `build --integrate [--push]` commits onto the clone's `generated` branch instead); `lint --fix` applies F4's config patches first;
 *   `lint --watch` prints one outcome per run until interrupted; `spec --transformed` prints the spec after `openapi.transforms`;
 *   `schema` prints the config schema and `schema --result` the `--format json` result schema;
 *   `explain <subject>` explains a diagnostic code or a config key; `mcp` serves the other commands as MCP tools;
 *   `workspace init` writes the workspace file and `workspace status` prints the discovered
 *   workspace; `init [--org <name>]` writes a first config from the spec, never over a file, and
 *   lints it; `conformance --target <t> [--scenario <pattern>]...` runs the conformance
 *   scenarios (MB-14); `adopt <repo>` detects a Stainless repo's layout (F46 step 0); `release status` prints the next
 *   version, the changelog preview and the maturity-ladder position (F38); `preview [--base <rev>] [--watch]` prints the diagnostics delta, the SDK diff and the breaking changes of the working tree against a base (F40). Every other F42 command answers "lands in phase N".
 * - The working commands come first, so help lists them before the later-phase ones.
 * - Every command reads the global flags through `optsWithGlobals`, so they may come before or
 *   after it.
 */
export class CommandRegistrationService {
  private readonly buildCommandRegistrationService = new BuildCommandRegistrationService();

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps outcomes to exit codes.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds every F42 command to the program.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the commands call the pipeline for and record their exit code on.
   * @param commandLine - the arguments about to be parsed, which decide whether the subcommands of `status` are loaded;
   *   `null` adds every command, for a program that is described.
   */
  async register(
    program: Command,
    commandRun: ICommandRun,
    commandLine: readonly string[] | null,
  ): Promise<void> {
    program.hook('preAction', (_program, actionCommand) => {
      this.refuseJsonl(actionCommand);
      this.refuseJunit(actionCommand);
    });
    this.buildCommandRegistrationService.register(program, commandRun, (command, runCommand) =>
      this.runPipeline(commandRun, command, runCommand),
    );
    program
      .command('lint')
      .summary('Load the config and spec and print diagnostics only.')
      .description(
        'Loads the config and the spec, runs the diagnostic pass and prints the diagnostics. It generates nothing. Use it while you edit the config, and in CI to fail a change that adds findings.',
      )
      .option('--watch', 'lint again after every change to the files the last run read', false)
      .option(
        '--fix',
        'apply the machine-applicable patches to the config file (never a spec file), then lint again',
        false,
      )
      .action((options: ILintCommandOptions, command: Command) =>
        this.runLint(commandRun, command, options),
      );
    this.addSchemaAndSpecCommands(program, commandRun);
    new ExplainCommandService(this.diagnosticsReporterService).register(program, commandRun);
    new InitCommandService(
      this.diagnosticsReporterService,
      this.exitCodeService,
      new StainlessFileScanService(),
    ).register(program, commandRun, (globals) =>
      this.toBuildRequest(globals, commandRun.startDirectory),
    );
    this.addServiceCommands(program, commandRun);
    new ConformanceCommandService(this.diagnosticsReporterService, this.exitCodeService).register(
      program,
      commandRun,
    );
    new WorkspaceCommandService(this.diagnosticsReporterService).register(
      program,
      commandRun,
      (globals) => this.toBuildRequest(globals, commandRun.startDirectory),
    );
    new MonitorCommandService(this.diagnosticsReporterService, this.exitCodeService).register(
      program,
      commandRun,
    );
    new PostmanCommandService(this.diagnosticsReporterService, this.exitCodeService).register(
      program,
      commandRun,
    );
    await this.addStatusCommands(program, commandRun, commandLine);
    new McpCommandService(this.diagnosticsReporterService).register(program, commandRun);
    this.addLaterPhaseCommands(program);
  }

  /**
   * Adds the `status` group, and its subcommands when the command line can reach them.
   *
   * @remarks
   * Without its subcommands the group is only a line in `stainlex --help`. A command line reaches them by naming
   * `status`, or by starting `mcp`, which serves every command. The word may also be the value of an option; then they are
   * loaded for nothing.
   */
  private async addStatusCommands(
    program: Command,
    commandRun: ICommandRun,
    commandLine: readonly string[] | null,
  ): Promise<void> {
    const status = program
      .command('status')
      .summary('Run a status page on your own host.')
      .description(
        'Run a status page on your own host. The page is plain files in a store that readers open directly, so it stays up when your product is down.',
      );
    if (commandLine?.some((word) => word === 'status' || word === 'mcp') ?? true) {
      const { StatusCommandService } = await import('./status-command.service.js');
      new StatusCommandService(this.diagnosticsReporterService, this.exitCodeService).register(
        status,
        commandRun,
      );
    }
  }

  /**
   * Adds `schema [--result]` (the bundled config schema, or the `--format json` result schema) and
   * `spec --transformed` (the spec after the config's `openapi.transforms`).
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the commands call the core for.
   */
  private addSchemaAndSpecCommands(program: Command, commandRun: ICommandRun): void {
    const { stainlexCore } = commandRun;
    program
      .command('schema')
      .summary('Print the bundled config JSON schema.')
      .description(
        'Prints the bundled JSON schema of the config file. With `--result` it prints the schema of the documents that `--format json` produces. Use it to validate a config in an editor or a script.',
      )
      .option('--result', 'print the --format json result schema instead', false)
      .action((options: ISchemaCommandOptions) => {
        this.diagnosticsReporterService.reportSchema(
          options.result ? resultSchema : stainlexCore.configSchema,
        );
      });
    program
      .command('spec')
      .summary('Print the spec after openapi.transforms.')
      .description(
        'Prints the OpenAPI spec after the `openapi.transforms` of the config have run. The output is YAML by default and JSON under `--format json`. Use it to see the spec the generator really reads.',
      )
      .requiredOption(
        '--transformed',
        "print the spec after the config's openapi.transforms have run",
      )
      .action((_options, command: Command) => this.runSpecTransform(commandRun, command));
  }

  /**
   * Refuses `--format jsonl` off `lint --watch`, `preview --watch` and `monitor daemon`.
   *
   * @throws CommanderError, a usage error (exit `2`).
   */
  private refuseJsonl(actionCommand: Command): void {
    const isWatchingLint =
      actionCommand.name() === 'lint' && actionCommand.opts<ILintCommandOptions>().watch;
    const isWatchingPreview =
      actionCommand.name() === 'preview' && actionCommand.opts<IPreviewCommandOptions>().watch;
    const isMonitorDaemon =
      actionCommand.name() === 'daemon' && this.isMonitorCommand(actionCommand);
    if (
      actionCommand.optsWithGlobals<ICliOptions>().format === OutputFormat.jsonl &&
      !isWatchingLint &&
      !isWatchingPreview &&
      !isMonitorDaemon
    ) {
      actionCommand.error(
        'error: --format jsonl is for lint --watch, preview --watch and monitor daemon only.',
        {
          exitCode: ExitCode.usage,
          code: 'stainlex.jsonlFormat',
        },
      );
    }
  }

  /**
   * Refuses `--format junit` off `monitor run` (F48, design §3.4).
   *
   * @throws CommanderError, a usage error (exit `2`).
   */
  private refuseJunit(actionCommand: Command): void {
    const isMonitorRun = actionCommand.name() === 'run' && this.isMonitorCommand(actionCommand);
    if (
      actionCommand.optsWithGlobals<ICliOptions>().format === OutputFormat.junit &&
      !isMonitorRun
    ) {
      actionCommand.error('error: --format junit is for monitor run only.', {
        exitCode: ExitCode.usage,
        code: 'stainlex.junitFormat',
      });
    }
  }

  /**
   * Whether a command is a subcommand of `monitor`.
   */
  private isMonitorCommand(command: Command): boolean {
    return command.parent?.name() === 'monitor';
  }

  /**
   * Adds `diff` (F41, F42), `preview` (F40, F42), `migrate` and `adopt` (F46, F42) and
   * `release status` (F38, F42), which `DiffCommandService`, `PreviewCommandService`,
   * `MigrateCommandService`, `AdoptCommandService` and `ReleaseCommandService` register.
   */
  private addServiceCommands(program: Command, commandRun: ICommandRun): void {
    const toBuildRequest = (globals: ICliOptions): IBuildRequest =>
      this.toBuildRequest(globals, commandRun.startDirectory);
    [
      new DiffCommandService(this.diagnosticsReporterService, this.exitCodeService),
      new MigrateCommandService(this.diagnosticsReporterService, this.exitCodeService),
      new PreviewCommandService(this.diagnosticsReporterService, this.exitCodeService),
      new DocsCommandService(this.diagnosticsReporterService, this.exitCodeService),
    ].forEach((commandService) => {
      commandService.register(program, commandRun, toBuildRequest);
    });
    new AdoptCommandService(this.diagnosticsReporterService).register(program, commandRun);
    new ReleaseCommandService(this.diagnosticsReporterService, this.exitCodeService).register(
      program,
      commandRun,
      toBuildRequest,
    );
  }

  /**
   * Runs `lint`, `lint --fix`, `lint --watch` or `lint --watch --fix`. `--fix` applies F4's config
   * patches (never to a spec file) and reports the re-lint; with `--watch` every run does, and
   * `--format jsonl` prints each run's re-lint as usual.
   */
  private runLint(
    commandRun: ICommandRun,
    command: Command,
    options: ILintCommandOptions,
  ): Promise<void> {
    const { stainlexCore } = commandRun;
    if (options.watch) {
      return this.runLintWatch(commandRun, command, options.fix);
    }
    return this.runPipeline(commandRun, command, (request) =>
      options.fix ? stainlexCore.fixLint(request) : stainlexCore.lint(request),
    );
  }

  /**
   * Runs `lint --watch`: prints each run's outcome and each fault until the first SIGINT or
   * SIGTERM, whose exit code (`130`, `143`) the run then ends with.
   *
   * @param isFixing - `--fix`: every run fixes the config and reports the re-lint.
   * @throws CommanderError, a usage error (exit `2`), under `--format json`: one JSON document
   *   cannot hold several runs, so the stream format is `jsonl`.
   */
  private async runLintWatch(
    commandRun: ICommandRun,
    command: Command,
    isFixing: boolean,
  ): Promise<void> {
    const options = command.optsWithGlobals<ICliOptions>();
    if (options.format === OutputFormat.json) {
      command.error(
        'error: lint --watch cannot print --format json, one document for several runs; use --format jsonl.',
        { exitCode: ExitCode.usage, code: 'stainlex.watchFormat' },
      );
    }
    const { stainlexCore } = commandRun;
    const watch = isFixing
      ? stainlexCore.watchFixLint.bind(stainlexCore)
      : stainlexCore.watchLint.bind(stainlexCore);
    await watch(
      this.toBuildRequest(options, commandRun.startDirectory),
      (outcome) => {
        const exitCode = this.exitCodeService.resolveOutcomeExitCode(outcome);
        this.diagnosticsReporterService.reportOutcome(outcome, options.format, exitCode, options);
      },
      (error) => this.diagnosticsReporterService.reportError(error, options.debug),
      commandRun.interruptSignal,
    );
  }

  /**
   * Runs `build` or `lint`, prints the outcome and records its exit code.
   */
  private async runPipeline(
    commandRun: ICommandRun,
    command: Command,
    runCommand: (request: IBuildRequest) => Promise<IBuildOutcome>,
  ): Promise<void> {
    const options = command.optsWithGlobals<ICliOptions>();
    const outcome = await runCommand(this.toBuildRequest(options, commandRun.startDirectory));
    commandRun.exitCode = this.exitCodeService.resolveOutcomeExitCode(outcome);
    this.diagnosticsReporterService.reportOutcome(
      outcome,
      options.format,
      commandRun.exitCode,
      options,
    );
  }

  /**
   * Runs `spec --transformed`, prints the document and the diagnostics, and exits `1` when the run
   * failed at `--fail-on` or produced no document.
   */
  private async runSpecTransform(commandRun: ICommandRun, command: Command): Promise<void> {
    const options = command.optsWithGlobals<ICliOptions>();
    const outcome = await commandRun.stainlexCore.transformSpec(
      this.toBuildRequest(options, commandRun.startDirectory),
    );
    this.diagnosticsReporterService.reportSpecOutcome(outcome, options.format, options);
    commandRun.exitCode = outcome.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * Adds every F42 command whose feature has not landed; each one fails with "lands in phase N".
   */
  private addLaterPhaseCommands(program: Command): void {
    for (const laterPhaseCommand of laterPhaseCommands) {
      program
        .command(laterPhaseCommand.name)
        .description(`lands in phase ${laterPhaseCommand.phase} (${laterPhaseCommand.feature})`)
        .allowUnknownOption()
        .allowExcessArguments()
        .action(() => {
          throw new CommandNotYetAvailableException(laterPhaseCommand);
        });
    }
  }

  /**
   * Turns the parsed flags into the pipeline's request.
   */
  private toBuildRequest(options: ICliOptions, startDirectory: string): IBuildRequest {
    return {
      startDirectory,
      configOverride: options.config ?? null,
      specOverrides: options.spec,
      isVerbose: options.verbose,
      allowRemoteRefs: options.allowRemoteRefs,
      failOn: options.failOn,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    };
  }
}
