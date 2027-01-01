import {
  findImportKeyFault,
  ImportSource,
  type IStatusImportTools,
  OldSubscriberChoice,
} from '@stainlex/status-server';

import { ImportKeyRefusedException } from '../exceptions/import-key-refused.exception.js';
import { ImportPageUnclearException } from '../exceptions/import-page-unclear.exception.js';
import type {
  IStatusImportOutcome,
  IStatusImportRequest,
} from '../interfaces/i-status-import-request.js';
import type { IStatusImportServiceParts } from '../interfaces/i-status-import-service-parts.js';

/** How often the command says how far it is. */
const progressMs = 15_000;

/** How old a finished reading may be to be used again: time enough to read the output of `--dry-run`. */
const finishedKeptMs = 3_600_000;

const stopped: IStatusImportOutcome = { report: null, result: null, text: '' };

/** Imports a page from another service on the host, beside a running server or without one (F50, design part 3 §13). */
export class StatusImportService {
  /** @param parts - the admin's module and the adapters. */
  constructor(private readonly parts: IStatusImportServiceParts) {}

  /**
   * Reads the page, and imports it unless it is a dry run.
   *
   * @param request - from where, which page, and where to.
   * @param signal - stops it; what was read or written stays.
   * @returns how it ended.
   * @throws {ImportKeyRefusedException} when there is no key that can be sent.
   * @throws {ImportPageUnclearException} when the account has several pages and none was named.
   */
  async import(request: IStatusImportRequest, signal: AbortSignal): Promise<IStatusImportOutcome> {
    const source = ImportSource[request.source];
    const apiKey = this.parts.readKey(source)?.trim() ?? '';
    const fault = findImportKeyFault(source, apiKey);
    if (fault !== null) throw new ImportKeyRefusedException(source, fault);
    const { databasePath, directory, storeAddress } = request;
    const { guardedFetch, httpRequester, openDatabase, pageStoreService } = this.parts;
    const publishTarget = pageStoreService.open(storeAddress, directory, () => undefined);
    const database = await openDatabase(databasePath);
    try {
      const tools = this.parts.serverModule.createStatusImportTools({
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
    { describePeopleGap, describeProgress, readings }: IStatusImportTools,
    apiKey: string,
    { onProgress, pageId, source: sourceName }: IStatusImportRequest,
    signal: AbortSignal,
  ): Promise<string | null> {
    const source = ImportSource[sourceName];
    let isGapTold = false;
    const tellProgress = async (): Promise<void> => {
      const gap = isGapTold ? null : await describePeopleGap();
      // Another look may have begun meanwhile.
      if (gap !== null && !isGapTold) {
        isGapTold = true;
        onProgress(gap);
      }
      const line = await describeProgress();
      if (line !== null) onProgress(line);
    };
    const telling = setInterval(() => void tellProgress().catch(() => undefined), progressMs);
    try {
      const reading = await readings.read({
        ...{ source, apiKey, pageId, signal, finishedKeptMs },
        choosePage: (pages) => Promise.reject(new ImportPageUnclearException(source, pages)),
      });
      return reading?.isComplete === true ? reading.importId : null;
    } finally {
      clearInterval(telling);
    }
  }

  private async write(
    { describeReport, describeResult, previews, writer }: IStatusImportTools,
    importId: string,
    { isDryRun, oldSubscribers }: IStatusImportRequest,
    signal: AbortSignal,
  ): Promise<IStatusImportOutcome> {
    const report = await previews.createReport(importId);
    if (report === null) return stopped;
    const isQuestionOpen = report.question !== null && oldSubscribers === null;
    if (isDryRun || isQuestionOpen) return { report, result: null, text: describeReport(report) };
    const choice = oldSubscribers === null ? null : OldSubscriberChoice[oldSubscribers];
    const result = await writer.write(importId, choice, signal);
    return result === null ? stopped : { report, result, text: describeResult(result) };
  }
}
