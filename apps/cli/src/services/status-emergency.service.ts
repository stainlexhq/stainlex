import type { IDiagnostic } from '@stainlex/diagnostics';
import {
  type EmergencyPublishService,
  type ICommandZones,
  type ISiteModel,
  PublishFailedException,
  toShellLine,
} from '@stainlex/status';
import { type Command, Option } from 'commander';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import { StatusPageUnreadableException } from '../exceptions/status-page-unreadable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type {
  IReportedStatusChange,
  IReportedStatusStore,
} from '../interfaces/i-reported-status-change.js';
import type { IStatusChangePlan, StatusChangePlanner } from '../interfaces/i-status-change-plan.js';
import type { IStatusChangeResult } from '../interfaces/i-status-change-result.js';
import type { IStatusWriteCommandOptions } from '../interfaces/i-status-write-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import {
  describeShownChange,
  describeUnshownChange,
  isChangeShown,
  toChangeJsonReport,
} from './report-status-change.function.js';
import { resolveStatusStore } from './resolve-status-store.function.js';

/** The store of one command, opened without the admin. */
interface IOpenedStore extends IReportedStatusStore {
  /** Writes to it. */
  publisher: EmergencyPublishService;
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
      .addOption(
        new Option(
          '--drill',
          'rehearse --without-admin: all of it but the change; leaves only the time of the drill in the store',
        ).conflicts('dryRun'),
      )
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
    const changePlan = plan(await this.readPage(store));
    if (options.format !== OutputFormat.json) {
      store.diagnostics.forEach((diagnostic) => this.reportDiagnostic(diagnostic, options.debug));
      changePlan.readBack.forEach((line) => this.reporter.writeOut(`${line}\n`));
    }
    const result = await this.write(store.publisher, changePlan, options);
    commandRun.exitCode = isChangeShown(result) ? ExitCode.success : ExitCode.failed;
    this.reportChange({ readBack: changePlan.readBack, result, store }, options);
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
    return { storeAddress, storeArguments, publisher, diagnostics, publishLine };
  }

  /**
   * Reads the page of a store that was opened.
   *
   * @param store - the store.
   * @returns the page as it is now.
   * @throws {StatusPageUnreadableException} when the store fails, or holds no page.
   */
  async readPage({ publisher, storeAddress }: IOpenedStore): Promise<ISiteModel> {
    try {
      return await publisher.readPage();
    } catch (error) {
      if (!(error instanceof PublishFailedException)) throw error;
      throw new StatusPageUnreadableException(storeAddress, error.action, error.reason);
    }
  }

  /** Writes the change, or finds out what it would do. */
  private async write(
    publisher: EmergencyPublishService,
    { change, incidentId }: IStatusChangePlan,
    { drill, dryRun }: IStatusWriteCommandOptions,
  ): Promise<IStatusChangeResult> {
    const request = { change, incidentId };
    if (drill === true || dryRun === true) {
      const { keys, ...rehearsal } = await publisher.rehearse(request);
      const record = drill === true ? await publisher.recordDrill() : null;
      const planned = { ...rehearsal, plannedKeys: keys, drill: record };
      return { ...planned, publication: null, failure: null };
    }
    const outcome = await publisher.write(request);
    const { page = null, waitingFileIds = [] } = outcome.publication ?? {};
    return { ...outcome, page, waitingFileIds, plannedKeys: null, drill: null };
  }

  private reportDiagnostic(diagnostic: IDiagnostic, isDebug: boolean): void {
    this.reporter.writeErr(`${this.reporter.renderDiagnostic(diagnostic, isDebug)}\n`);
  }

  /** Prints a change and what came of it. */
  private reportChange(
    change: IReportedStatusChange,
    { debug, format }: IStatusWriteCommandOptions & ICliOptions,
  ): void {
    if (format === OutputFormat.json) {
      const report = toChangeJsonReport(change);
      this.reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    const { page, publicAddress, publication } = change.result;
    publication?.diagnostics.forEach((diagnostic) => this.reportDiagnostic(diagnostic, debug));
    if (page !== null && isChangeShown(change.result)) {
      const lines = describeShownChange(change, page);
      this.reporter.writeOut(`${lines.join('\n')}\n`);
      return;
    }
    this.reporter.writeErr(`${describeUnshownChange(change).join('\n')}\n`);
    this.reporter.writeOut(`${statusCommandWords.willBeAt(publicAddress)}\n`);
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
