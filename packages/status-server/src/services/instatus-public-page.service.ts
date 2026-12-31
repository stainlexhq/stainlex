import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import { GuardedFetchFailedException } from '../exceptions/guarded-fetch-failed.exception.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { IPublicAnswer } from '../interfaces/i-public-answer.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import type { ImportStagingService } from './import-staging.service.js';

/**
 * What every page that stainlex publishes has in its first tag (`PageShellService`), for its script. On the day of the switch the domain
 * of the team leads to the page here, and what that shows would prove itself.
 */
const ownPageMark = 'data-status-live=';

/** The troubles of a call that pass. The others are the same a moment later. */
const passingProblems: readonly GuardedFetchProblem[] = [
  GuardedFetchProblem.timedOut,
  GuardedFetchProblem.noAnswer,
];

/** What one try gave, and what it says of how long to wait. */
interface ITry extends IPublicAnswer {
  retryAfter: string | null;
}

/** @returns an answer that says nothing. */
function toNothing(status: number, isPassing: boolean, retryAfter: string | null = null): ITry {
  return { status, text: null, isPassing, retryAfter };
}

/** Asks the public page at Instatus what anybody could ask it: without the key, and at the pace of all other questions (F50, task 1908). */
export class InstatusPublicPageService {
  /**
   * @param guardedFetch - calls addresses that are not our own: a page can have a domain of its team.
   * @param staging - knows the addresses of the page.
   */
  constructor(
    private readonly guardedFetch: IGuardedFetch,
    private readonly staging: Pick<ImportStagingService, 'find'>,
  ) {}

  /**
   * Reads something of the page at each of its addresses, one after the other: the domain of its team, which may lead elsewhere by
   * now, and the one that Instatus gave it. Whoever goes through the answers stops at the first that will do.
   *
   * @param run - the reading, whose settings of the page are read.
   * @param path - the address below that of the page, with its slash.
   * @returns the answers. One of a page that stainlex has published has no text.
   */
  async *readEach(run: IImportRun, path: string): AsyncGenerator<IPublicAnswer> {
    const page = await this.staging.find(run.importId, ImportItemKind.page, run.pageId);
    for (const base of page?.document.addresses ?? []) yield await this.readOne(run, base, path);
  }

  /** Reads one address, and asks again while the trouble may pass. */
  private async readOne(run: IImportRun, base: string, path: string): Promise<IPublicAnswer> {
    for (let tryNumber = 1; ; tryNumber += 1) {
      await run.client.takeTurn();
      const answer = await this.tryOne(base, path);
      if (!answer.isPassing || tryNumber === importRules.publicPageTries) return answer;
      run.client.holdBack(answer.retryAfter);
    }
  }

  private async tryOne(base: string, path: string): Promise<ITry> {
    try {
      const { address, body, retryAfter, status } = await this.guardedFetch.fetch({
        address: `${base}${path}`,
        maxBytes: importRules.publicPageBytes,
        timeoutMs: importRules.publicPageTimeoutMs,
      });
      if (status === 429 || status >= 500) return toNothing(status, true, retryAfter);
      // What does not exist, or is private, leads to the front page (raw 21 §1).
      if (status !== 200 || new URL(address).pathname !== path) return toNothing(status, false);
      const text = new TextDecoder().decode(body);
      if (text.includes(ownPageMark)) return toNothing(status, false);
      return { status, text, isPassing: false, retryAfter };
    } catch (error) {
      if (!(error instanceof GuardedFetchFailedException)) throw error;
      return toNothing(0, passingProblems.includes(error.problem));
    }
  }
}
