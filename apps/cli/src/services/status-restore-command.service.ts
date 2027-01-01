import { resolve } from 'node:path';

import { cliResultSchemaVersion, type IStatusRestoreOutcome } from '@stainlex/core';
import type { Command } from 'commander';

import { statusDefaultStatePath } from '../constants/status-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusRestoreCommandOptions } from '../interfaces/i-status-restore-command-options.js';
import type { IStatusRestoreJsonReport } from '../interfaces/i-status-restore-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Adds `stainlex status restore` to the `status` group (F50, design part 3 §16.2): a backup takes the place of the database.
 *
 * @remarks
 * It works on the two files alone, so it reads no `status.yml`.
 */
export class StatusRestoreCommandService {
  /** @param diagnosticsReporterService - prints what was restored, and what to do next. */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `restore` with its argument and flags.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for.
   */
  register(status: Command, commandRun: ICommandRun): void {
    status
      .command('restore')
      .summary('Put a backup in the place of the database.')
      .description(
        'Put a backup in the place of the database of your status page, while the server is stopped. The backup is checked first, and the database that was there is kept beside it. Until an owner has looked at the page in the admin, the clock and email stay off.',
      )
      .argument('<file>', 'the backup, as a file on this host')
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .action(async (file: string, { state }: IStatusRestoreCommandOptions, command: Command) => {
        const { startDirectory, stainlexCore } = commandRun;
        const outcome = await (
          await stainlexCore.loadStatus()
        ).restore({
          backupPath: resolve(startDirectory, file),
          databasePath: resolve(startDirectory, state),
        });
        this.report(outcome, command.optsWithGlobals<ICliOptions>().format);
      });
  }

  /** Prints what was restored: under `json` as {@link IStatusRestoreJsonReport}. */
  private report(outcome: IStatusRestoreOutcome, format: OutputFormat): void {
    const { databasePath, keptPath, pageName } = outcome;
    const lastChangeAt = outcome.lastChangeAt?.toISOString() ?? null;
    if (format === OutputFormat.json) {
      const report: IStatusRestoreJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        ...{ databasePath, keptPath, pageName, lastChangeAt },
      };
      this.diagnosticsReporterService.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    const lines = [
      `The page "${pageName}" is restored. Its last change is of ${lastChangeAt ?? 'an unknown time'}.`,
      ...(keptPath === null ? [] : [`The database that was there is kept as ${keptPath}.`]),
      'Start the server and sign in: Home says what to look at. Until an owner has done so, the clock and email stay off.',
      'Planned downtime that was published after the backup comes back from the public page with its emails switched off; Home names it.',
      'Outages since the backup come back from the public page too, so that uptime stays what readers saw; Home names each component of which that was not possible.',
    ];
    this.diagnosticsReporterService.writeOut(`${lines.join('\n')}\n`);
  }
}
