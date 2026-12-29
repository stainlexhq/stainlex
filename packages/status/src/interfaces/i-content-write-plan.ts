import type { IChangeText } from './i-change-text.js';
import type { IStatusStatement } from './i-status-statement.js';

/** What a content write does to the page, worked out from its present state (F50, design part 1 §4.2). */
export interface IContentWritePlan {
  /** The statements that do the work. The change log and the page's revision are not among them. */
  statements: readonly IStatusStatement[];
  /** The old values this write replaces or deletes and the log must keep, such as an edited update's body. */
  replacedTexts: readonly IChangeText[];
}
