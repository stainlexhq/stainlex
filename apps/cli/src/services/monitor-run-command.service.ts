import {
  defaultMonitorConcurrency,
  DurationParserService,
  type IMonitorRunRequest,
} from '@stainlex/monitor';
import { type Command, InvalidArgumentError, Option } from 'commander';

import {
  monitorConcurrencyHelp,
  monitorDashboardHelp,
  monitorNoExcerptsHelp,
  monitorDefaultCheckDirectory,
  monitorDefaultReportPath,
  monitorDefaultStatePath,
  monitorHistoryHelp,
  monitorLocationHelp,
} from '../constants/monitor-command-defaults.constant.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorCommandInputs } from '../interfaces/i-monitor-command-inputs.js';
import type { IMonitorRunCommandOptions } from '../interfaces/i-monitor-run-command-options.js';
import type { ExitCodeService } from './exit-code.service.js';
import { parseMonitorConcurrency } from './monitor-concurrency.function.js';
import type { MonitorRunReporterService } from './monitor-run-reporter.service.js';

/**
 * Adds `stainlex monitor run` to the `monitor` group (F48, design §3.4, §5).
 *
 * @remarks
 * Prints the report through `MonitorRunReporterService` and records the exit code from it.
 */
export class MonitorRunCommandService {
  private readonly durationParserService = new DurationParserService();

  /**
   * @param monitorRunReporterService - prints the report.
   * @param exitCodeService - maps the report to an exit code.
   */
  constructor(
    private readonly monitorRunReporterService: MonitorRunReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `run [names...]` with `--dir`, `--state`, `--due`, `--environment`, `--label`, `--location`, `--history`, `--dashboard`, `--concurrency`, `--runner-interval`,
   * `--no-notify`, `--report-file` and `--no-report-file`: runs the selected checks once; the first SIGINT or SIGTERM
   * interrupts the run, which then sends nothing and writes no file.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for and records its exit code on.
   * @param inputs - fills the build source and the environment.
   */
  register(monitor: Command, commandRun: ICommandRun, inputs: IMonitorCommandInputs): void {
    monitor
      .command('run')
      .summary('Run the checks once, post to Slack and write the state file.')
      .description(
        'Run the checks once, post the result to Slack, and write the state file and an HTML report. The exit code says whether every check passed, so a CI job can act on it.',
      )
      .argument('[names...]', 'the checks to run (default: every check)')
      .option('--dir <dir>', 'the directory of the check files', monitorDefaultCheckDirectory)
      .option(
        '--state <file>',
        "the file that keeps each check's last status and run time between runs",
        monitorDefaultStatePath,
      )
      .option('--due', 'run only the checks whose schedule is due', false)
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
      .addOption(
        new Option(
          '--runner-interval <duration>',
          "the CI runner's interval, a whole number and one of s, m, h or d, such as 15m",
        ).argParser((text: string) => this.parseRunnerInterval(text)),
      )
      .option(
        '--no-notify',
        'send nothing on any alert channel (Slack, email, PagerDuty or webhook)',
      )
      .option(
        '--report-file <file>',
        'the self-contained HTML run report',
        monitorDefaultReportPath,
      )
      .option('--no-report-file', 'do not write the HTML run report')
      .action(async (names: string[], options: IMonitorRunCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const report = await commandRun.stainlexCore.monitor.run(
          this.buildRunRequest(names, options, globals, inputs),
          commandRun.interruptSignal,
        );
        this.monitorRunReporterService.reportRun(report, globals.format, globals);
        commandRun.exitCode = this.exitCodeService.resolveMonitorRunExitCode(report);
      });
  }

  /**
   * Builds what `run` asks the monitor for from the flags and the environment.
   *
   * @param names - the checks named on the command line.
   * @param options - the flags, as commander parsed them.
   * @param globals - the global flags.
   * @param inputs - fills the build source, the environment, the location, the history and the dashboard.
   * @returns the request.
   * @throws what `inputs` throws for a location, history or dashboard it refuses, a usage error (exit `2`).
   */
  private buildRunRequest(
    names: string[],
    options: IMonitorRunCommandOptions,
    globals: ICliOptions,
    inputs: IMonitorCommandInputs,
  ): IMonitorRunRequest {
    const history = inputs.resolveHistory(options.history);
    return {
      names,
      isDueOnly: options.due,
      checkDirectory: options.dir,
      statePath: options.state,
      environmentName: options.environment ?? null,
      location: inputs.resolveLocation(options.location),
      history,
      dashboard: inputs.resolveDashboard(options.dashboard, history),
      includesDashboardExcerpts: options.excerpts,
      label: options.label ?? null,
      concurrency: options.concurrency,
      runnerIntervalMs: options.runnerInterval ?? null,
      runnerLabel: null,
      isNotifying: options.notify,
      reportPath: options.reportFile === false ? null : options.reportFile,
      overlapSkippedByName: new Map(),
      hostTimeLimitMs: null,
      repositoryRoot: inputs.resolveRepositoryRoot(),
      environment: inputs.resolveEnvironment(),
      buildSource: inputs.toBuildSource(globals),
    };
  }

  /**
   * Reads one `--runner-interval`.
   *
   * @param text - the flag's value.
   * @returns the interval in milliseconds.
   * @throws InvalidArgumentError, a usage error (exit `2`), when it is not a positive duration of that form.
   */
  private parseRunnerInterval(text: string): number {
    const milliseconds = this.durationParserService.parse(text);
    if (milliseconds === null) {
      throw new InvalidArgumentError(
        'Expected a whole number and one of s, m, h or d, for example 15m.',
      );
    }
    return milliseconds;
  }
}
