import type { LinkedPageState } from '../enums/linked-page-state.enum.js';

/** What the page shows of one line of its list (F50, hub design H3.2: `state`, `sinceMs` and `stateBefore`). */
export interface ILinkedPageShown {
  /** What it says; `unknown` after five minutes without a good read; `null` for a link without a state. */
  state: LinkedPageState | null;
  /** When we first read this state; for `unknown` the last good read; `null` when there was none or for a link only. */
  sinceMs: number | null;
  /** For `unknown`: what it said last, `null` if nothing; else `null`. */
  stateBefore: LinkedPageState | null;
}
