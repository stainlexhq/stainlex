import { resolve } from 'node:path';

import type { Command } from 'commander';

import { EnvService } from '@stainlex/core';
import {
  defaultMonitorLocation,
  githubRunVariables,
  gitlabRunVariables,
  type IMonitorBuildSource,
  requireMonitorLocation,
} from '@stainlex/monitor';
import { requireRunHistoryLocation } from '@stainlex/monitor-runners';

import { MonitorDashboardNeedsHistoryException } from '../exceptions/monitor-dashboard-needs-history.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorCommandInputs } from '../interfaces/i-monitor-command-inputs.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { MonitorBundleCommandService } from './monitor-bundle-command.service.js';
import { MonitorDaemonCommandService } from './monitor-daemon-command.service.js';
import { MonitorDashboardCommandService } from './monitor-dashboard-command.service.js';
import { MonitorExplainCommandService } from './monitor-explain-command.service.js';
import { MonitorGenerateCommandService } from './monitor-generate-command.service.js';
import { MonitorImportCommandService } from './monitor-import-command.service.js';
import { MonitorInitCommandService } from './monitor-init-command.service.js';
import { MonitorReporterService } from './monitor-reporter.service.js';
import { MonitorRunReporterService } from './monitor-run-reporter.service.js';
import { MonitorRunCommandService } from './monitor-run-command.service.js';
import { MonitorSetupCommandService } from './monitor-setup-command.service.js';
import { MonitorServeCommandService } from './monitor-serve-command.service.js';
import { MonitorSchemaCommandService } from './monitor-schema-command.service.js';

/**
 * Adds the `stainlex monitor` command group to the program (F48, design §3.4); each subcommand is its own service,
 * so no two of them share a file.
 *
 * @remarks
 * Every subcommand calls `IStainlexCore.monitor`; a `DomainException` it raises reaches `ExitCodeService`, which maps
 * its exit code.
 */
export class MonitorCommandService {
  private readonly envService = new EnvService();

  private readonly monitorReporterService: MonitorReporterService;

  private readonly monitorRunReporterService: MonitorRunReporterService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps outcomes to exit codes.
   */
  constructor(
    diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {
    this.monitorReporterService = new MonitorReporterService(diagnosticsReporterService);
    this.monitorRunReporterService = new MonitorRunReporterService(diagnosticsReporterService);
  }

  /**
   * Fills the build source from the global `--config` and `--spec` flags only (pre-flight C23): the one mapping the
   * `monitor` subcommands and `postman generate` both build the SDK model from.
   *
   * @param globals - the global flags.
   * @param startDirectory - where stainlex was run.
   * @returns the source.
   */
  static toBuildSource(globals: ICliOptions, startDirectory: string): IMonitorBuildSource {
    return {
      startDirectory,
      configOverride: globals.config ?? null,
      specOverrides: globals.spec,
      isVerbose: globals.verbose,
      allowRemoteRefs: globals.allowRemoteRefs,
    };
  }

  /**
   * Adds `monitor` and its eleven subcommands to the program.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the subcommands call the monitor for and record their exit code on.
   */
  register(program: Command, commandRun: ICommandRun): void {
    const monitor = program
      .command('monitor')
      .summary('Run API checks against your SDK and its API.')
      .description(
        'Run API checks against your SDK and its API. A check is a short YAML file of steps that call your API and assert on the answers. Use the subcommands to write, run, schedule and explain checks.',
      );
    const inputs = this.buildInputs(commandRun);
    new MonitorRunCommandService(this.monitorRunReporterService, this.exitCodeService).register(
      monitor,
      commandRun,
      inputs,
    );
    new MonitorDaemonCommandService(this.monitorRunReporterService).register(
      monitor,
      commandRun,
      inputs,
    );
    new MonitorServeCommandService(this.envService, this.monitorRunReporterService).register(
      monitor,
      commandRun,
      inputs,
    );
    new MonitorInitCommandService(this.monitorReporterService, this.exitCodeService).register(
      monitor,
      commandRun,
    );
    new MonitorImportCommandService(this.monitorReporterService, this.exitCodeService).register(
      monitor,
      commandRun,
      inputs,
    );
    new MonitorGenerateCommandService(this.monitorReporterService, this.exitCodeService).register(
      monitor,
      commandRun,
      inputs,
    );
    new MonitorBundleCommandService(this.monitorReporterService, this.exitCodeService).register(
      monitor,
      commandRun,
      inputs,
    );
    new MonitorSetupCommandService(this.monitorReporterService, this.exitCodeService).register(
      monitor,
      commandRun,
    );
    new MonitorExplainCommandService(this.monitorReporterService).register(monitor, commandRun);
    new MonitorSchemaCommandService(this.monitorReporterService).register(monitor, commandRun);
    new MonitorDashboardCommandService(this.monitorReporterService, this.exitCodeService).register(
      monitor,
      commandRun,
    );
  }

  /**
   * Builds what every `monitor` subcommand takes from the group: the build source, the environment and the resolved
   * location, history, dashboard and repository root.
   */
  private buildInputs(commandRun: ICommandRun): IMonitorCommandInputs {
    return {
      toBuildSource: (globals) =>
        MonitorCommandService.toBuildSource(globals, commandRun.startDirectory),
      resolveEnvironment: () => this.resolveEnvironment(),
      resolveLocation: (flag) =>
        requireMonitorLocation(
          flag ?? this.envService.resolveMonitorLocation() ?? defaultMonitorLocation,
        ),
      resolveHistory: (flag) => this.resolveHistory(flag),
      resolveDashboard: (flag, history) => this.resolveDashboard(flag, history),
      resolveRepositoryRoot: () => this.resolveRepositoryRoot(commandRun.startDirectory),
    };
  }

  /**
   * Reads stainlex's own environment through core's `EnvService`, keeping the variables that are set.
   */
  private resolveEnvironment(): Readonly<Record<string, string>> {
    const variables = Object.entries(this.envService.resolveProcessEnvironment());
    return Object.fromEntries(
      variables.filter((variable): variable is [string, string] => variable[1] !== undefined),
    );
  }

  /**
   * Resolves the `--history` value, else `STAINLEX_MONITOR_HISTORY`, and checks it before anything runs.
   */
  private resolveHistory(flag: string | undefined): string | null {
    const history = flag ?? this.envService.resolveMonitorHistory();
    return history === null ? null : requireRunHistoryLocation(history);
  }

  /**
   * Resolves the `--dashboard` value, else `STAINLEX_MONITOR_DASHBOARD`, and refuses one with no history to build from.
   */
  private resolveDashboard(flag: string | undefined, history: string | null): string | null {
    const dashboard = flag ?? this.envService.resolveMonitorDashboard();
    if (dashboard !== null && history === null) {
      throw new MonitorDashboardNeedsHistoryException();
    }
    return dashboard;
  }

  /**
   * The root the Edit check links' paths are relative to: `GITHUB_WORKSPACE`, else `CI_PROJECT_DIR`, else the start
   * directory, resolved against the start directory.
   */
  private resolveRepositoryRoot(startDirectory: string): string {
    const environment = this.resolveEnvironment();
    return resolve(
      startDirectory,
      [githubRunVariables.workspace, gitlabRunVariables.projectDirectory]
        .map((name) => environment[name] ?? '')
        .find((directory) => directory !== '') ?? startDirectory,
    );
  }
}
