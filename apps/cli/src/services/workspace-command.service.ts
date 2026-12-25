import type { ITargetOutputPath } from '@stainlex/config';
import type { IBuildRequest } from '@stainlex/core';
import { type Command, InvalidArgumentError, Option } from 'commander';

import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IWorkspaceInitCommandOptions } from '../interfaces/i-workspace-init-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Adds `stainlex workspace init` and `workspace status` to the program (F42): writes the workspace
 * file, or prints the workspace a run here would use.
 */
export class WorkspaceCommandService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `workspace init` and `workspace status`. `--spec` and `--config` are the global flags.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the commands call the pipeline for.
   * @param toBuildRequest - turns the global flags into the pipeline's request.
   */
  register(
    program: Command,
    commandRun: ICommandRun,
    toBuildRequest: (globals: ICliOptions) => IBuildRequest,
  ): void {
    const workspace = program
      .command('workspace')
      .summary('Create or show the workspace file.')
      .description(
        'The group for the workspace file, `.stainlex/workspace.json`. `init` writes it and `status` shows what a run in this directory would use. Running it alone prints its help.',
      );
    workspace
      .command('init')
      .summary('Write .stainlex/workspace.json in the current directory; never overwrites.')
      .description(
        'Writes `.stainlex/workspace.json` in the current directory. It never overwrites an existing file. Use it to pin the spec, the config and the output path of each target.',
      )
      .addOption(
        new Option('--output-path <target=dir>', "a target's output directory; repeatable")
          .argParser((value: string, previous: ITargetOutputPath[]) =>
            this.parseOutputPath(value, previous),
          )
          .default([]),
      )
      .action((options: IWorkspaceInitCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const written = commandRun.stainlexCore.initWorkspace({
          directory: commandRun.startDirectory,
          specPaths: globals.spec,
          configPath: globals.config ?? null,
          targetOutputPaths: options.outputPath,
        });
        this.diagnosticsReporterService.reportWorkspace(
          { workspace: written, rootDirectory: commandRun.startDirectory, diagnostics: [] },
          globals.format,
          true,
          globals,
        );
      });
    workspace
      .command('status')
      .summary('Print the workspace a run here would use.')
      .description(
        'Prints the workspace a run in this directory would use: the workspace file, the config, the specs, the targets and the pinned generator version. Use it to check what stainlex picks up before you build.',
      )
      .action((_options, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const discovered = commandRun.stainlexCore.describeWorkspace(toBuildRequest(globals));
        this.diagnosticsReporterService.reportWorkspace(discovered, globals.format, false, globals);
      });
  }

  /**
   * Parses one `--output-path <target>=<dir>`.
   *
   * @param value - the flag's value.
   * @param previous - the entries parsed so far.
   * @returns them with this one appended.
   * @throws InvalidArgumentError, a usage error (exit `2`), when the value has no target or no
   *   directory, or names a target already given.
   */
  private parseOutputPath(value: string, previous: ITargetOutputPath[]): ITargetOutputPath[] {
    const separatorIndex = value.indexOf('=');
    const target = value.slice(0, separatorIndex);
    const outputPath = value.slice(separatorIndex + 1);
    if (separatorIndex <= 0 || outputPath === '') {
      throw new InvalidArgumentError('Expected <target>=<dir>, for example typescript=sdks/ts.');
    }
    if (previous.some((entry) => entry.target === target)) {
      throw new InvalidArgumentError(`The target ${target} is given more than once.`);
    }
    return [...previous, { target, outputPath }];
  }
}
