import { apiRules } from '../constants/api-rules.constant.js';
import type { IApiListRange } from '../interfaces/i-api-list-range.js';
import { createApiRefusal } from './api-refusal.function.js';

/**
 * Cuts the lists of the API into pages, as [Statuspage does](https://developer.statuspage.io/) (retrieved 2026-12-29): 100
 * entries at most, also when a call does not say.
 */
export class ApiListService {
  /**
   * Reads which part of a list a call wants.
   *
   * @param query - what stands after the `?` of the call.
   * @param sizeName - `per_page`, or `limit` for the lists that have it at Statuspage.
   * @param firstPage - 1, or 0 for subscribers, as the reference says.
   * @returns the range. A size over 100 counts as 100. That the first page of every other list is 1 is UNCONFIRMED: the
   *   reference gives 1 as the usual page of some.
   * @throws {RequestRefusedException} 400 for a value that is not a whole number, or is too small.
   */
  readRange(
    query: URLSearchParams,
    sizeName: 'per_page' | 'limit' = 'per_page',
    firstPage: 0 | 1 = 1,
  ): IApiListRange {
    const { maxListEntries } = apiRules;
    const count = Math.min(this.readNumber(query, sizeName, maxListEntries), maxListEntries);
    return {
      offset: (this.readNumber(query, 'page', firstPage, firstPage) - firstPage) * count,
      count,
    };
  }

  /**
   * Answers with one page of a list that is in memory.
   *
   * @param entries - the whole list.
   * @param query - what stands after the `?` of the call.
   * @returns the answer: a plain JSON list, without a word on how many there are.
   * @throws {RequestRefusedException} 400 for a value that is not a whole number from 1.
   */
  answerPage(entries: readonly object[], query: URLSearchParams): Response {
    const { offset, count } = this.readRange(query);
    return Response.json(entries.slice(offset, offset + count));
  }

  private readNumber(query: URLSearchParams, name: string, usual: number, least = 1): number {
    const text = query.get(name);
    if (text === null) {
      return usual;
    }
    if (!/^(?:0|[1-9]\d{0,8})$/.test(text) || Number(text) < least) {
      throw createApiRefusal(400, `\`${name}\` must be a whole number, ${String(least)} or more.`);
    }
    return Number(text);
  }
}
