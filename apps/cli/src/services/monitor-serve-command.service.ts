import { defaultMonitorConcurrency, runnerLabels } from '@stainlex/monitor';
import { type Command, InvalidArgumentError, Option } from 'commander';

import type { EnvService } from '@stainlex/core';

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
import type { IMonitorServeCommandOptions } from '../interfaces/i-monitor-serve-command-options.js';
import { parseMonitorConcurrency } from './monitor-concurrency.function.js';
import type { MonitorRunReporterService } from './monitor-run-reporter.service.js';
import { MonitorServeService } from './monitor-serve.service.js';

/**
 * Adds `stainlex monitor serve` to the `monitor` group (F48, M16 design §8): the Cloud Run entry.
 *
 * @remarks
 * Routes only: the server is `MonitorServeService`, and the run is `IMonitorCore.runOnce` (task 1008), the same call
 * the Lambda and Workers entries make.
 */
export class MonitorServeCommandService {
  /**
   * @param envService - reads `PORT`, `STAINLEX_MONITOR_ENVIRONMENT` and `STAINLEX_MONITOR_LOCATION`.
   * @param monitorRunReporterService - prints a failed run's line, as the daemon prints a failed pass.
   */
  constructor(
    private readonly envService: EnvService,
    private readonly monitorRunReporterService: MonitorRunReporterService,
  ) {}

  /**
   * Adds `serve` with `--dir`, `--state`, `--report-prefix`, `--port`, `--label`, `--location`, `--history`, `--dashboard` and `--concurrency`: answers `POST /run` by running
   * the due checks once, until the first SIGINT or SIGTERM.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for, and whose signal ends it.
   * @param inputs - fills the build source and the environment.
   */
  register(monitor: Command, commandRun: ICommandRun, inputs: IMonitorCommandInputs): void {
    monitor
      .command('serve')
      .summary('Serve POST /run, which runs the due checks once (Cloud Run).')
      .description(
        'Serve `POST /run`, which runs the due checks once per call. This is the entry point of the Cloud Run deployment. It listens until SIGINT or SIGTERM.',
      )
      .option('--dir <dir>', 'the directory of the check files', monitorDefaultCheckDirectory)
      .option(
        '--state <file|gs://bucket/object>',
        "the file, or the Cloud Storage object, that keeps each check's last status and run time between runs",
        monitorDefaultStatePath,
      )
      .option(
        '--report-prefix <dir|gs://bucket/prefix>',
        'where the HTML run reports are kept (default: none)',
      )
      .addOption(
        new Option('--port <n>', 'the port to listen on (default: PORT, else 8080)').argParser(
          (text: string) => this.parsePort(text),
        ),
      )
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
      .action(async (options: IMonitorServeCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const history = inputs.resolveHistory(options.history);
        await new MonitorServeService(
          commandRun.stainlexCore.monitor,
          {
            checkDirectory: options.dir,
            statePath: options.state,
            reportDirectory: options.reportPrefix ?? null,
            environment: inputs.resolveEnvironment(),
            runnerLabel: runnerLabels.gcpCloudRun,
            environmentName: this.envService.resolveMonitorEnvironmentName(),
            location: inputs.resolveLocation(options.location),
            history,
            dashboard: inputs.resolveDashboard(options.dashboard, history),
            includesDashboardExcerpts: options.excerpts,
            concurrency: options.concurrency,
            label: options.label ?? null,
            buildSource: inputs.toBuildSource(globals),
          },
          (line) => this.monitorRunReporterService.reportPassFailure(line),
          (report) => {
            this.monitorRunReporterService.reportFailedDeliveries(report);
            this.monitorRunReporterService.reportHeartbeatFailure(report.heartbeat);
          },
        ).serve(options.port ?? this.envService.resolvePort(), commandRun.interruptSignal);
      });
  }

  /**
   * Reads one `--port`.
   *
   * @param text - the flag's value.
   * @returns the port.
   * @throws InvalidArgumentError, a usage error (exit `2`), when it is not a whole number from 0 to 65535.
   */
  private parsePort(text: string): number {
    const port = Number(text);
    if (text === '' || !Number.isInteger(port) || port < 0 || port > 65_535) {
      throw new InvalidArgumentError('Expected a whole number from 0 to 65535.');
    }
    return port;
  }
}
