import type { IStatusReader } from '@stainlex/status';

import type { IPageRow } from '../interfaces/i-page-row.js';

/**
 * Reads which status page this is.
 *
 * @param reader - reads the database.
 * @returns the page; `null` before the set-up.
 */
export async function readPage(reader: IStatusReader): Promise<IPageRow | null> {
  const [page] = await reader.readAll<IPageRow>({
    sql: 'SELECT id, name FROM page ORDER BY id LIMIT 1',
    values: [],
  });
  return page ?? null;
}
