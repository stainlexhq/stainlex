import type { ID1AllResult } from './i-d1-all-result.js';
import type { ID1RunResult } from './i-d1-run-result.js';

/**
 * A prepared D1 statement (F48, M16 appendix §A.3, facts G8): only the members the adapters call.
 */
export interface ID1Statement {
  /**
   * Binds values to the statement's `?NNN` placeholders.
   *
   * @param values - the values, in placeholder order; text or epoch-millisecond numbers.
   * @returns the statement with the values bound.
   */
  bind(...values: Array<string | number>): ID1Statement;

  /**
   * Reads one column of the first row.
   *
   * @param column - the column to read.
   * @returns the column's value, or `null` when the statement matched no row.
   */
  first<T>(column: string): Promise<T | null>;

  /**
   * Reads every row the statement matches.
   *
   * @returns the rows, in the statement's order.
   */
  all<T>(): Promise<ID1AllResult<T>>;

  /**
   * Runs the statement.
   *
   * @returns the run's success and counts.
   */
  run(): Promise<ID1RunResult>;
}
