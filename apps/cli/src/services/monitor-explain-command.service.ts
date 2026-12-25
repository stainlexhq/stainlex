import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { IMonitorRunReport } from '@stainlex/monitor';
import { Ajv, type SchemaObject } from 'ajv';
import type { Command } from 'commander';

import { MonitorReportFileInvalidException } from '../exceptions/monitor-report-file-invalid.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/**
 * Adds `stainlex monitor explain` to the `monitor` group (F48, design §3.4, §12).
 */
export class MonitorExplainCommandService {
  /**
   * @param monitorReporterService - prints the explanation.
   */
  constructor(private readonly monitorReporterService: MonitorReporterService) {}

  /**
   * Adds `explain <report.json>`: explains each failed check of a `monitor run --format json` report.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run whose pipeline explains the report.
   */
  register(monitor: Command, commandRun: ICommandRun): void {
    monitor
      .command('explain')
      .summary('Explain each failed check of a run report and say what to run next.')
      .description(
        'Read a report from `stainlex monitor run --format json`. For each failed check, print the failure class, the evidence, and the command to run next. Use it after a run that failed. The output is meant for an agent as much as for you.',
      )
      .argument('<report>', 'a report from monitor run --format json')
      .action((reportPath: string, _options, command: Command) => {
        const { format } = command.optsWithGlobals<ICliOptions>();
        const { monitor: monitorCore } = commandRun.stainlexCore;
        const report = this.readReport(
          reportPath,
          commandRun.startDirectory,
          monitorCore.runReportSchema,
        );
        this.monitorReporterService.reportExplanation(monitorCore.explain(report), format);
      });
  }

  /**
   * Reads and checks a run report file.
   *
   * @param path - the file, as typed.
   * @param startDirectory - where stainlex was run, which a relative path is resolved against.
   * @param schema - the run report's JSON schema.
   * @returns the report.
   * @throws MonitorReportFileInvalidException, a usage error (exit `2`), when the file cannot be read, is not JSON
   *   or does not match the schema.
   */
  private readReport(
    path: string,
    startDirectory: string,
    schema: SchemaObject,
  ): IMonitorRunReport {
    let document: unknown;
    try {
      document = JSON.parse(readFileSync(resolve(startDirectory, path), 'utf8'));
    } catch (error) {
      throw new MonitorReportFileInvalidException(
        path,
        error instanceof Error ? error.message : 'unreadable',
      );
    }
    const ajv = new Ajv({ strict: false });
    const validate = ajv.compile<IMonitorRunReport>(schema);
    if (!validate(document)) {
      throw new MonitorReportFileInvalidException(path, ajv.errorsText(validate.errors));
    }
    return document;
  }
}
