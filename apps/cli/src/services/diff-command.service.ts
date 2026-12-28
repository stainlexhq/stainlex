import { resolve } from 'node:path';

import type { IBuildRequest } from '@stainlex/core';
import type { Command } from 'commander';

import {
  offlineOptionDescription,
  offlineOptionFlags,
} from '../constants/offline-option.constant.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IDiffCommandOptions } from '../interfaces/i-diff-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';

/**
 * Adds `stainlex diff` to the program (F41, F42), calling the pipeline and recording its exit code
 * on the run.
 */
export class DiffCommandService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `diff <base> [head] [--breaking] [--sdk-repo <dir>] [--offline]`: builds both revisions of the
   * repository holding the spec and config into scratch directories (`head` defaults to the working
   * tree), prints the surface and SDK-model changes and, with `--breaking`, the breaks and the
   * baseline compile check, then records its exit code.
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
      .command('diff')
      .summary('Diff the SDK public surface between two revisions of the spec and config.')
      .description(
        "Builds two revisions of the repository that holds the spec and the config, and prints what changed in the SDK's public surface and in the SDK model. `head` defaults to the working tree. Use `--breaking` to turn breaking changes into diagnostics and to compile the baseline tests against the new output.",
      )
      .argument('<base>', 'the revision built as the baseline')
      .argument('[head]', 'the revision built as the new side (default: the working tree)')
      .option(
        '--breaking',
        'raise Breaking/* diagnostics and run the baseline compile check',
        false,
      )
      .option(
        '--sdk-repo <dir>',
        "the SDK repository whose baseline tests the compile check uses (default: the base build's own tests)",
      )
      .option(offlineOptionFlags, offlineOptionDescription, false)
      .action(
        async (
          base: string,
          head: string | undefined,
          options: IDiffCommandOptions,
          command: Command,
        ) => {
          const globals = command.optsWithGlobals<ICliOptions>();
          const {
            startDirectory,
            configOverride,
            specOverrides,
            isVerbose,
            allowRemoteRefs,
            failOn,
          } = toBuildRequest(globals);
          const outcome = await commandRun.stainlexCore.diff({
            startDirectory,
            configOverride,
            specOverrides,
            isVerbose,
            allowRemoteRefs,
            failOn,
            base,
            head: head ?? null,
            isBreaking: options.breaking,
            sdkRepository:
              options.sdkRepo === undefined ? null : resolve(startDirectory, options.sdkRepo),
            isOffline: options.offline,
          });
          commandRun.exitCode = this.exitCodeService.resolveDiffExitCode(outcome);
          this.diagnosticsReporterService.reportDiff(outcome, globals.format, globals);
        },
      );
  }
}
