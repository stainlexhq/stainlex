/** For how long the rows of a table are kept (F50, design part 3 §16.4). */
export interface IRetentionRule {
  /** The column that names a row. */
  readonly keyColumn: string;
  /** The column with the time from which the row's age counts. */
  readonly timeColumn: string;
  /** How long after that time the row goes; 0 for a time at which it is of no more use. */
  readonly keptMs: number;
}
