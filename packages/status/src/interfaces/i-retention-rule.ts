/** The value that a column must have, so that a rule is about a row. */
export interface IRetentionCondition {
  /** The column. */
  readonly column: string;
  /** Its value. */
  readonly value: string;
}

/** For how long the rows of a table are kept (F50, design part 3 §16.4). */
export interface IRetentionRule {
  /** The table. */
  readonly table: string;
  /** The column that names a row. */
  readonly keyColumn: string;
  /** The column with the time from which the row's age counts. */
  readonly timeColumn: string;
  /** How long after that time the row goes; 0 for a time at which it is of no more use. */
  readonly keptMs: number;
  /** Which rows of the table it is about; all of them without it. */
  readonly onlyWhere?: IRetentionCondition;
}
