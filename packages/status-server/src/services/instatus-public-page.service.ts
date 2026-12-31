import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { GuardedFetchFailedException } from '../exceptions/guarded-fetch-failed.exception.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { IPublicAnswer } from '../interfaces/i-public-answer.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import type { ImportStagingService } from './import-staging.service.js';

/** Asks the public page at Instatus what anybody could ask it: without the key, and at the pace of all other questions (F50, task 1908). */
export class InstatusPublicPageService {
  /**
   * @param guardedFetch - calls addresses that are not our own: a page can have a domain of its team.
   * @param staging - knows the address of the page.
   */
  constructor(
    private readonly guardedFetch: IGuardedFetch,
    private readonly staging: Pick<ImportStagingService, 'find'>,
  ) {}

  /**
   * Reads one address of the page.
   *
   * @param run - the reading, whose settings of the page are read.
   * @param path - the address below that of the page, with its slash.
   * @returns the answer, without a text unless it is the one that was asked for.
   */
  async read(run: IImportRun, path: string): Promise<IPublicAnswer> {
    const page = await this.staging.find(run.importId, ImportItemKind.page, run.pageId);
    const base = page?.document.address ?? null;
    if (base === null) return { status: 0, text: null };
    await run.client.takeTurn();
    try {
      const { address, body, status } = await this.guardedFetch.fetch({
        address: `${base}${path}`,
        maxBytes: importRules.publicPageBytes,
        timeoutMs: importRules.publicPageTimeoutMs,
      });
      // What does not exist, or is private, leads to the front page (raw 21 §1).
      const isAsked = status === 200 && new URL(address).pathname === path;
      return { status, text: isAsked ? new TextDecoder().decode(body) : null };
    } catch (error) {
      if (error instanceof GuardedFetchFailedException) return { status: 0, text: null };
      throw error;
    }
  }
}
