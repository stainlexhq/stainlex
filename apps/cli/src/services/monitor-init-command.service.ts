import { MonitorRunnerTarget } from '@stainlex/monitor';
import { type Command, Option } from 'commander';

import { monitorDefaultCheckDirectory } from '../constants/monitor-command-defaults.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorInitCommandOptions } from '../interfaces/i-monitor-init-command-options.js';
import type { ExitCodeService } from './exit-code.service.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/**
 * Adds `stainlex monitor init` to the `monitor` group (F48, design §3.4, appendix §G).
 */
export class MonitorInitCommandService {
  /**
   * @param monitorReporterService - prints what was written.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly monitorReporterService: MonitorReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `init --target <target> [--dir <dir>] [--output <path>]`, with `--ci` as an alias of `--target`: writes the
   * target's deploy files (the scheduled CI workflow, or a serverless runner's files), never over a file.
   *
   * @remarks
   * `--target` is checked by hand, as `adopt` checks `--frozen-at`, not with `makeOptionMandatory`: commander checks a
   * mandatory option before the action runs and reads only its own value, so the hidden `--ci` alias alone would be
   * refused. The check raises commander's own code. The help of `--target` says that it is required and names `--ci`,
   * which the guides use. `--ci` stays out of the option list, because that list is also the input of the
   * `monitor_init` tool of `stainlex mcp`, where two names of one input could be passed together.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for and records its exit code on.
   */
  register(monitor: Command, commandRun: ICommandRun): void {
    monitor
      .command('init')
      .summary('Write the deploy files that run the checks on a schedule, never over a file.')
      .description(
        'Write the files that run your checks on a schedule: a CI workflow, or the files of a serverless runner. Use it once your checks pass locally. It never overwrites a file. It never reads or writes a secret value.',
      )
      .addOption(
        new Option(
          '--target <target>',
          'what to write the deploy files for (required, here or as --ci <target>, which means the same)',
        )
          .choices(Object.values(MonitorRunnerTarget))
          .conflicts('ci'),
      )
      .addOption(
        new Option('--ci <target>', 'an alias of --target')
          .choices(Object.values(MonitorRunnerTarget))
          .hideHelp(),
      )
      .option('--dir <dir>', 'the directory of the check files', monitorDefaultCheckDirectory)
      .option(
        '--output <path>',
        "the workflow file for a CI target, or the directory the files go under for a serverless one (default: the target's own paths)",
      )
      .action((options: IMonitorInitCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const target = options.target ?? options.ci;
        if (target === undefined) {
          command.error(
            "error: required option '--target <target>' (or '--ci <target>') not specified",
            {
              exitCode: ExitCode.usage,
              code: 'commander.missingMandatoryOptionValue',
            },
          );
        }
        const outcome = commandRun.stainlexCore.monitor.init({
          ci: target,
          checkDirectory: options.dir,
          outputPath: options.output ?? null,
        });
        commandRun.exitCode = this.exitCodeService.resolveMonitorWriteExitCode(outcome);
        this.monitorReporterService.reportWrite(outcome, globals.format, false, globals);
      });
  }
}
