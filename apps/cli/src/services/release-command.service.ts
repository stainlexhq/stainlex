import type { IBuildRequest } from '@stainlex/core';
import { DiagnosticJsonService } from '@stainlex/diagnostics';
import type { Command } from 'commander';

import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { ReleaseStatusReporterService } from './release-status-reporter.service.js';

/**
 * Adds `stainlex release` to the program (F38, F42), whose one subcommand is `status`.
 */
export class ReleaseCommandService {
  private readonly releaseStatusReporterService: ReleaseStatusReporterService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr, which the status
   *   reporter prints through.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {
    this.releaseStatusReporterService = new ReleaseStatusReporterService(
      diagnosticsReporterService,
      new DiagnosticJsonService(),
    );
  }

  /**
   * Adds `release status`: prints the next version, the changelog preview and the maturity-ladder
   * position of the repository stainlex was run in, offline, then exits `1` when a finding is at or
   * above `--fail-on`, as `lint` does. A deliberate failure (a missing release file, a missing tag)
   * exits with its own code.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the command calls the pipeline for.
   * @param toBuildRequest - turns the global flags into the pipeline's request.
   */
  register(
    program: Command,
    commandRun: ICommandRun,
    toBuildRequest: (globals: ICliOptions) => IBuildRequest,
  ): void {
    program
      .command('release')
      .summary('Show the release state of this repository.')
      .description(
        'The group for release commands. It has one subcommand, `status`, which reports the release state of the repository you run it in. Running it alone prints its help.',
      )
      .command('status')
      .summary('Print the next version, the changelog preview and the maturity-ladder position.')
      .description(
        'Prints the next version, a changelog preview and the maturity-ladder position of the repository you run it in. It works offline. Use it before you cut a release.',
      )
      .action(async (_options, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const outcome = await commandRun.stainlexCore.releaseStatus(toBuildRequest(globals));
        commandRun.exitCode = this.exitCodeService.resolveReleaseStatusExitCode(outcome);
        this.releaseStatusReporterService.reportReleaseStatus(outcome, globals.format, globals);
      });
  }
}
