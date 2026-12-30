import { resolve } from 'node:path';

import { cliResultSchemaVersion, type IStatusPublishRequest } from '@stainlex/core';
import { type IStorePublishOutcome, PublishResult, toSignUpSettings } from '@stainlex/status';
import { type Command, Option } from 'commander';

import { statusDefaultStatePath } from '../constants/status-command-defaults.constant.js';
import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusPublishCommandOptions } from '../interfaces/i-status-publish-command-options.js';
import type { IStatusPublishJsonReport } from '../interfaces/i-status-publish-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { loadStatusFile } from './load-status-file.function.js';
import { StatusEmergencyPublishService } from './status-emergency-publish.service.js';
import type { StatusEmergencyService } from './status-emergency.service.js';

/**
 * Adds `stainlex status publish` to the `status` group (F50, design appendix §C): one publish from the database, to the page's
 * own store or to another one.
 *
 * @remarks
 * From `status.yml` it takes `publicUrl`, and `publishTo` unless `--to` names the store. It minds no other fault of that file.
 */
export class StatusPublishCommandService {
  /**
   * @param diagnosticsReporterService - prints how it ended.
   * @param exitCodeService - maps the outcome to an exit code.
   * @param emergencyService - adds the flags for publishing without the admin.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
    private readonly emergencyService: StatusEmergencyService,
  ) {}

  /**
   * Adds `publish` with its flags.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for, and whose exit code it sets.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const publish = status
      .command('publish')
      .summary('Publish the page once, also to another store.')
      .description(
        'Publish your status page once from its database. The server does this by itself, so you need it only while the server is stopped, or to move the page: `--to` publishes the whole page to another store, with its old pages and images. With `--without-admin` it needs neither the database nor the host.',
      )
      .option('--to <store>', 'another store than publishTo: s3://bucket, gs://bucket or a folder')
      .option(
        '--allow-older',
        'with --to: publish also when the page of today cannot be read, so that nobody can tell whether this database is older',
      )
      .option('--dry-run', 'list what would change in the store, and write nothing')
      .option('--plain', 'leave out your own CSS, header and footer, when they hide the news')
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath);
    this.emergencyService
      .addStoreOptions(publish)
      .addOption(
        new Option(
          '--drill',
          'rehearse --without-admin: as --dry-run; leaves only the time of the drill in the store',
        ).conflicts('dryRun'),
      )
      .action(async (options: IStatusPublishCommandOptions, command: Command) => {
        const globalOptions = command.optsWithGlobals<ICliOptions>();
        const { config, debug, format } = globalOptions;
        if (options.withoutAdmin === true) {
          await new StatusEmergencyPublishService(
            this.diagnosticsReporterService,
            this.exitCodeService,
          ).publish({ ...globalOptions, ...options }, commandRun);
          return;
        }
        if (options.store !== undefined || options.drill === true) {
          throw new StatusCommandRefusedException(statusCommandWords.refusals.flagNeedsNoAdmin);
        }
        const request = await this.buildRequest(options, config, commandRun);
        const outcome = await (await commandRun.stainlexCore.loadStatus()).publish(request);
        commandRun.exitCode = this.exitCodeService.resolveStatusPublishExitCode(outcome);
        this.report(request, outcome, format, debug);
      });
  }

  /** Puts together what to publish, and where to. */
  private async buildRequest(
    { allowOlder, dryRun = false, plain = false, state, to }: IStatusPublishCommandOptions,
    configPath: string | undefined,
    commandRun: ICommandRun,
  ): Promise<IStatusPublishRequest> {
    const { startDirectory } = commandRun;
    const { config, diagnostics, directory, path } = await loadStatusFile(configPath, commandRun);
    const { publicUrl } = config;
    const storeAddress = to ?? config.publishTo;
    if (publicUrl === undefined || storeAddress === undefined) {
      const faults = diagnostics.map(({ message }) => message).join(' ');
      throw new StatusFileUnusableException(
        path,
        `Publishing needs its publicUrl, and publishTo unless you name a store with --to. ${faults}`,
      );
    }
    return {
      databasePath: resolve(startDirectory, state),
      publicUrl,
      signUp: toSignUpSettings(config),
      storeAddress,
      directory: to === undefined ? directory : startDirectory,
      isOtherStore: to !== undefined,
      ownStore: to === undefined ? null : toOwnStore(config.publishTo, directory),
      isOlderAllowed: allowOlder === true,
      isDryRun: dryRun,
      isPlain: plain,
    };
  }

  /** Prints how it ended: under `json` as {@link IStatusPublishJsonReport}. */
  private report(
    request: IStatusPublishRequest,
    outcome: IStorePublishOutcome,
    format: OutputFormat,
    isDebug: boolean,
  ): void {
    const { diagnosticsReporterService: reporter } = this;
    if (format === OutputFormat.json) {
      const report: IStatusPublishJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        storeAddress: request.storeAddress,
        ...outcome,
      };
      reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    outcome.diagnostics.forEach((diagnostic) =>
      reporter.writeErr(`${reporter.renderDiagnostic(diagnostic, isDebug)}\n`),
    );
    reporter.writeOut(`${describeOutcome(request, outcome).join('\n')}\n`);
  }
}

/** @returns the lines that say how it ended. */
function describeOutcome(
  { isOtherStore, isPlain, publicUrl, storeAddress }: IStatusPublishRequest,
  { copiedCount, plannedChanges, result }: IStorePublishOutcome,
): string[] {
  if (plannedChanges !== null) {
    return [
      ...plannedChanges.writtenKeys.map((key) => `Would write ${key}`),
      ...plannedChanges.deletedKeys.map((key) => `Would delete ${key}`),
      `Nothing was written to ${storeAddress}.`,
    ];
  }
  if (result === PublishResult.overtaken) return [`The page was not published to ${storeAddress}.`];
  const news =
    result === PublishResult.unchanged
      ? `The newest page is in ${storeAddress} already.`
      : `The page is published to ${storeAddress}.`;
  const plainNews = isPlain
    ? [
        'It is without your own CSS, header and footer. Clear those fields under Look and settings in the admin too, or the server brings them back within a minute.',
      ]
    : [];
  return isOtherStore
    ? [
        `${news} ${String(copiedCount)} old pages and images were copied.`,
        ...plainNews,
        `Now let ${publicUrl} show that store, set publishTo in status.yml to it, and start the server again.`,
      ]
    : [news, ...plainNews];
}

/** @returns the store the status file names, which the page leaves; `null` when it names none. */
function toOwnStore(
  address: string | undefined,
  directory: string,
): IStatusPublishRequest['ownStore'] {
  return address === undefined ? null : { address, directory };
}
