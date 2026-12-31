import { instatusApi } from '../constants/instatus-api.constant.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type { ISourceApiClientParts } from '../interfaces/i-source-api-client-parts.js';
import { readInstatusPages } from './instatus-answer.function.js';
import { toInstatusAccountPage } from './instatus-page.function.js';
import { SourceApiClient } from './source-api-client.service.js';

/** Finds out which pages an API key of Instatus opens (F50, task 1908). A key can be for some pages only, and lists only those. */
export class InstatusAccountService {
  /** @param clientParts - what calls Instatus. */
  constructor(
    private readonly clientParts: Pick<ISourceApiClientParts, 'clock' | 'httpRequester' | 'pause'>,
  ) {}

  /**
   * Reads the pages.
   *
   * @param request - the key, and what stops the reading.
   * @returns every page that the key opens, in Instatus's order.
   * @throws {SourceUnreadableException} when the key is refused, or Instatus cannot be read.
   */
  async listPages({
    apiKey,
    signal,
  }: Pick<ISourceApiClientParts, 'apiKey' | 'signal'>): Promise<readonly IAccountPage[]> {
    const beforeRequest = (): Promise<void> => Promise.resolve();
    const client = new SourceApiClient({
      ...{ ...this.clientParts, api: instatusApi, apiKey, signal, beforeRequest },
    });
    const pages: IAccountPage[] = [];
    for await (const rows of readInstatusPages(client)) {
      pages.push(...rows.map(toInstatusAccountPage));
    }
    return pages;
  }
}
