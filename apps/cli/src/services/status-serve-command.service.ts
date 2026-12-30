import { resolve } from 'node:path';

import { cliResultSchemaVersion, type IRunnableStatusConfig, loadForLongRun } from '@stainlex/core';
import { type Command, Option } from 'commander';

import {
  statusDefaultAdminPort,
  statusDefaultStatePath,
  statusDefaultSubscriberPort,
} from '../constants/status-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { ILoadedStatusFile } from '../interfaces/i-loaded-status-file.js';
import type { IStatusServeCommandOptions } from '../interfaces/i-status-serve-command-options.js';
import type { IStatusServeJsonReport } from '../interfaces/i-status-serve-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { loadStatusFile } from './load-status-file.function.js';
import { parsePort } from './parse-port.function.js';

/** The ports that are open. */
interface IOpenPorts {
  openAdminPort: number;
  /** The port for subscribers; `null` without a `subscriberUrl`. */
  openSubscriberPort: number | null;
}

/**
 * Adds `stainlex status serve` to the `status` group (F50, design part 1 §1): the admin and the publisher of a status page,
 * in one process.
 *
 * @remarks
 * A fault in `status.yml` switches off its own part and is printed. Only without the page's address, the admin's or the
 * public store is there nothing to run.
 */
export class StatusServeCommandService {
  /** @param diagnosticsReporterService - prints that the admin answers, and each failure. */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `serve` with its flags. It runs until the first SIGINT or SIGTERM.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for, and whose signal ends it.
   */
  register(status: Command, commandRun: ICommandRun): void {
    status
      .command('serve')
      .summary('Run the admin and publish the page, until stopped.')
      .description(
        'Run the admin of your status page, and publish the page to its store: at once after a change, and once a minute. `docker compose up` runs this command for you. It runs until SIGINT or SIGTERM, and finishes what it is publishing before it stops.',
      )
      .addOption(
        new Option('--admin-port <n>', 'the port of the admin')
          .default(statusDefaultAdminPort)
          .argParser(parsePort),
      )
      .addOption(
        new Option(
          '--subscriber-port <n>',
          'the port where readers sign up for status updates, change them and leave; it is open only with subscriberUrl in status.yml',
        )
          .default(statusDefaultSubscriberPort)
          .argParser(parsePort),
      )
      .option(
        '--state <file>',
        'the database of the status page, which is made when it is not there',
        statusDefaultStatePath,
      )
      .action(async (options: IStatusServeCommandOptions, command: Command) => {
        await this.serve(options, command.optsWithGlobals<ICliOptions>(), commandRun);
      });
  }

  private async serve(
    { adminPort, state, subscriberPort }: IStatusServeCommandOptions,
    { config: configPath, debug, format }: ICliOptions,
    commandRun: ICommandRun,
  ): Promise<void> {
    const file = await loadStatusFile(configPath, commandRun);
    const config = this.requireRunnable(file);
    const { diagnosticsReporterService: reporter } = this;
    file.diagnostics.forEach((diagnostic) =>
      reporter.writeErr(`${reporter.renderDiagnostic(diagnostic, debug)}\n`),
    );
    await loadForLongRun([
      config.publishTo,
      config.backupTo ?? null,
      ...(config.monitorHistory ?? []),
    ]);
    await (
      await commandRun.stainlexCore.loadStatus()
    ).serve(
      {
        config,
        offParts: file.offParts,
        configDiagnostics: file.diagnostics,
        configDirectory: file.directory,
        databasePath: resolve(commandRun.startDirectory, state),
        adminPort,
        subscriberPort,
        onListening: (openAdminPort, openSubscriberPort) =>
          this.reportListening(config, { openAdminPort, openSubscriberPort }, format),
        onDiagnostic: (diagnostic) =>
          reporter.writeErr(`${reporter.renderDiagnostic(diagnostic, debug)}\n`),
        reportFailure: (line) => reporter.writeErr(`error: ${line}\n`),
      },
      commandRun.interruptSignal,
    );
  }

  /** @returns the settings; throws, with every fault of the file, when one of the three that every page needs is off. */
  private requireRunnable({ config, diagnostics, path }: ILoadedStatusFile): IRunnableStatusConfig {
    const { adminUrl, publicUrl, publishTo } = config;
    if (adminUrl === undefined || publicUrl === undefined || publishTo === undefined) {
      const faults = diagnostics.map(({ message }) => message).join(' ');
      throw new StatusFileUnusableException(
        path,
        `The server needs its publicUrl, adminUrl and publishTo. ${faults}`,
      );
    }
    return { ...config, adminUrl, publicUrl, publishTo };
  }

  /** Says that the admin answers: under `json` as {@link IStatusServeJsonReport}. */
  private reportListening(
    { adminUrl, subscriberUrl }: IRunnableStatusConfig,
    { openAdminPort: adminPort, openSubscriberPort: subscriberPort }: IOpenPorts,
    format: OutputFormat,
  ): void {
    const report: IStatusServeJsonReport = {
      schemaVersion: cliResultSchemaVersion,
      adminUrl,
      adminPort,
      ...(subscriberPort === null ? {} : { subscriberPort }),
    };
    const signUp =
      subscriberPort === null || subscriberUrl === undefined
        ? ''
        : `Readers sign up for status updates on port ${String(subscriberPort)}. It must be reached at ${subscriberUrl}\n`;
    this.diagnosticsReporterService.writeOut(
      format === OutputFormat.json
        ? `${JSON.stringify(report, null, 2)}\n`
        : `The admin listens on port ${String(adminPort)}. Open it at ${adminUrl}\n${signUp}`,
    );
  }
}
