import type { JsonValue } from '../interfaces/i-json-value.js';
import type { IListPage } from '../interfaces/i-list-page.js';

/** @returns the id of a row; the whole row when it has none. */
function readId(row: JsonValue): string {
  const hasId = typeof row === 'object' && row !== null && 'id' in row;
  return JSON.stringify(hasId ? row.id : row);
}

/**
 * Says which page of a list an answer is (F50, task 1908).
 *
 * @param path - what was asked for.
 * @param document - the answer.
 * @returns the page; `null` for an empty one, and for what is no page of a list.
 */
export function readListPage(path: string, document: JsonValue): IListPage | null {
  const [address = '', queryText = ''] = path.split('?');
  const query = new URLSearchParams(queryText);
  const page = query.get('page');
  if (page === null || !Array.isArray(document) || document.length === 0) return null;
  query.delete('page');
  return { list: `${address}?${query.toString()}`, page, ids: document.map(readId).join() };
}

/**
 * Says whether a service gives the same page under another number. Every list is read until an empty page, so such a one would never end.
 *
 * @param last - the last page that came.
 * @param next - the one that came now.
 * @returns whether both are the same.
 */
export function isRepeatedPage(last: IListPage | null, next: IListPage | null): boolean {
  if (last === null || next === null) return false;
  return last.list === next.list && last.page !== next.page && last.ids === next.ids;
}
