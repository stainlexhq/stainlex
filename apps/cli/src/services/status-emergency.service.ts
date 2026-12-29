import { cliResultSchemaVersion } from '@stainlex/core';
import type { IDiagnostic } from '@stainlex/diagnostics';
import {
  type EmergencyPublishService,
  type ICommandZones,
  type ISiteModel,
  ModelTooNewException,
  PublishResult,
  toShellLine,
} from '@stainlex/status';
import type { Command } from 'commander';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusChangeJsonReport } from '../interfaces/i-status-change-json-report.js';
import type { IStatusChangePlan, StatusChangePlanner } from '../interfaces/i-status-change-plan.js';
import type { IStatusChangeResult } from '../interfaces/i-status-change-result.js';
import type { IStatusStoreChoice } from '../interfaces/i-status-store-choice.js';
import type { IStatusWriteCommandOptions } from '../interfaces/i-status-write-command-options.js';
import {
  describeOnPage,
  findChangeSubject,
  listChangeNotes,
  listNextCommands,
} from './describe-status-change.function.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { resolveStatusStore } from './resolve-status-store.function.js';

/** The store of one command, opened without the admin. */
interface IOpenedStore extends IStatusStoreChoice {
  /** Writes to it. */
  publisher: EmergencyPublishService;
  /** What a person should know of it. */
  diagnostics: readonly IDiagnostic[];
  /** The line that publishes what is on record already. */
  publishLine: string;
}

/** A change, and what came of it. */
interface IReportedChange {
  plan: IStatusChangePlan;
  result: IStatusChangeResult;
  store: IOpenedStore;
}

/**
 * Runs the commands that change the status page with `--without-admin` (F50, design part 1 §5.4): it finds the store, lets the
 * command work out its change from the page, writes it and says what readers see now.
 */
export class StatusEmergencyService {
  /** @param reporter - prints what came of it. */
  constructor(private readonly reporter: DiagnosticsReporterService) {}

  /**
   * Adds the flags every command that changes the page has.
   *
   * @param command - the command.
   * @returns the same command.
   */
  addWriteOptions(command: Command): Command {
    return this.addStoreOptions(command)
      .option('--dry-run', 'show what readers would see, and write nothing')
      .option('--drill', 'rehearse --without-admin: all of it but the writing')
      .option('--tell <whom>', 'whom to email; needs the admin');
  }

  /**
   * Adds the flags that name the store.
   *
   * @param command - the command.
   * @returns the same command.
   */
  addStoreOptions(command: Command): Command {
    return command
      .option(
        '--without-admin',
        "write to the page's store directly, while the admin is down; needs only the store's key",
      )
      .option(
        '--store <store>',
        'with --without-admin: the store, in place of publishTo of status.yml',
      );
  }

  /**
   * Makes a change.
   *
   * @param command - the command that was run, with its flags.
   * @param commandRun - the run, whose exit code it sets.
   * @param plan - works out the change from the page.
   */
  async change(
    command: Command,
    commandRun: ICommandRun,
    plan: StatusChangePlanner,
  ): Promise<void> {
    const options = command.optsWithGlobals<IStatusWriteCommandOptions & ICliOptions>();
    if (options.tell !== undefined) {
      throw new StatusCommandRefusedException(statusCommandWords.refusals.tell);
    }
    const store = await this.openStore(options, commandRun);
    const changePlan = plan(await store.publisher.readPage());
    const isPretty = options.format !== OutputFormat.json;
    if (isPretty) {
      store.diagnostics.forEach((diagnostic) => this.reportDiagnostic(diagnostic, options.debug));
      changePlan.readBack.forEach((line) => this.reporter.writeOut(`${line}\n`));
    }
    const result = await this.write(store.publisher, changePlan, options);
    commandRun.exitCode = isShown(result) ? ExitCode.success : ExitCode.failed;
    const change = { plan: changePlan, result, store };
    if (isPretty) this.reportText(change, options);
    else this.reportJson(change);
  }

  /**
   * Opens the store of a command.
   *
   * @param options - the flags.
   * @param commandRun - the run.
   * @returns the store.
   * @throws {StatusCommandRefusedException} without `--without-admin`.
   */
  async openStore(
    { config, store, withoutAdmin }: IStatusWriteCommandOptions & ICliOptions,
    commandRun: ICommandRun,
  ): Promise<IOpenedStore> {
    if (withoutAdmin !== true) {
      throw new StatusCommandRefusedException(statusCommandWords.refusals.adminNeeded);
    }
    const choice = await resolveStatusStore(store, config, commandRun);
    const { directory, storeAddress, storeArguments } = choice;
    const publishArguments = ['status', 'publish', '--without-admin', ...storeArguments];
    const diagnostics: IDiagnostic[] = [];
    const publisher = await commandRun.stainlexCore.status.openEmergencyPublisher({
      ...{ storeAddress, directory, publishArguments },
      commandArguments: commandRun.commandArguments,
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });
    const publishLine = toShellLine('stainlex', ...publishArguments);
    return { ...choice, publisher, diagnostics, publishLine };
  }

