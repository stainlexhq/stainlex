import type { IStatusReader } from '@stainlex/status';

import type { IAccountPage } from '../interfaces/i-import-run.js';

/** A line of the status hub. */
interface ILinkedAddressRow {
  url: string;
}

/**
 * Finds the other pages of an account that are not on the list of the status hub yet.
 *
 * @param reader - reads that list.
 * @param pages - the other pages of the account.
 * @returns those with an address that the list does not have.
 */
export async function findUnlistedPages(
  reader: IStatusReader,
  pages: readonly IAccountPage[],
): Promise<readonly IAccountPage[]> {
  const listed = await reader.readAll<ILinkedAddressRow>({
    sql: 'SELECT url FROM linkedPage',
    values: [],
  });
  const listedHosts = new Set(listed.map(({ url }) => new URL(url).hostname));
  return pages.filter(({ url }) => url !== null && !listedHosts.has(new URL(url).hostname));
}
