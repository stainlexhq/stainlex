import type { IChangeText } from './i-change-text.js';
import type { IContentWriteCondition } from './i-content-write-condition.js';
import type { IStatusStatement } from './i-status-statement.js';

/** What a content write does to the page, worked out from its present state (F50, design part 1 §4.2). */
export interface IContentWritePlan {
  /**
   * The statements that do the work. A statement that writes the change log is refused, and one
   * that moves the page's revision fails the batch.
   */
  statements: readonly IStatusStatement[];
  /** The old values this write replaces or deletes and the log must keep, such as an edited update's body. */
  replacedTexts: readonly IChangeText[];
  /** What is written, when only the plan can say it; else what the change itself says. */
  writtenTexts?: readonly IChangeText[];
  /**
   * What the plan read outside the page content and relied on. When one no longer holds, nothing is written and the
   * plan runs again.
   */
  conditions?: readonly IContentWriteCondition[];
}
