/**
 * Something that must still be true when a content write takes effect (F50, design part 1 §4.2), for what the plan read
 * outside the page content.
 */
export interface IContentWriteCondition {
  /** An SQL condition, such as `EXISTS (SELECT 1 FROM signal WHERE componentId = ?1 AND state = ?2)`. */
  sql: string;
  /** The values of its placeholders, `?1` on. */
  values: ReadonlyArray<string | number | null>;
}
