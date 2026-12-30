import type { IGuardedAnswer } from './i-guarded-answer.js';
import type { ILinkedPageAnswer } from './i-linked-page-answer.js';

/**
 * Reads one file of a listed status page, within what is left of the page's time (F50, hub design H4.1).
 *
 * @param path - the file, such as `/live.json`.
 * @param entityTag - the tag of the last answer; left out to get the file in any case.
 * @returns the answer, whatever its status; rejects with `GuardedFetchFailedException` when there is none.
 */
export type ReadLinkedFile = (path: string, entityTag?: string) => Promise<IGuardedAnswer>;

/** What `live.json` says about whether a page is a stainlex page (F50, hub design H4.3). */
export interface ILiveFileRead extends Pick<ILinkedPageAnswer, 'isLiveFileThere'> {
  /** Its text; empty when it must be there and cannot be read; `null` when the page has none, as far as is known. */
  text: string | null;
}
