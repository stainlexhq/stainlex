import { createStatusId, type IChange, type IStatusReader } from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import { readPage } from './read-page.function.js';

/**
 * Completes a change to a person for the change log.
 *
 * @param reader - reads the page.
 * @param random - the source of the change's id.
 * @param change - who does what to whom.
 * @returns the change with its id and its page. Before the set-up there is no page, and its id is empty.
 */
export async function buildPageChange(
  reader: IStatusReader,
  random: IRandom,
  change: Omit<IChange, 'id' | 'pageId'>,
): Promise<IChange> {
  const page = await readPage(reader);
  return { id: createStatusId(random), pageId: page?.id ?? '', ...change };
}
