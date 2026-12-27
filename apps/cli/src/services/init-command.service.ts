import type { StainlessFileScanService } from '@stainlex/config';
import { type IBuildRequest, ImportSource } from '@stainlex/core';
import type { Command } from 'commander';

import {
  createConfigTargetOption,
  createImportAllowDirtyOption,
  createImportApiOption,
  createImportFromOption,
  createOrganizationOption,
} from '../constants/import-options.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IInitCommandOptions } from '../interfaces/i-init-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';

/**
 * Adds `stainlex init` to the program (F9, F42), calling the pipeline and recording its exit code
 * on the run.
 */
export class InitCommandService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps the outcome to an exit code.
   * @param stainlessFileScanService - tells whether `--config` names a Stainless config to import.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
    private readonly stainlessFileScanService: StainlessFileScanService,
  ) {}

  /**
   * Adds `init [--from <source>] [--api <name>] [--allow-dirty] [--org <name>] [--target <target>]...`:
   * imports a detected Stainless, Fern, Speakeasy or Mintlify project (M19 design §3.1), else writes
   * `stainlex.yml` and the workspace file with an `output_path` per enabled target, then prints the
   * diagnostic pass over it; a project already set up is left as it is (R40). `--target` is
   * repeatable, as `build --target` is (H-23); none enables TypeScript only.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the command calls the pipeline for and records its exit code on.
   * @param toBuildRequest - turns the global flags into the pipeline's request.
   */
  register(
    program: Command,
    commandRun: ICommandRun,
    toBuildRequest: (globals: ICliOptions) => IBuildRequest,
  ): void {
    program
      .command('init')
      .summary(
        'Set stainlex up here: import an existing Stainless, Fern, Speakeasy or Mintlify project, or guess a config from the spec.',
      )
      .description(
        "Sets stainlex up in the working directory. Use it to start a project, or to finish moving one to stainlex. When it finds a Stainless, Fern, Speakeasy or Mintlify project it imports it into `stainlex.yml`; otherwise it guesses a first config from your OpenAPI spec. To import a Stainless config of another folder, name it with `--config`. It then lints the result. **An import moves and removes files:** a Stainless project's files are renamed with `git mv`. It runs only when git can restore every file it changes, so commit first, and it prints the commands that undo it. It never commits, and it never overwrites a config: when the project is already set up, it changes nothing and says so. To see an import before it happens, run `stainlex migrate`.",
      )
      .addOption(createOrganizationOption())
      .addOption(createConfigTargetOption())
      .addOption(createImportFromOption())
      .addOption(createImportApiOption())
      .addOption(createImportAllowDirtyOption())
      .action(async (options: IInitCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        this.assertConfigFlagNamesStainless(globals.config, options.from, command);
        const outcome = await commandRun.stainlexCore.init({
          ...toBuildRequest(globals),
          org: options.org ?? null,
          targets: options.target,
          from: options.from ?? null,
          apiName: options.api ?? null,
          isDirtyAllowed: options.allowDirty,
        });
        commandRun.exitCode = this.exitCodeService.resolveOutcomeExitCode(outcome);
        this.diagnosticsReporterService.reportInit(
          outcome,
          globals.format,
          commandRun.exitCode,
          globals,
        );
      });
  }

  /**
   * Refuses a `--config` that `init` cannot use. It writes `stainlex.yml` and never reads one, so the
   * flag can only name the Stainless config to import, and then the source is Stainless.
   *
   * @param config - the `--config` value, when given.
   * @param from - the `--from` value, when given.
   * @param command - the command, which reports the error and exits `2`.
   */
  private assertConfigFlagNamesStainless(
    config: string | undefined,
    from: ImportSource | undefined,
    command: Command,
  ): void {
    if (config === undefined) {
      return;
    }
    const usageError = { exitCode: ExitCode.usage, code: 'stainlex.initConfigFlag' };
    if (!this.stainlessFileScanService.isStainlessConfigName(config)) {
      command.error(
        'error: init writes a config and does not read one, so --config can only name the Stainless config to import; name the spec with --spec.',
        usageError,
      );
    }
    if (from !== undefined && from !== ImportSource.stainless) {
      command.error(
        `error: --config names a Stainless config, and --from ${from} another kind of project; pass one of them.`,
        usageError,
      );
    }
  }
}
