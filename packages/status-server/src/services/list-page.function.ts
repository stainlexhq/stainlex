import { importRules } from '../constants/import-rules.constant.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type { IListPage, IListPlace } from '../interfaces/i-list-page.js';

/** @returns the id of a row; the whole row when it has none. */
function readId(row: JsonValue): string {
  const hasId = typeof row === 'object' && row !== null && 'id' in row;
  return JSON.stringify(hasId ? row.id : row);
}

/**
 * Says which page of which list is asked for (F50, task 1908).
 *
 * @param path - what is asked for.
 * @returns the page; `null` for what is no page of a list.
 */
function findPlace(path: string): IListPlace | null {
  const [address = '', queryText = ''] = path.split('?');
  const query = new URLSearchParams(queryText);
  const page = query.get('page');
  if (page === null) return null;
  query.delete('page');
  return { list: `${address}?${query.toString()}`, page: Number(page) };
}

/**
 * Says which page of a list an answer is.
 *
 * @param path - what was asked for.
 * @param document - the answer.
 * @returns the page; `null` for an empty one, and for what is no page of a list.
 */
export function readListPage(path: string, document: JsonValue): IListPage | null {
  const place = findPlace(path);
  if (place === null || !Array.isArray(document) || document.length === 0) return null;
  return { ...place, ids: JSON.stringify(document.map(readId).sort()) };
}

/**
 * Says whether a service gives the same page under another number. Every list is read until an empty page, so such a one would never end.
 *
 * @param last - the last page that came.
 * @param next - the one that came now.
 * @param idsBefore - the ids of the page before, of a list that a reading before this one began.
 * @returns whether both have the same rows, in whatever order.
 */
export function isRepeatedPage(
  last: IListPage | null,
  next: IListPage,
  idsBefore: string | undefined,
): boolean {
  if (last?.list !== next.list) return next.ids === idsBefore;
  return last.page !== next.page && last.ids === next.ids;
}

/**
 * Says whether a page is behind the last one that any account has.
 *
 * @param path - what is asked for.
 * @returns whether the list has no end.
 */
export function isBeyondAnyList(path: string): boolean {
  return (findPlace(path)?.page ?? 0) > importRules.listPagesAtMost;
}

/**
 * Says whether a reading failed because a list has no end.
 *
 * @param error - why it failed.
 * @returns whether that is the reason.
 */
export function isEndlessList(error: unknown): boolean {
  return error instanceof SourceUnreadableException && error.problem === SourceProblem.listEndless;
}
