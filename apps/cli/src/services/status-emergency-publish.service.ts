import {
  cliResultSchemaVersion,
  type IStatusEmergencyPublishOutcome,
  type IStatusEmergencyPublishRequest,
} from '@stainlex/core';
import type { IDiagnostic } from '@stainlex/diagnostics';
import { drillRecordKey, type IStoreChanges, PublishResult } from '@stainlex/status';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusEmergencyPublishJsonReport } from '../interfaces/i-status-emergency-publish-json-report.js';
import type { IStatusPublishCommandOptions } from '../interfaces/i-status-publish-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { loadStatusFile } from './load-status-file.function.js';
import { resolveStatusStore } from './resolve-status-store.function.js';

/** Which store is published to, and from where the page comes when it moves. */
type PublishPlace = Pick<
  IStatusEmergencyPublishRequest,
  'storeAddress' | 'directory' | 'movedFrom' | 'publishArguments'
>;

/**
 * Runs `stainlex status publish --without-admin` (F50, design part 1 §5.4): it puts on the page what is on record, or moves the
 * page to a new store. It needs neither the database nor the admin.
 */
export class StatusEmergencyPublishService {
  /**
   * @param reporter - prints how it ended.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly reporter: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Publishes the page.
   *
   * @param options - the flags.
   * @param commandRun - the run, whose exit code it sets.
   */
  async publish(
    options: IStatusPublishCommandOptions & ICliOptions,
    commandRun: ICommandRun,
  ): Promise<void> {
    const { debug, dryRun = false, drill = false, format, plain = false } = options;
    const place = await this.findPlace(options, commandRun);
    const notes: IDiagnostic[] = [];
    const outcome = await (
      await commandRun.stainlexCore.loadStatus()
    ).publishWithoutAdmin({
      ...place,
      isDryRun: dryRun || drill,
      isDrill: drill,
      isPlain: plain,
      commandArguments: commandRun.commandArguments,
      onDiagnostic: (diagnostic) => notes.push(diagnostic),
    });
    const diagnostics = [...notes, ...outcome.diagnostics];
    commandRun.exitCode = this.exitCodeService.resolveStatusPublishExitCode(outcome);
    if (format === OutputFormat.json) {
      this.reportJson(place.storeAddress, { ...outcome, diagnostics });
      return;
    }
    diagnostics.forEach((diagnostic) =>
      this.reporter.writeErr(`${this.reporter.renderDiagnostic(diagnostic, debug)}\n`),
    );
    this.reporter.writeOut(`${describeOutcome(place, outcome, plain).join('\n')}\n`);
  }

  /** Finds the store, and the public address when the page moves. */
  private async findPlace(
    { config: configPath, store, to }: IStatusPublishCommandOptions & ICliOptions,
    commandRun: ICommandRun,
  ): Promise<PublishPlace> {
    const publishArguments = ['status', 'publish', '--without-admin'];
    if (to === undefined) {
      const { storeArguments, ...choice } = await resolveStatusStore(store, configPath, commandRun);
      return {
        ...choice,
        movedFrom: null,
        publishArguments: [...publishArguments, ...storeArguments],
      };
    }
    const { refusals } = statusCommandWords;
    if (store !== undefined) throw new StatusCommandRefusedException(refusals.moveNeedsNoStore);
    const { config, diagnostics, directory, path } = await loadStatusFile(configPath, commandRun);
    const { publicUrl = null, publishTo = null } = config;
    if (publicUrl === null && publishTo === null) {
      const faults = diagnostics.map(({ message }) => message);
      throw new StatusFileUnusableException(path, [refusals.moveNeedsAddress, ...faults].join(' '));
    }
    const movedFrom = { publicUrl, storeAddress: publishTo, directory };
    return {
      ...{ storeAddress: to, directory: commandRun.startDirectory, movedFrom },
      publishArguments: [...publishArguments, '--store', to],
    };
  }

  private reportJson(
    storeAddress: string,
    { page, ...outcome }: IStatusEmergencyPublishOutcome,
  ): void {
    const report: IStatusEmergencyPublishJsonReport = {
      ...{ schemaVersion: cliResultSchemaVersion, storeAddress },
      ...{ publicAddress: page?.page.url ?? null, overallStatus: page?.overallStatus ?? null },
      ...outcome,
    };
    this.reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
  }
}

/** @returns the lines that say how it ended. */
function describeOutcome(
  place: PublishPlace,
  outcome: IStatusEmergencyPublishOutcome,
  isPlain: boolean,
): string[] {
  const { overall, publish, waiting } = statusCommandWords;
  const { movedFrom, storeAddress } = place;
  const { drill, page, plannedChanges, result, waitingFileIds } = outcome;
  if (plannedChanges !== null) return describePlan(storeAddress, plannedChanges, drill !== null);
  if (result === PublishResult.overtaken || page === null) return [publish.overtaken(storeAddress)];
  const news =
    movedFrom === null
      ? [describeOwnPage(result, page.page.url)]
      : describeMove(storeAddress, outcome, page.page.url);
  const waitingLines = waitingFileIds.length === 0 ? [] : [waiting(waitingFileIds.join(', '))];
  const plainLines = isPlain ? [publish.plain] : [];
  return [...news, ...plainLines, overall(page.overallStatus), ...waitingLines];
}

/** @returns what a dry run or a drill found out. */
function describePlan(
  storeAddress: string,
  { deletedKeys, writtenKeys }: IStoreChanges,
  isDrill: boolean,
): string[] {
  const { drill, drillKey, publish } = statusCommandWords;
  return [
    ...writtenKeys.map((key) => publish.wouldWrite(key)),
    ...deletedKeys.map((key) => publish.wouldDelete(key)),
    ...(isDrill ? [drill, drillKey(drillRecordKey)] : [publish.nothingWritten(storeAddress)]),
  ];
}

/** @returns where the page is now, where it came from and what to do next. */
function describeMove(
  storeAddress: string,
  { copiedCount, copiedFrom }: IStatusEmergencyPublishOutcome,
  publicAddress: string,
): string[] {
  const { publish } = statusCommandWords;
  return [
    publish.published(storeAddress),
    copiedFrom === null ? publish.notCopied : publish.copied(copiedCount, copiedFrom),
    publish.moved(publicAddress),
  ];
}

/** @returns whether the page had something new to show. */
function describeOwnPage(result: PublishResult, address: string): string {
  const { published, unchanged } = statusCommandWords.publish;
  return result === PublishResult.unchanged ? unchanged(address) : published(address);
}
