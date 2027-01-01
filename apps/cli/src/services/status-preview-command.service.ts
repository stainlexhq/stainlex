import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { cliResultSchemaVersion, type IStatusPreviewRequest } from '@stainlex/core';
import { buildMissingWarning, type IStorePublishOutcome, toSignUpSettings } from '@stainlex/status';
import type { Command } from 'commander';

import {
  statusDefaultPreviewFolder,
  statusDefaultStatePath,
} from '../constants/status-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusPreviewCommandOptions } from '../interfaces/i-status-preview-command-options.js';
import type { IStatusPreviewJsonReport } from '../interfaces/i-status-preview-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { loadStatusFile } from './load-status-file.function.js';
import { runStatusAction } from './run-status-action.function.js';
import type { StatusAdminService } from './status-admin.service.js';

/**
 * Adds `stainlex status preview` to the `status` group (F50, design appendix §C): the whole page in a folder, before any
 * reader gets it.
 */
export class StatusPreviewCommandService {
  /**
   * @param diagnosticsReporterService - prints where the page is.
   * @param exitCodeService - maps the outcome to an exit code.
   * @param adminService - opens the admin, for a preview from another computer.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
    private readonly adminService: StatusAdminService,
  ) {}

  /**
   * Adds `preview` with its flags.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for, and whose exit code it sets.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const command = status
      .command('preview')
      .summary('Write the whole page to a folder, and publish nothing.')
      .description(
        'Write your whole status page to a folder, as it would be published now, and publish nothing. Look at it with any web server over that folder. On the server it draws the page from the database; from any other computer the admin draws it.',
      )
      .option(
        '--out <folder>',
        'the folder: empty, not there yet, or with an earlier preview',
        statusDefaultPreviewFolder,
      )
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath);
    this.adminService
      .addAdminOption(command)
      .action(async (options: IStatusPreviewCommandOptions) => {
        // On the server the database is in its place. Anywhere else only the admin can draw the page.
        const isAtServer =
          command.getOptionValueSource('state') === 'cli' || existsSync(options.state);
        await runStatusAction(command, commandRun, this.diagnosticsReporterService, () =>
          options.admin === undefined && isAtServer
            ? this.previewDatabase(command, commandRun, options)
            : this.previewThroughAdmin(command, commandRun, options),
        );
      });
  }

  /** Draws the page from the database. */
  private async previewDatabase(
    command: Command,
    commandRun: ICommandRun,
    options: IStatusPreviewCommandOptions,
  ): Promise<void> {
    const { config, debug, format } = command.optsWithGlobals<ICliOptions>();
    const request = await this.buildRequest(options, config, commandRun);
    const outcome = await (await commandRun.stainlexCore.loadStatus()).preview(request);
    commandRun.exitCode = this.exitCodeService.resolveStatusPublishExitCode(outcome);
    this.report(request.folder, outcome, format, debug);
  }

  /** Lets the admin draw the page, and writes what it gives. */
  private async previewThroughAdmin(
    command: Command,
    commandRun: ICommandRun,
    { out }: IStatusPreviewCommandOptions,
  ): Promise<void> {
    const { config: configPath, debug, format } = command.optsWithGlobals<ICliOptions>();
    const { startDirectory, stainlexCore } = commandRun;
    const folder = resolve(startDirectory, out);
    await this.adminService.use(command, commandRun, async ({ client }) => {
      const { files, missing_keys: missingKeys, model } = await client.drawPage();
      // A computer without a status.yml has no folder of the page either.
      const file = await loadStatusFile(configPath, commandRun).catch(() => null);
      await (
        await stainlexCore.loadStatus()
      ).writePreview({
        ...{ folder, files, publishTo: file?.config.publishTo },
        configDirectory: file?.directory ?? startDirectory,
      });
      const diagnostics = buildMissingWarning(missingKeys, true, client.adminAddress);
      this.report(
        folder,
        { missingKeys: [...missingKeys], diagnostics, serial: model.serial },
        format,
        debug,
      );
    });
  }

  /** Puts together which page to write, and where to. */
  private async buildRequest(
    { out, state }: IStatusPreviewCommandOptions,
    configPath: string | undefined,
    commandRun: ICommandRun,
  ): Promise<IStatusPreviewRequest> {
    const { startDirectory } = commandRun;
    const { config, diagnostics, directory, path } = await loadStatusFile(configPath, commandRun);
    const { publicUrl, publishTo } = config;
    if (publicUrl === undefined || publishTo === undefined) {
      const faults = diagnostics.map(({ message }) => message).join(' ');
      throw new StatusFileUnusableException(
        path,
        `The preview needs its publicUrl and publishTo. ${faults}`,
      );
    }
    return {
      databasePath: resolve(startDirectory, state),
      publicUrl,
      signUp: toSignUpSettings(config),
      publishTo,
      configDirectory: directory,
      folder: resolve(startDirectory, out),
    };
  }

  /** Prints where the page is: under `json` as {@link IStatusPreviewJsonReport}. */
  private report(
    folder: string,
    {
      diagnostics,
      missingKeys,
      serial,
    }: Pick<IStorePublishOutcome, 'diagnostics' | 'missingKeys' | 'serial'>,
    format: OutputFormat,
    isDebug: boolean,
  ): void {
    const { diagnosticsReporterService: reporter } = this;
    if (format === OutputFormat.json) {
      const report: IStatusPreviewJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        ...{ folder, serial, missingKeys, diagnostics },
      };
      reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    diagnostics.forEach((diagnostic) =>
      reporter.writeErr(`${reporter.renderDiagnostic(diagnostic, isDebug)}\n`),
    );
    reporter.writeOut(`The page is in ${folder}. Nothing was published.\n`);
  }
}
