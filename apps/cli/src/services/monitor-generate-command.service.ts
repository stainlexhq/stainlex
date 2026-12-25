import type { Command } from 'commander';

import { monitorDefaultGenerateDirectory } from '../constants/monitor-command-defaults.constant.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorCommandInputs } from '../interfaces/i-monitor-command-inputs.js';
import type { IMonitorGenerateCommandOptions } from '../interfaces/i-monitor-generate-command-options.js';
import type { ExitCodeService } from './exit-code.service.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/**
 * Adds `stainlex monitor generate` to the `monitor` group (F48, design §3.4, §12).
 */
export class MonitorGenerateCommandService {
  /**
   * @param monitorReporterService - prints what was written.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly monitorReporterService: MonitorReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `generate [--out <dir>] [--dry-run]`: writes starter checks from the SDK model, never over a file.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for and records its exit code on.
   * @param inputs - fills the build source.
   */
  register(monitor: Command, commandRun: ICommandRun, inputs: IMonitorCommandInputs): void {
    monitor
      .command('generate')
      .summary('Write starter checks from the SDK model, never over a file.')
      .description(
        'Write starter smoke checks from the SDK model. Use it to get a first set of checks to edit. It is deterministic and uses no language model. It never overwrites a file.',
      )
      .option(
        '--out <dir>',
        'the directory the checks are written to',
        monitorDefaultGenerateDirectory,
      )
      .option('--dry-run', 'list the files that would be written and write none', false)
      .action(async (options: IMonitorGenerateCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const outcome = await commandRun.stainlexCore.monitor.generate({
          buildSource: inputs.toBuildSource(globals),
          outputDirectory: options.out,
          isDryRun: options.dryRun,
        });
        commandRun.exitCode = this.exitCodeService.resolveMonitorWriteExitCode(outcome);
        this.monitorReporterService.reportWrite(outcome, globals.format, options.dryRun, globals);
      });
  }
}
