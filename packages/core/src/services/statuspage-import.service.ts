import { type IStatuspageImportTools, OldSubscriberChoice } from '@stainlex/status-server';

import { StatuspageKeyRefusedException } from '../exceptions/statuspage-key-refused.exception.js';
import { StatuspagePageUnclearException } from '../exceptions/statuspage-page-unclear.exception.js';
import type {
  IStatuspageImportOutcome,
  IStatuspageImportRequest,
} from '../interfaces/i-statuspage-import-request.js';
import type { IStatuspageImportServiceParts } from '../interfaces/i-statuspage-import-service-parts.js';

/** What a key of Statuspage can be: one word that fits into a header. */
const keyPattern = /^[\x21-\x7e]+$/;

/** How often the command says how far it is. */
const progressMs = 15_000;

/** How old a finished reading may be to be used again: time enough to read the output of `--dry-run`. */
const finishedKeptMs = 3_600_000;

const stopped: IStatuspageImportOutcome = { report: null, result: null, text: '' };

/** Imports a page from Atlassian Statuspage on the host, beside a running server or without one (F50, design part 3 §13). */
export class StatuspageImportService {
  /** @param parts - the admin's module and the adapters. */
  constructor(private readonly parts: IStatuspageImportServiceParts) {}

  /**
   * Reads the page, and imports it unless it is a dry run.
   *
   * @param request - which page, and where to.
   * @param signal - stops it; what was read or written stays.
   * @returns how it ended.
   * @throws {StatuspageKeyRefusedException} when there is no key that can be sent.
   * @throws {StatuspagePageUnclearException} when the account has several pages and none was named.
   */
  async import(
    request: IStatuspageImportRequest,
    signal: AbortSignal,
  ): Promise<IStatuspageImportOutcome> {
    const apiKey = this.parts.readKey()?.trim() ?? '';
    if (!keyPattern.test(apiKey)) throw new StatuspageKeyRefusedException(apiKey !== '');
    const { databasePath, directory, storeAddress } = request;
    const { guardedFetch, httpRequester, openDatabase, pageStoreService } = this.parts;
    const publishTarget = pageStoreService.open(storeAddress, directory, () => undefined);
    const database = await openDatabase(databasePath);
    try {
      const tools = this.parts.serverModule.createStatuspageImportTools({
        ...{ store: this.parts.statusModule.createStore(database), publishTarget },
        ...{ guardedFetch, httpRequester },
        // An image that was not kept stands in the report.
        reportFailure: () => undefined,
      });
      const importId = await this.read(tools, apiKey, request, signal);
      return importId === null ? stopped : await this.write(tools, importId, request, signal);
    } finally {
      database.close();
    }
  }

  /** Reads the page, and says how far it is. @returns the import; `null` after a stop. */
  private async read(
    { describeProgress, readings }: IStatuspageImportTools,
    apiKey: string,
    { onProgress, pageId }: IStatuspageImportRequest,
    signal: AbortSignal,
  ): Promise<string | null> {
    const tellProgress = async (): Promise<void> => {
      const line = await describeProgress();
      if (line !== null) onProgress(line);
    };
    const telling = setInterval(() => void tellProgress().catch(() => undefined), progressMs);
    try {
      const reading = await readings.read({
        ...{ apiKey, pageId, signal, finishedKeptMs },
        choosePage: (pages) => Promise.reject(new StatuspagePageUnclearException(pages)),
      });
      return reading?.isComplete === true ? reading.importId : null;
    } finally {
      clearInterval(telling);
    }
  }

  private async write(
    { describeReport, describeResult, previews, writer }: IStatuspageImportTools,
    importId: string,
    { isDryRun, oldSubscribers }: IStatuspageImportRequest,
    signal: AbortSignal,
  ): Promise<IStatuspageImportOutcome> {
    const report = await previews.createReport(importId);
    if (report === null) return stopped;
    const isQuestionOpen = report.question !== null && oldSubscribers === null;
    if (isDryRun || isQuestionOpen) return { report, result: null, text: describeReport(report) };
    const choice = oldSubscribers === null ? null : OldSubscriberChoice[oldSubscribers];
    const result = await writer.write(importId, choice, signal);
    return result === null ? stopped : { report, result, text: describeResult(result) };
  }
}
