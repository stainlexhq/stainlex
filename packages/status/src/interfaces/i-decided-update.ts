import type { IContentWriteCondition } from './i-content-write-condition.js';
import type { IDowntimeUpdateFields } from './i-downtime-update-fields.js';

/** An update of a downtime that is decided inside its write, on the downtime as it is then (F50, design part 2 §8.2). */
export interface IDecidedUpdate {
  /** What the update says. */
  fields: IDowntimeUpdateFields;
  /** What the decision read outside the page content, and what must still hold when it is written. */
  conditions: readonly IContentWriteCondition[];
}
