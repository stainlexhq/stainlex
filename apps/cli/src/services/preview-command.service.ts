import type { IBuildRequest, IPreviewRequest } from '@stainlex/core';
import type { Command } from 'commander';

import { createSkipUnsupportedOption } from '../constants/skip-unsupported-option.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IPreviewCommandOptions } from '../interfaces/i-preview-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { PreviewReporterService } from './preview-reporter.service.js';

/**
 * Adds `stainlex preview` to the program (F40, F42), calling the pipeline and recording its exit
 * code on the run.
 */
export class PreviewCommandService {
  private readonly previewReporterService: PreviewReporterService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {
    this.previewReporterService = new PreviewReporterService(diagnosticsReporterService);
  }

  /**
   * Adds `preview [--base <rev>] [--watch] [--skip-unsupported]`: builds the base and the working tree, offline, and
   * prints the diagnostics the change introduced and fixed, the SDK diff and the breaking changes,
   * then exits `1` when the diff fails or an introduced finding is at or above `--fail-on`. With
   * `--watch` it previews again after every settled change to the config and spec files, until the
   * first SIGINT or SIGTERM, whose exit code (`130`, `143`) the run then ends with.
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
      .command('preview')
      .summary(
        'Show what the working tree changes against a base: diagnostics delta, SDK diff and breaking changes.',
      )
      .description(
        'Builds the base revision and the working tree offline, and shows the diagnostics your change introduced and fixed, the SDK diff and the breaking changes. Use it before you open a pull request.',
      )
      .option(
        '--base <rev>',
        "the revision built as the baseline (default: the merge base of HEAD and the config's publish.release.branch, else origin/HEAD)",
      )
      .option(
        '--watch',
        'preview again after every change to the config and spec files (not $ref files or custom code)',
        false,
      )
      .addOption(createSkipUnsupportedOption())
      .action(async (options: IPreviewCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const request: IPreviewRequest = {
          ...toBuildRequest(globals),
          base: options.base ?? null,
          isSkippingUnsupported: options.skipUnsupported,
        };
        if (options.watch) {
          await this.runWatch(commandRun, command, request, globals);
          return;
        }
        const outcome = await commandRun.stainlexCore.preview(request);
        commandRun.exitCode = this.exitCodeService.resolvePreviewExitCode(outcome);
        this.previewReporterService.reportPreview(outcome, globals.format, globals);
      });
  }

  /**
   * Runs `preview --watch`: prints each run's report and each fault until the run is interrupted.
   *
   * @throws CommanderError, a usage error (exit `2`), under `--format json`: one JSON document
   *   cannot hold several runs, so the stream format is `jsonl`.
   */
  private async runWatch(
    commandRun: ICommandRun,
    command: Command,
    request: IPreviewRequest,
    globals: ICliOptions,
  ): Promise<void> {
    if (globals.format === OutputFormat.json) {
      command.error(
        'error: preview --watch cannot print --format json, one document for several runs; use --format jsonl.',
        { exitCode: ExitCode.usage, code: 'stainlex.watchFormat' },
      );
    }
    await commandRun.stainlexCore.watchPreview(
      request,
      (outcome) => this.previewReporterService.reportPreview(outcome, globals.format, globals),
      (error) => this.diagnosticsReporterService.reportError(error, globals.debug),
      commandRun.interruptSignal,
    );
  }
}
