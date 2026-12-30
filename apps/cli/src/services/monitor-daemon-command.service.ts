import { loadForLongRun } from '@stainlex/core';
import { defaultMonitorConcurrency } from '@stainlex/monitor';
import { type Command, Option } from 'commander';

import {
  monitorConcurrencyHelp,
  monitorDefaultCheckDirectory,
  monitorDashboardHelp,
  monitorNoExcerptsHelp,
  monitorDefaultStatePath,
  monitorHistoryHelp,
  monitorLocationHelp,
} from '../constants/monitor-command-defaults.constant.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorCommandInputs } from '../interfaces/i-monitor-command-inputs.js';
import type { IMonitorDaemonCommandOptions } from '../interfaces/i-monitor-daemon-command-options.js';
import { parseMonitorConcurrency } from './monitor-concurrency.function.js';
import type { MonitorRunReporterService } from './monitor-run-reporter.service.js';

/**
 * Adds `stainlex monitor daemon` to the `monitor` group (F48, design §3.4, §8.3).
 *
 * @remarks
 * Prints each completed run through `MonitorRunReporterService.reportRunLine`: one `jsonl` line or one summary line;
 * a failed pass is one `error:` line on stderr, and the daemon goes on.
 */
export class MonitorDaemonCommandService {
  /**
   * @param monitorRunReporterService - prints each run's line.
   */
  constructor(private readonly monitorRunReporterService: MonitorRunReporterService) {}

  /**
   * Adds `daemon` with `--dir`, `--state`, `--environment`, `--label`, `--location`, `--history`, `--dashboard` and `--concurrency`: runs every check when it is due, until the
   * first SIGINT or SIGTERM.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for, and whose signal ends it.
   * @param inputs - fills the build source and the environment.
   */
  register(monitor: Command, commandRun: ICommandRun, inputs: IMonitorCommandInputs): void {
    monitor
      .command('daemon')
      .summary('Run every check when it is due, until interrupted.')
      .description(
        'Run every check when it is due, in this process, until you stop it. Use it on a machine that stays on. It keeps to the schedule of each check, never overlaps two runs, and shuts down on SIGINT or SIGTERM.',
      )
      .option('--dir <dir>', 'the directory of the check files', monitorDefaultCheckDirectory)
      .option(
        '--state <file>',
        "the file that keeps each check's last status and run time between runs",
        monitorDefaultStatePath,
      )
      .option('--environment <name>', "the environment to run in (default: each check's own)")
      .option('--label <text>', 'the label the report and the Slack header carry')
      .option('--location <id>', monitorLocationHelp)
      .option('--history <dir|s3://bucket/prefix|gs://bucket/prefix>', monitorHistoryHelp)
      .option('--dashboard <prefix>', monitorDashboardHelp)
      .option('--no-excerpts', monitorNoExcerptsHelp)
      .addOption(
        new Option('--concurrency <n>', monitorConcurrencyHelp)
          .default(defaultMonitorConcurrency)
          .argParser(parseMonitorConcurrency),
      )
      .action(async (options: IMonitorDaemonCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const history = inputs.resolveHistory(options.history);
        const dashboard = inputs.resolveDashboard(options.dashboard, history);
        await loadForLongRun([history, dashboard, options.state]);
        await commandRun.stainlexCore.monitor.daemon(
          {
            checkDirectory: options.dir,
            statePath: options.state,
            environmentName: options.environment ?? null,
            location: inputs.resolveLocation(options.location),
            history,
            dashboard,
            includesDashboardExcerpts: options.excerpts,
            label: options.label ?? null,
            concurrency: options.concurrency,
            runnerIntervalMs: null,
            runnerLabel: null,
            isNotifying: true,
            repositoryRoot: inputs.resolveRepositoryRoot(),
            environment: inputs.resolveEnvironment(),
            buildSource: inputs.toBuildSource(globals),
          },
          {
            onRun: (report) => this.monitorRunReporterService.reportRunLine(report, globals.format),
            onPassFailed: (message) => this.monitorRunReporterService.reportPassFailure(message),
            onHeartbeatFailed: (heartbeat) =>
              this.monitorRunReporterService.reportHeartbeatFailure(heartbeat),
          },
          commandRun.interruptSignal,
        );
      });
  }
}
