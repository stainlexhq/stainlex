import type { LinkedPageState } from '../enums/linked-page-state.enum.js';

/**
 * What the reads of one linked page found (F50, hub design H3.1, table `linkedPageRead`), as a query gives it.
 *
 * @remarks
 * It holds no content, so writing it moves no revision of the page. It has a row once the page has been tried.
 */
export interface ILinkedPageRead {
  /** The line it belongs to. */
  linkedPageId: string;
  /** What the page said last; `null` if it never gave a state. */
  state: LinkedPageState | null;
  /** When this state was first read, in milliseconds since 1970. */
  stateSince: number | null;
  /** The last good read. */
  readAt: number | null;
  /** The last try, good or not. */
  triedAt: number;
  /** Not before this time is it tried again, after a `Retry-After`. */
  retryAt: number | null;
  /** Why the last try failed, one sentence of ours; `null` after a good read. */
  problem: string | null;
  /** Whether it serves a stainlex `live.json`; `null` while that is not known. */
  isLiveFileThere: number | null;
  /** The entity tag of the last answer, sent back as `If-None-Match`. */
  entityTag: string | null;
  /** Whether the team was told that it is silent; 0 or 1. */
  isTold: number;
}
