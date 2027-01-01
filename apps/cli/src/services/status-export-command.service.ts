import { resolve } from 'node:path';

import { cliResultSchemaVersion, type IStatusExport } from '@stainlex/core';
import type { Command } from 'commander';

import { statusDefaultStatePath } from '../constants/status-command-defaults.constant.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusExportCommandOptions } from '../interfaces/i-status-export-command-options.js';
import type { IStatusExportJsonReport } from '../interfaces/i-status-export-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Adds `stainlex status export` to the `status` group (F50, design appendix §C): everything of a status page but its
 * secrets, as JSON.
 *
 * @remarks
 * It works on the database file alone, so it reads no `status.yml`.
 */
export class StatusExportCommandService {
  /** @param diagnosticsReporterService - prints the document. */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `export` with its flags.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for.
   */
  register(status: Command, commandRun: ICommandRun): void {
    status
      .command('export')
      .summary('Print everything as JSON, without secrets.')
      .description(
        'Print everything your status page holds as one JSON document: the page, its components, every incident and downtime, the people, the subscribers, and the change log. It holds no secret, no hash and no session.',
      )
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .option('--without-subscribers', 'leave out who gets mail, and what was sent to each')
      .action(async (options: IStatusExportCommandOptions) => {
        const report: IStatusExportJsonReport = {
          schemaVersion: cliResultSchemaVersion,
          ...(await this.readExport(options, commandRun)),
        };
        this.diagnosticsReporterService.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      });
  }

  /** Opens the database for as long as it takes to read it. */
  private async readExport(
    { state, withoutSubscribers = false }: IStatusExportCommandOptions,
    { startDirectory, stainlexCore }: ICommandRun,
  ): Promise<IStatusExport> {
    const status = await stainlexCore.loadStatus();
    const database = await status.openDatabase(resolve(startDirectory, state));
    try {
      const serverModule = await status.loadServerModule();
      const store = status.statusModule.createStore(database);
      return await serverModule
        .createExportService(store)
        .exportAll({ isWithoutSubscribers: withoutSubscribers });
    } finally {
      database.close();
    }
  }
}
