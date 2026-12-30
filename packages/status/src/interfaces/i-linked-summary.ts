import type { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { LinkedReadFailure } from '../enums/linked-read-failure.enum.js';

/**
 * What an answer of another status page says about that page (F50, hub design H4.3).
 *
 * @remarks
 * It holds an enum value or nothing: no word of the other page gets through, so nothing hostile or libellous can stand on
 * ours. Exactly one of the two fields is `null`.
 */
export interface ILinkedSummary {
  /** The state it says; `null` when the answer is no state. */
  state: LinkedPageState | null;
  /** Why the answer is no state; `null` when it is one. */
  failure: LinkedReadFailure | null;
}
