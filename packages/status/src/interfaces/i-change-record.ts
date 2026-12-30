import type { IChange } from './i-change.js';
import type { IChangeDetail } from './i-change-detail.js';

/**
 * One change as the change log holds it (F50, design part 1 §4.2, appendix §A, table `change`).
 *
 * @remarks
 * It is also the result of a write: a repeated request gets the record of the first one. Whatever the change made is
 * found through its target's id.
 */
export interface IChangeRecord extends IChange, IChangeDetail {
  /** When it was written, in milliseconds since 1970. */
  atMs: number;
}
