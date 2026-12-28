import { type Command, Option } from 'commander';

import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorDashboardCommandOptions } from '../interfaces/i-monitor-dashboard-command-options.js';
import type { ExitCodeService } from './exit-code.service.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/**
 * Adds `stainlex monitor dashboard` to the `monitor` group (F48 M17, design §4.7, G-6 (a), G-7 (a)).
 *
 * @remarks
 * Each `--history` value reaches the monitor as given; the monitor's history store part decides what it names. Today
 * that part is the file store, so a value is a directory; task 1213's `RoutingRunHistoryStore` adds `s3://` and
 * `gs://` there, with no change here.
 */
export class MonitorDashboardCommandService {
  /**
   * @param monitorReporterService - prints the pages written and the Warnings.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly monitorReporterService: MonitorReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `dashboard --history <store> [--history <store> …] --out <dir|prefix> [--no-excerpts]`: writes the static
   * dashboard site from the run history.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for and records its exit code on.
   */
  register(monitor: Command, commandRun: ICommandRun): void {
    monitor
      .command('dashboard')
      .summary('Write a static dashboard site from the run history.')
      .description(
        'Write a static dashboard site from the run history: an index with one row per check, and one page per check. Use it to share the history of your checks. Every page is self-contained, with its data, styles and fonts inline and no script, so it opens from a file, from a download of a private bucket, or from any static host you choose.',
      )
      .addOption(
        new Option(
          '--history <store>',
          'a run history to read, as monitor run writes it; repeat for each location or store (required)',
        )
          .argParser((history: string, histories: string[] | undefined) => [
            ...(histories ?? []),
            history,
          ])
          .makeOptionMandatory(),
      )
      .requiredOption(
        '--out <dir>',
        'the directory or store prefix the site is written under (required)',
      )
      .option('--no-excerpts', 'leave response excerpts out of the failure details')
      .action(async (options: IMonitorDashboardCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const outcome = await commandRun.stainlexCore.monitor.dashboard({
          histories: options.history,
          outputPrefix: options.out,
          includesExcerpts: options.excerpts,
        });
        commandRun.exitCode = this.exitCodeService.resolveMonitorWriteExitCode(outcome);
        this.monitorReporterService.reportWrite(outcome, globals.format, false, globals);
      });
  }
}
