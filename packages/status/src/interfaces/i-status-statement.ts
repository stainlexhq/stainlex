/**
 * One SQL statement with its values (F50, design part 1 §4.1).
 *
 * @remarks
 * Its placeholders are numbered, `?1` and `?2`, because D1 has no named ones and the same text runs on both databases.
 */
export interface IStatusStatement {
  /** The SQL, one statement, with a `?NNN` placeholder for each value. */
  sql: string;
  /** The values in placeholder order: text, whole numbers or NULL. */
  values: ReadonlyArray<string | number | null>;
}
