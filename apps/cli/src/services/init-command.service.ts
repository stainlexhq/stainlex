import type { IBuildRequest } from '@stainlex/core';
import { type Command, Option } from 'commander';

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
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `init [--org <name>] [--target <target>]...`: writes `stainlex.yml` and the workspace file
   * with an `output_path` per enabled target, or `stainlex.init.yml` beside an existing config, then
   * prints the diagnostic pass over it. `--target` is repeatable, as `build --target` is (H-23); none
   * enables TypeScript only.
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
      .summary('Write a first config guessed from the spec, never over a file, and lint it.')
      .description(
        'Guesses a first config from your OpenAPI spec and writes `stainlex.yml` and `.stainlex/workspace.json`, then lints the result. Use it to start a project. It never overwrites a file: a second run writes `stainlex.init.yml` beside the first and prints the difference.',
      )
      .option(
        '--org <name>',
        "the name organization.name and the read_env prefix take (default: the spec's title)",
      )
      .addOption(
        new Option('--target <target>', 'a target to enable, with its output_path; repeatable')
          .argParser((target: string, targets: string[]) => [...targets, target])
          .default([], 'typescript'),
      )
      .action(async (options: IInitCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        if (globals.config !== undefined) {
          command.error(
            'error: init writes a config and does not read one, so it takes no --config; name the spec with --spec.',
            { exitCode: ExitCode.usage, code: 'stainlex.initConfigFlag' },
          );
        }
        const outcome = await commandRun.stainlexCore.init({
          ...toBuildRequest(globals),
          org: options.org ?? null,
          targets: options.target,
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
}
