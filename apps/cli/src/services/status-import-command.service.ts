import { resolve } from 'node:path';

import {
  cliResultSchemaVersion,
  type IImportReport,
  type IImportResult,
  type IStatusImportOutcome,
  type IStatusImportRequest,
} from '@stainlex/core';
import { type Command, Option } from 'commander';

import { statusDefaultStatePath } from '../constants/status-command-defaults.constant.js';
import {
  statusImportCommandWords,
  type StatusImportSource,
} from '../constants/status-import-command-words.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusImportCommandWords } from '../interfaces/i-status-import-command-words.js';
import type { IStatusImportCommandOptions } from '../interfaces/i-status-import-command-options.js';
import type {
  IStatusImportJsonReport,
  StatusImportJsonLine,
} from '../interfaces/i-status-import-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { loadStatusFile } from './load-status-file.function.js';
import { runStatusAction } from './run-status-action.function.js';

const words = {
  stopped:
    'Stopped before the end. Nothing is lost: run the same command again, and it goes on from there.',
  dryRun:
    'Nothing was changed. Run it again without --dry-run within an hour, and it need not read again.',
  question:
    'Nothing was changed. Run it again with --old-subscribers keep, or with --old-subscribers ask.',
};

/**
 * Adds `stainlex status import statuspage` and `stainlex status import instatus` to the `status` group (F50, design appendix §C): the
 * move from another service in one command, with the report of the admin's screen.
 *
 * @remarks
 * It works on the database file, also beside a running server. The key comes from the variable of the service and from nowhere else.
 */
export class StatusImportCommandService {
  /** @param reporter - prints the report, and on stderr how far it is. */
  constructor(private readonly reporter: DiagnosticsReporterService) {}

  /**
   * Adds `import` with a command for each service. They differ only in their words.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for, and whose signal stops it.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const group = status
      .command('import')
      .summary('Import a status page from another product.')
      .description('Import a status page from another product. Run it on the host.');
    for (const [source, sourceWords] of Object.entries(statusImportCommandWords)) {
      this.registerSource(group, source as StatusImportSource, sourceWords, commandRun);
    }
  }

  private registerSource(
    group: Command,
    source: StatusImportSource,
    { description, oldSubscribers, start, summary }: IStatusImportCommandWords,
    commandRun: ICommandRun,
  ): void {
    group
      .command(source)
      .summary(summary)
      .description(description)
      .option('--page <id>', 'the page to import, when the account has several')
      .option('--dry-run', 'say what would come over, and change nothing')
      .addOption(
        new Option('--old-subscribers <keep|ask>', oldSubscribers).choices(['keep', 'ask']),
      )
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .action(async (options: IStatusImportCommandOptions, command: Command) => {
        await runStatusAction(command, commandRun, this.reporter, async () => {
          const { config, format } = command.optsWithGlobals<ICliOptions>();
          const request = await this.buildRequest(source, options, config, commandRun);
          this.reporter.writeErr(`${start}\n`);
          const status = await commandRun.stainlexCore.loadStatus();
          const outcome = await status.importPage(request, commandRun.interruptSignal);
          this.report(outcome, request, format, commandRun);
        });
      });
  }

  /** Puts together what to import. The public store keeps the images, so `status.yml` has to name it. */
  private async buildRequest(
    source: StatusImportSource,
    {
      dryRun: isDryRun = false,
      oldSubscribers = undefined,
      page,
      state,
    }: IStatusImportCommandOptions,
    configPath: string | undefined,
    commandRun: ICommandRun,
  ): Promise<IStatusImportRequest> {
    const { config, diagnostics, directory, path } = await loadStatusFile(configPath, commandRun);
    const { publishTo } = config;
    if (publishTo === undefined) {
      const faults = diagnostics.map(({ message }) => message).join(' ');
      throw new StatusFileUnusableException(path, `The import needs its publishTo. ${faults}`);
    }
    return {
      source,
      databasePath: resolve(commandRun.startDirectory, state),
      ...{ storeAddress: publishTo, directory, isDryRun },
      pageId: page ?? null,
      oldSubscribers: oldSubscribers ?? null,
      onProgress: (line) => this.reporter.writeErr(`${line}\n`),
    };
  }

  /** Prints how it ended: under `json` as {@link IStatusImportJsonReport}. */
  private report(
    { report, result, text }: IStatusImportOutcome,
    { isDryRun }: IStatusImportRequest,
    format: OutputFormat,
    commandRun: ICommandRun,
  ): void {
    if (report === null) {
      commandRun.exitCode = ExitCode.failed;
      this.reporter.writeErr(`${words.stopped}\n`);
      return;
    }
    const isQuestionOpen = result === null && !isDryRun;
    if (isQuestionOpen) commandRun.exitCode = ExitCode.failed;
    if (format === OutputFormat.json) {
      this.reporter.writeOut(toJsonReport(report, result));
      return;
    }
    this.reporter.writeOut(text);
    if (result === null) {
      this.reporter.writeOut(`${isQuestionOpen ? words.question : words.dryRun}\n`);
    }
  }
}

/** @returns lines without what only the screen has use for. */
function toJsonLines(lines: IImportReport['lines']): readonly StatusImportJsonLine[] {
  return lines.map(({ doneText: _doneText, release: _release, ...line }) => line);
}

/** @returns the JSON document: of what the import did, or of what it would do. */
function toJsonReport(report: IImportReport, result: IImportResult | null): string {
  const { pageName, peopleGap, question, source } = report;
  const plan = { lines: report.lines, added: [], refreshed: [], problems: [], otherPages: [] };
  const { added, lines, otherPages, problems, refreshed } = result ?? plan;
  const document: IStatusImportJsonReport = {
    ...{ schemaVersion: cliResultSchemaVersion, isRecorded: result !== null, pageName },
    ...(source === undefined ? {} : { source }),
    ...(peopleGap === undefined ? {} : { subscribers: peopleGap }),
    ...{ lines: toJsonLines(lines), added: toJsonLines(added), refreshed: toJsonLines(refreshed) },
    ...{ problems, otherPages, question: result === null ? question : null },
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}
