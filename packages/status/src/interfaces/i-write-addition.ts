import type { IContentWriteContext } from './i-content-write-context.js';
import type { IContentWriteCondition } from './i-content-write-condition.js';
import type { IStatusStatement } from './i-status-statement.js';

/** What the maker of a change to an incident adds to its write (F50, design part 1 §4.2). */
export interface IWriteAddition {
  /** What is written with it, after the incident. */
  statements: readonly IStatusStatement[];
  /** What must still hold outside the page content. */
  conditions: readonly IContentWriteCondition[];
}

/**
 * Decides inside a write whether the change is still wanted, on the page as it is then. It rejects when it is not, and runs
 * again for each attempt.
 */
export type DecideAddition = (context: IContentWriteContext) => Promise<IWriteAddition>;
