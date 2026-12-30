import { resolve } from 'node:path';

import {
  cliResultSchemaVersion,
  CryptoRandom,
  type IFoundSubscriber,
  type ISubscriberHostTools,
} from '@stainlex/core';
import { ChangeActorKind, createStatusId } from '@stainlex/status';
import type { Command } from 'commander';

import { statusDefaultStatePath } from '../constants/status-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type {
  IStatusSubscribersDeleteCommandOptions,
  IStatusSubscribersExportCommandOptions,
} from '../interfaces/i-status-subscribers-command-options.js';
import type {
  IStatusSubscribersDeleteJsonReport,
  IStatusSubscribersExportJsonReport,
} from '../interfaces/i-status-subscribers-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { runStatusAction } from './run-status-action.function.js';

/** Who acts, for the change log: whoever can run a command on the server. */
const hostActor = { kind: ChangeActorKind.host, id: null };

/**
 * Adds `stainlex status subscribers` to the `status` group (F50, design appendix §C): whoever gets status updates, as a file, and
 * the way to delete one of them.
 *
 * @remarks
 * It works on the database file, also beside a running server, and reads no `status.yml`.
 */
export class StatusSubscribersCommandService {
  /** @param reporter - prints the file, and who was deleted. */
  constructor(private readonly reporter: DiagnosticsReporterService) {}

  /**
   * Adds `subscribers` with its subcommands.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the commands call the status page for.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const subscribers = status
      .command('subscribers')
      .summary('Export the subscribers, or delete one.')
      .description(
        'Export everybody who gets status updates about you, or delete one of them. Run it on the host.',
      );
    this.registerExport(subscribers, commandRun);
    this.registerDelete(subscribers, commandRun);
  }

  private registerExport(subscribers: Command, commandRun: ICommandRun): void {
    subscribers
      .command('export')
      .summary('Print every subscriber as CSV or JSON.')
      .description(
        'Print every subscriber with what they chose, and when and to what they agreed: as CSV, or as JSON with --format json.',
      )
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .action(async (options: IStatusSubscribersExportCommandOptions, command: Command) => {
        await runStatusAction(command, commandRun, this.reporter, async () => {
          const text = await this.use(options.state, commandRun, async ({ exports }) =>
            isJson(command)
              ? toExportReport(await exports.exportAll(hostActor))
              : exports.exportCsv(hostActor),
          );
          this.reporter.writeOut(text);
        });
      });
  }

  private registerDelete(subscribers: Command, commandRun: ICommandRun): void {
    subscribers
      .command('delete')
      .summary('Delete one subscriber.')
      .description(
        'Delete one subscriber with everything about them. Only a code made from the address stays, so that no import brings them back.',
      )
      .argument('<address>', 'the email address, or the id of the subscriber')
      .option('--dry-run', 'say who would be deleted, and change nothing')
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .action(
        async (
          address: string,
          options: IStatusSubscribersDeleteCommandOptions,
          command: Command,
        ) => {
          await runStatusAction(command, commandRun, this.reporter, async () => {
            await this.delete(address, options, commandRun, isJson(command));
          });
        },
      );
  }

  /** Deletes whoever has the address; one address can have a row for each channel. */
  private async delete(
    address: string,
    { dryRun = false, state }: IStatusSubscribersDeleteCommandOptions,
    commandRun: ICommandRun,
    isJsonWanted: boolean,
  ): Promise<void> {
    const found = await this.use(state, commandRun, async ({ changes, lists }) => {
      const subscribers = await lists.findNamed(address);
      if (subscribers.length === 0) {
        throw new StatusCommandRefusedException('No subscriber has this address or id.');
      }
      for (const { id, pageId } of dryRun ? [] : subscribers) {
        const change = {
          ...{ id: createStatusId(new CryptoRandom()), pageId },
          actor: hostActor,
        };
        await changes.delete({ change }, id);
      }
      return subscribers;
    });
    this.reporter.writeOut(
      isJsonWanted ? toDeleteReport(found, !dryRun) : describeDeletion(found, dryRun),
    );
  }

  /** Opens the database for as long as the work takes. */
  private async use<TResult>(
    state: string,
    { startDirectory, stainlexCore }: ICommandRun,
    work: (tools: ISubscriberHostTools) => Promise<TResult>,
  ): Promise<TResult> {
    const status = await stainlexCore.loadStatus();
    const database = await status.openDatabase(resolve(startDirectory, state));
    try {
      const serverModule = await status.loadServerModule();
      return await work(
        serverModule.createSubscriberTools(status.statusModule.createStore(database)),
      );
    } finally {
      database.close();
    }
  }
}

function isJson(command: Command): boolean {
  return command.optsWithGlobals<ICliOptions>().format === OutputFormat.json;
}

/** @returns the JSON document with everybody. */
function toExportReport(
  subscribers: Omit<IStatusSubscribersExportJsonReport, 'schemaVersion'>,
): string {
  const report: IStatusSubscribersExportJsonReport = {
    schemaVersion: cliResultSchemaVersion,
    ...subscribers,
  };
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** @returns the JSON document of a deletion. */
function toDeleteReport(found: readonly IFoundSubscriber[], isRecorded: boolean): string {
  const report: IStatusSubscribersDeleteJsonReport = {
    ...{ schemaVersion: cliResultSchemaVersion, isRecorded },
    subscribers: found.map(({ channel, id, state }) => ({ id, channel, state })),
  };
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** @returns the same in words. The address is left out, because the output of a command is often kept in a log. */
function describeDeletion(found: readonly IFoundSubscriber[], isDryRun: boolean): string {
  const lines = found.map(({ channel, id, state }) =>
    isDryRun
      ? `Would delete the subscriber ${id} (${channel}, ${state}). Nothing was changed.`
      : `Deleted the subscriber ${id}. Only a code made from the address is left.`,
  );
  return `${lines.join('\n')}\n`;
}
