import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/** The reading half of the status database (F50, design part 1 §4.2): all of it that most services may have. */
export interface IStatusReader {
  /**
   * Reads every row a statement matches.
   *
   * @param statement - the query and its values.
   * @returns the rows, in the statement's order; `TRow` names the columns the query selects.
   */
  readAll<TRow>(statement: IStatusStatement): Promise<TRow[]>;
}
