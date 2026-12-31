import type { IStatusReader } from '@stainlex/status';

import { importObstacleWords } from '../constants/import-report-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { StatuspageProblem } from '../enums/statuspage-problem.enum.js';
import { ImportRefusedException } from '../exceptions/import-refused.exception.js';
import { StatuspageUnreadableException } from '../exceptions/statuspage-unreadable.exception.js';
import type { IImportReading } from '../interfaces/i-import-reading.js';
import type { IAccountPage, IAccountReadingRequest } from '../interfaces/i-import-run.js';
import { isUsableId } from './import-id.function.js';
import type { ImportReaderService } from './import-reader.service.js';
import type { ImportStagingService } from './import-staging.service.js';
import { readPage } from './read-page.function.js';
import type { StatuspageAccountService } from './statuspage-account.service.js';

/** Finds the page of an account that is to be imported, and reads it: what the screen and the command have in common (F50, task 1808). */
export class ImportReadingService {
  /**
   * @param accounts - knows the pages of the account.
   * @param pageReader - reads one of them.
   * @param staging - keeps the others, to be offered for the status hub.
   * @param reader - knows the page here, which an earlier import gave the id it has there.
   */
  constructor(
    private readonly accounts: Pick<StatuspageAccountService, 'listPages'>,
    private readonly pageReader: Pick<ImportReaderService, 'read'>,
    private readonly staging: Pick<ImportStagingService, 'save'>,
    private readonly reader: IStatusReader,
  ) {}

  /**
   * Reads the page. A page that only some people may read is refused at once, and not after an hour of reading.
   *
   * @param request - the key, and which page.
   * @returns the import; `null` when nobody said which page it is, or after a stop before that.
   * @throws {ImportRefusedException} when only some people may read the page, or its id can be none here.
   * @throws {ImportUnderWayException} when another import runs.
   * @throws {StatuspageUnreadableException} when Statuspage cannot be read, or has no such page.
   */
  async read(request: IAccountReadingRequest): Promise<IImportReading | null> {
    const { apiKey, finishedKeptMs, signal } = request;
    const pages = await this.listPages(request);
    if (pages === null) return null;
    const page = await this.findPage(pages, request);
    if (page === null) return null;
    if (page.isPrivate) throw new ImportRefusedException(importObstacleWords.privatePage);
    if (!isUsableId(page.id)) throw new ImportRefusedException(importObstacleWords.unusableId);
    const reading = await this.pageReader.read({
      ...{ pageId: page.id, apiKey, signal, finishedKeptMs },
    });
    const others = pages.filter(({ id, isPrivate }) => id !== page.id && !isPrivate);
    if (reading.isComplete) await this.keepOthers(reading.importId, others);
    return reading;
  }

  /** @returns the pages of the account; `null` after a stop. */
  private async listPages({
    apiKey,
    signal,
  }: IAccountReadingRequest): Promise<readonly IAccountPage[] | null> {
    try {
      return await this.accounts.listPages({ apiKey, signal });
    } catch (error) {
      if (signal.aborted) return null;
      throw error;
    }
  }

  /** @returns the wanted page, the only one or the one that is here already; else the one that a person chooses. */
  private async findPage(
    pages: readonly IAccountPage[],
    { choosePage, pageId }: IAccountReadingRequest,
  ): Promise<IAccountPage | null> {
    const wantedId = pageId ?? (await readPage(this.reader))?.id;
    const wanted = pages.find(({ id }) => id === wantedId);
    if (wanted !== undefined) return wanted;
    if (pageId !== null) {
      throw new StatuspageUnreadableException(StatuspageProblem.pageMissing, '/pages', 200);
    }
    const [first, ...others] = pages;
    if (first === undefined) {
      throw new StatuspageUnreadableException(StatuspageProblem.accountEmpty, '/pages', 200);
    }
    // One that cannot be imported is not offered.
    const usable = pages.filter(({ id }) => isUsableId(id));
    return others.length === 0 || usable.length === 0 ? first : choosePage(usable);
  }

  private async keepOthers(importId: string, pages: readonly IAccountPage[]): Promise<void> {
    if (pages.length === 0) return;
    await this.staging.save(
      importId,
      pages.map((page) => ({
        ...{ kind: ImportItemKind.otherPage, externalId: page.id, document: page },
        state: ImportItemState.read,
      })),
    );
  }
}