  /** Writes the change, or finds out what it would do. */
  private async write(
    publisher: EmergencyPublishService,
    { change, incidentId }: IStatusChangePlan,
    { drill = false, dryRun = false }: IStatusWriteCommandOptions,
  ): Promise<IStatusChangeResult> {
    const request = { change, incidentId };
    if (drill || dryRun) {
      const { keys, ...rehearsal } = await publisher.rehearse(request);
      return { ...rehearsal, plannedKeys: keys, publication: null, failure: null };
    }
    const outcome = await publisher.write(request);
    const { page = null, waitingFileIds = [] } = outcome.publication ?? {};
    return { ...outcome, page, waitingFileIds, plannedKeys: null };
  }

  private reportDiagnostic(diagnostic: IDiagnostic, isDebug: boolean): void {
    this.reporter.writeErr(`${this.reporter.renderDiagnostic(diagnostic, isDebug)}\n`);
  }

  private reportText(
    { result, store }: IReportedChange,
    { debug, drill = false }: IStatusWriteCommandOptions & ICliOptions,
  ): void {
    const { file, page, plannedKeys, publicAddress, publication, waitingFileIds } = result;
    const words = statusCommandWords;
    publication?.diagnostics.forEach((diagnostic) => this.reportDiagnostic(diagnostic, debug));
    if (!isShown(result) || page === null) {
      const lines = [words.onRecord, ...describeFailure(result, store.publishLine)];
      this.reporter.writeErr(`${lines.join('\n')}\n`);
      this.reporter.writeOut(`${words.willBeAt(publicAddress)}\n`);
      return;
    }
    const onPage = describeOnPage(file, page).map((line) => `  ${line.replaceAll('\n', '\n  ')}`);
    if (plannedKeys !== null) {
      const planned = plannedKeys.map((key) => `  ${key}`);
      const drillLines = [words.drill, words.drillWould, ...planned, words.drillKey, words.drillPage];
      this.printLines([...(drill ? drillLines : [words.dryRun]), ...onPage]);
      return;
    }
    const next = listNextCommands(file, page, store.storeArguments);
    this.printLines([
      ...[words.published(publicAddress), ...onPage],
      ...listChangeNotes(file, page, waitingFileIds),
      ...(next.length === 0 ? [] : [words.next, ...next.map((line) => `  ${line}`)]),
    ]);
  }

  private printLines(lines: readonly string[]): void {
    this.reporter.writeOut(`${lines.join('\n')}\n`);
  }

  private reportJson({ plan, result, store }: IReportedChange): void {
    const { file, page, plannedKeys, publicAddress, publication, waitingFileIds } = result;
    const isPublished = plannedKeys === null && isShown(result);
    const subject = page === null ? null : findChangeSubject(file, page);
    const report: IStatusChangeJsonReport = {
      schemaVersion: cliResultSchemaVersion,
      storeAddress: store.storeAddress,
      ...{ isRecorded: plannedKeys === null, isPublished },
      ...{ result: publication?.result ?? null, publicAddress, change: file },
      readBack: plan.readBack,
      ...{ event: subject?.event ?? null, components: subject?.components ?? [] },
      overallStatus: page?.overallStatus ?? null,
      notes: page === null || !isPublished ? [] : listChangeNotes(file, page, waitingFileIds),
      ...{ plannedKeys, waitingFileIds },
      error: isShown(result) ? null : describeFailure(result, store.publishLine).join(' '),
      diagnostics: [...store.diagnostics, ...(publication?.diagnostics ?? [])],
    };
    this.reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
  }
}

/**
 * @param page - the page.
 * @returns the zones the times of a command are read and written back in.
 */
export function readCommandZones({ page }: ISiteModel): ICommandZones {
  const { timeZone: ownZoneId } = new Intl.DateTimeFormat().resolvedOptions();
  return { pageZoneId: page.timeZone, ownZoneId };
}

/** @returns whether readers see the change, or would. */
function isShown({ file, plannedKeys, publication, waitingFileIds }: IStatusChangeResult): boolean {
  if (plannedKeys !== null) return true;
  const isPublished = publication !== null && publication.result !== PublishResult.overtaken;
  return isPublished && !waitingFileIds.includes(file.id);
}

/** @returns why readers do not see a change that is on record, and what to do. */
function describeFailure(
  { failure, file, waitingFileIds }: IStatusChangeResult,
  publishLine: string,
): string[] {
  const words = statusCommandWords;
  if (waitingFileIds.includes(file.id)) return [words.notFitting];
  const reason = failure?.message ?? words.overtaken;
  // Then the reason names the line to run, with the other version.
  const isTooOld = failure instanceof ModelTooNewException;
  return [`${words.notShown} ${reason}`, ...(isTooOld ? [] : [words.toShow(publishLine)])];
}
