import { type Command, Option } from 'commander';

import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorSchemaCommandOptions } from '../interfaces/i-monitor-schema-command-options.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/**
 * Adds `stainlex monitor schema` to the `monitor` group (F48, design §3.4).
 */
export class MonitorSchemaCommandService {
  /**
   * @param monitorReporterService - prints the schema.
   */
  constructor(private readonly monitorReporterService: MonitorReporterService) {}

  /**
   * Adds `schema [--report | --settings]`: prints the bundled check-file JSON schema, the run report's, or that of
   * `monitors/config.yml` (M17 appendix §B). The two flags conflict: commander exits 2 when both are given.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run whose pipeline holds the schemas.
   */
  register(monitor: Command, commandRun: ICommandRun): void {
    monitor
      .command('schema')
      .description('Print the bundled check-file JSON schema.')
      .option('--report', "print the run report's schema instead", false)
      .addOption(
        new Option('--settings', "print the settings file's (config.yml) schema instead")
          .default(false)
          .conflicts('report'),
      )
      .action((options: IMonitorSchemaCommandOptions) => {
        const { checkFileSchema, runReportSchema, settingsFileSchema } =
          commandRun.stainlexCore.monitor;
        let schema = checkFileSchema;
        if (options.report) {
          schema = runReportSchema;
        } else if (options.settings) {
          schema = settingsFileSchema;
        }
        this.monitorReporterService.reportSchema(schema);
      });
  }
}
