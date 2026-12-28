import type { IBuildRequest } from '@stainlex/core';
import type { Command } from 'commander';

import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';

/**
 * Adds `stainlex docs` to the program (M20 task 1555, D226): the dev loop of the docs site.
 */
export class DocsCommandService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps each build to an exit code.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `docs`, which runs until it is interrupted, or until its dev server ends.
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
      .command('docs')
      .summary('Write the docs site, serve it, and write it again on every change.')
      .description(
        'Writes the docs site of `targets.docs`, serves it on this machine with its own Astro dev server, and writes it again after every change to the config or the spec. Your guides and config are never changed. Use it while you write the docs; press Ctrl+C to stop.',
      )
      .action((_options, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        if (globals.format === OutputFormat.json) {
          command.error(
            'error: docs cannot print --format json, as it runs until it is stopped; use --format pretty.',
            { exitCode: ExitCode.usage, code: 'stainlex.watchFormat' },
          );
        }
        return this.serve(commandRun, toBuildRequest(globals), globals);
      });
  }

  /**
   * Serves the site until SIGINT, SIGTERM, or the terminal closes.
   *
   * @remarks
   * Only this command listens for SIGHUP, which a closed terminal sends: Node would end at once and leave
   * the dev server running. The other commands leave it alone, so `nohup` keeps working for them.
   */
  private async serve(
    commandRun: ICommandRun,
    request: IBuildRequest,
    globals: ICliOptions,
  ): Promise<void> {
    const { stainlexCore, hostProcess, interruptSignal } = commandRun;
    const terminalClosed = new AbortController();
    const onHangup = (): void => {
      commandRun.exitCode = ExitCode.terminated;
      terminalClosed.abort();
    };
    hostProcess.on('SIGHUP', onHangup);
    try {
      await stainlexCore.serveDocs(
        request,
        {
          onBuild: (outcome) => {
            const exitCode = this.exitCodeService.resolveOutcomeExitCode(outcome);
            this.diagnosticsReporterService.reportOutcome(
              outcome,
              globals.format,
              exitCode,
              globals,
            );
            if (outcome.writtenTargets.length === 0) {
              this.diagnosticsReporterService.writeErr(
                'The docs site was not written. Fix the errors above and save: stainlex builds it again.\n',
              );
            }
          },
          onFault: (error) => {
            this.diagnosticsReporterService.reportError(error, globals.debug);
          },
          onServerOutput: (text) => {
            this.diagnosticsReporterService.writeOut(text);
          },
        },
        AbortSignal.any([interruptSignal, terminalClosed.signal]),
      );
    } finally {
      hostProcess.off('SIGHUP', onHangup);
    }
  }
}
