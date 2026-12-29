import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/**
 * The one store of the status page's truth (F50, design part 1 §3 and §4.1): an SQLite database with the schema of
 * appendix §A.
 *
 * @remarks
 * There is no `BEGIN`, because D1 has none: every write is one batch. The admin binds `node:sqlite`, Workers D1. The same
 * contract tests run on both.
 */
export interface IStatusDatabase {
  /**
   * Reads every row a statement matches.
   *
   * @param statement - the query and its values.
   * @returns the rows, in the statement's order; `TRow` names the columns the query selects.
   */
  readAll<TRow>(statement: IStatusStatement): Promise<TRow[]>;

  /**
   * Runs several statements in order in one transaction: all of them take effect, or none does.
   *
   * @param statements - the statements and their values.
   * @returns how many rows each statement changed, in order; rejects with the cause, nothing written, when one fails.
   */
  writeBatch(statements: readonly IStatusStatement[]): Promise<number[]>;

  /**
   * Copies the whole database while others go on writing, and checks the copy.
   *
   * @returns the copy, a database file's bytes; rejects when the copy fails its integrity check.
   */
  backUp(): Promise<Uint8Array>;
}
