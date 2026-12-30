import type { IChange } from './i-change.js';
import type { IContentWriteContext } from './i-content-write-context.js';
import type { IContentWritePlan } from './i-content-write-plan.js';

/** One change to something a reader of the page could see (F50, design part 1 §4.2). */
export interface IContentWrite {
  /** Who does what to what. */
  change: IChange;
  /**
   * The page's revision the maker was looking at, from the form; `null` for a maker who looked at nothing and decides in
   * {@link plan}: an API call, the clock, the monitor. Only a maker who looked at something is asked about a change in
   * between.
   */
  seenRevision: number | null;
  /**
   * Reads the present state, checks that the change is allowed, and says what to write.
   *
   * @remarks
   * It runs again for each attempt, so it does nothing but read, and **everything it decides on it reads here**, through
   * the context: a value read earlier may be old, and nothing would notice. It never makes a write itself, which would
   * wait for this one for ever.
   *
   * The page's revision guards the page content only. **A table outside it, such as `signal`, can change between this
   * reading and the batch.** Whatever the plan decides from one, it also returns as a condition, which the batch checks:
   * `conditions: [{ sql: 'EXISTS (SELECT 1 FROM signal WHERE componentId = ?1 AND state = ?2)', values: [id, state] }]`.
   *
   * @param context - the attempt's reader and time.
   * @returns the statements; rejects with the reason when the change is not allowed.
   */
  plan(context: IContentWriteContext): Promise<IContentWritePlan>;
}
