import { resolve } from 'node:path';

import {
  cliResultSchemaVersion,
  type IMadeBackup,
  type IStatusBackupRequest,
} from '@stainlex/core';
import type { Command } from 'commander';

import { statusDefaultStatePath } from '../constants/status-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusBackupCommandOptions } from '../interfaces/i-status-backup-command-options.js';
import type { IStatusBackupJsonReport } from '../interfaces/i-status-backup-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { loadStatusFile } from './load-status-file.function.js';

/**
 * Adds `stainlex status backup` to the `status` group (F50, design part 3 §16.2): one backup now, to the store of the server's
 * own.
 *
 * @remarks
 * From `status.yml` it takes `backupTo`, and minds no other fault of that file.
 */
export class StatusBackupCommandService {
  /** @param diagnosticsReporterService - prints what was made. */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `backup` with its flags.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for.
   */
  register(status: Command, commandRun: ICommandRun): void {
    status
      .command('backup')
      .summary('Copy the database to the store of the backups, now.')
      .description(
        'Copy the database of your status page to the private store that `backupTo` in status.yml names, and check the copy. The server does this by itself every hour in which something changed, so you need it only before you change something on the host.',
      )
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .action(async ({ state }: IStatusBackupCommandOptions, command: Command) => {
        const { config, format } = command.optsWithGlobals<ICliOptions>();
        const request = await this.buildRequest(state, config, commandRun);
        this.report(
          request,
          await (await commandRun.stainlexCore.loadStatus()).backUp(request),
          format,
        );
      });
  }

  /** Puts together what to copy, and where to. */
  private async buildRequest(
    state: string,
    configPath: string | undefined,
    commandRun: ICommandRun,
  ): Promise<IStatusBackupRequest> {
    const { config, diagnostics, directory, path } = await loadStatusFile(configPath, commandRun);
    if (config.backupTo === undefined) {
      const faults = diagnostics.map(({ message }) => message).join(' ');
      throw new StatusFileUnusableException(
        path,
        `A backup needs its backupTo, which names a private store. ${faults}`,
      );
    }
    return {
      databasePath: resolve(commandRun.startDirectory, state),
      storeAddress: config.backupTo,
      directory,
    };
  }

  /** Prints what was made: under `json` as {@link IStatusBackupJsonReport}. */
  private report(
    { storeAddress }: IStatusBackupRequest,
    { backup, ...counts }: IMadeBackup,
    format: OutputFormat,
  ): void {
    const { atMs, key, sizeBytes } = backup;
    if (format === OutputFormat.json) {
      const report: IStatusBackupJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        ...{ storeAddress, key, madeAt: new Date(atMs).toISOString(), sizeBytes },
        ...counts,
      };
      this.diagnosticsReporterService.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    const lines = [
      `The backup is ${key} in ${storeAddress}.`,
      `Backups of this page in the store: ${String(counts.keptCount)}.`,
      ...(counts.undeletedCount === 0
        ? []
        : [`Old backups that the store did not let be deleted: ${String(counts.undeletedCount)}.`]),
    ];
    this.diagnosticsReporterService.writeOut(`${lines.join('\n')}\n`);
  }
}
