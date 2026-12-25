import { type Command, Option } from 'commander';

import { createSkipUnsupportedOption } from '../constants/skip-unsupported-option.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import {
  offlineOptionDescription,
  offlineOptionFlags,
} from '../constants/offline-option.constant.js';
import type { IBuildCommandOptions } from '../interfaces/i-build-command-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { PipelineRunner } from '../interfaces/pipeline-runner.js';

/**
 * Adds `stainlex build` to the program (F42, F37): builds every enabled target, or the ones
 * `--target` names, and with `--integrate` commits each onto the `generated` branch of the clone at
 * its output path instead of replacing that path.
 */
export class BuildCommandRegistrationService {
  /**
   * Adds `build [--target <target>]... [--skip-tests] [--skip-unsupported] [--offline] [--integrate [--push] [--resume]
   * [--config-branch <name>]]`. `--target` is repeatable, as `--spec` is, and is honoured with or
   * without `--integrate` (D110); none builds every enabled target.
   *
   * @param program - the program the command joins.
   * @param commandRun - the run whose pipeline the command calls.
   * @param runPipeline - runs the pipeline and prints the outcome.
   */
  register(program: Command, commandRun: ICommandRun, runPipeline: PipelineRunner): void {
    const { stainlexCore } = commandRun;
    program
      .command('build')
      .summary('Build every enabled target and run its checks.')
      .description(
        'Runs the full pipeline for every enabled target: emit, format, lint and test. Each SDK is written to its output path. Use it to generate the SDKs after you change the spec or the config. With `--integrate`, each SDK is committed onto the `generated` branch of the clone at its `output_path` instead.',
      )
      .addOption(
        new Option(
          '--target <target>',
          'build only this enabled target, and with --integrate integrate only it; repeatable',
        )
          .argParser((target: string, targets: string[]) => [...targets, target])
          .default([], 'every enabled target'),
      )
      .option(
        '--skip-tests',
        "skip the SDK's tests after generation (the type-check still runs)",
        false,
      )
      .addOption(createSkipUnsupportedOption())
      .option(offlineOptionFlags, offlineOptionDescription, false)
      .option(
        '--integrate',
        "build in a scratch directory and commit onto the 'generated' branch of the clone at each target's output_path (which must be a clone of its production_repo)",
        false,
      )
      .option(
        '--push',
        "with --integrate, push 'generated' to origin after each commit, fast-forward only",
        false,
      )
      .option(
        '--resume',
        'with --integrate, resume after the conflict review merges, and fail while it is still open (the next build resumes too)',
        false,
      )
      .option(
        '--config-branch <name>',
        "with --integrate, build config branch <name>: commit onto 'codegen/<name>' and integrate onto 'integrated/<name>', leaving 'generated' and the integrated branch alone",
      )
      .action((options: IBuildCommandOptions, command: Command) => {
        this.assertIntegrateFlags(command, options);
        return runPipeline(command, (request) =>
          stainlexCore.build({
            ...request,
            selectedTargets: options.target.length === 0 ? undefined : options.target,
            isTestStepSkipped: options.skipTests,
            isOffline: options.offline,
            isSkippingUnsupported: options.skipUnsupported,
            isIntegrating: options.integrate,
            isPushing: options.push,
            isResuming: options.resume,
            configBranch: options.configBranch,
          }),
        );
      });
  }

  /**
   * Refuses `build` flags that make no sense together, before anything runs (stainlex's own rules,
   * UNCONFIRMED): `--push`, `--resume` and `--config-branch` belong to `--integrate`, and a config
   * branch build neither pushes nor resumes (569-W: F37 specifies neither for a config branch, and a
   * config branch opens no review to resume, ON-61).
   *
   * @throws CommanderError, a usage error (exit `2`).
   */
  private assertIntegrateFlags(command: Command, options: IBuildCommandOptions): void {
    const isConfigBranch = options.configBranch !== undefined;
    if (!options.integrate && (options.push || options.resume || isConfigBranch)) {
      command.error('error: --push, --resume and --config-branch need --integrate.', {
        exitCode: ExitCode.usage,
        code: 'stainlex.integrateFlag',
      });
    }
    if (isConfigBranch && (options.push || options.resume)) {
      command.error(
        'error: --config-branch builds locally; it takes neither --push nor --resume.',
        {
          exitCode: ExitCode.usage,
          code: 'stainlex.integrateFlag',
        },
      );
    }
  }
}
