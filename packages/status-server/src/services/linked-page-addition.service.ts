import type { IChangeRecord, IContentRequest, IStatusContentServices } from '@stainlex/status';

import type { IFoundRow } from '../interfaces/i-found-linked-page.js';
import type { ILinkedPageScreenTools } from '../interfaces/i-linked-page-screen.js';
import { toLinkedPageReadWrite } from './linked-page-read-write.function.js';

/** A looked-up page that is to be added. */
type AddedPage = Pick<IFoundRow, 'found' | 'name' | 'groupName' | 'isLinkOnly'>;

/** Adds looked-up pages to the status hub, for the screen and for the API (F50, hub design H7). */
export class LinkedPageAdditionService {
  /**
   * @param linkedPages - changes the list.
   * @param store - keeps what the pages said.
   */
  constructor(
    private readonly linkedPages: IStatusContentServices['linkedPages'],
    private readonly store: ILinkedPageScreenTools['store'],
  ) {}

  /**
   * Adds pages, and keeps what each said just now, so that readers see its state at once and not after the next minute's reading.
   *
   * @param request - who asks.
   * @param pages - the pages as the look-up found them. A link is saved under the address that was typed.
   * @returns the change as logged; for a request that was sent again, the record of the first one.
   * @throws {ChangeRefusedException} when one cannot be on the list; then none is added.
   */
  async add(request: IContentRequest, pages: readonly AddedPage[]): Promise<IChangeRecord | null> {
    const record = await this.linkedPages.add(
      request,
      pages.map(({ found, groupName, isLinkOnly, name }) => ({
        name: name ?? found.name,
        url: isLinkOnly ? found.typedUrl : found.url,
        groupName: groupName === '' ? null : groupName,
        isRead: !isLinkOnly,
      })),
    );
    await this.keepStates(request.change.pageId, pages);
    return record;
  }

  private async keepStates(pageId: string, pages: readonly AddedPage[]): Promise<void> {
    const lines = await this.linkedPages.list(pageId);
    const statements = pages.flatMap(({ found: { answer, triedAtMs, url }, isLinkOnly }) => {
      const line = lines.find((candidate) => candidate.url === url);
      return line === undefined || answer === null || isLinkOnly
        ? []
        : [toLinkedPageReadWrite({ line, read: undefined, answer, triedAtMs })];
    });
    if (statements.length > 0) await this.store.outsideWrites.write(statements);
  }
}
