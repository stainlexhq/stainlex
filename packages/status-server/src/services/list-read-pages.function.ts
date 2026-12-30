import type { LinkedPageService } from '@stainlex/status';

import type { IListedPage } from '../interfaces/i-linked-page-turn.js';

/**
 * Lists the status pages whose state is shown, with what was read of them (F50, hub design H3.1). A link without a state is
 * left out.
 *
 * @param linkedPages - reads the list. An empty one costs one small read.
 * @param pageId - the page that has the list.
 * @returns the lines in the page's order.
 */
export async function listReadPages(
  linkedPages: Pick<LinkedPageService, 'list' | 'listReads'>,
  pageId: string,
): Promise<IListedPage[]> {
  const lines = (await linkedPages.list(pageId)).filter(({ isRead }) => isRead);
  if (lines.length === 0) return [];
  const reads = await linkedPages.listReads(pageId);
  const readById = new Map(reads.map((read) => [read.linkedPageId, read]));
  return lines.map((line) => ({ line, read: readById.get(line.id) }));
}
