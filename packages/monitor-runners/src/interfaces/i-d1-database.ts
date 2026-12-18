import type { ID1RunResult } from './i-d1-run-result.js';
import type { ID1Statement } from './i-d1-statement.js';

/**
 * The Worker's D1 binding (F48, M16 appendix §A.3, facts G8): only the member the adapters call.
 */
export interface ID1Database {
  /**
   * Prepares a statement.
   *
   * @param sql - the SQL, with `?NNN` placeholders.
   * @returns the prepared statement.
   */
  prepare(sql: string): ID1Statement;

  /**
   * Runs statements in order in one call and one transaction (facts G4: each is held to the statement limits).
   *
   * @param statements - the prepared statements, values bound.
   * @returns one result per statement, in order.
   */
  batch(statements: ID1Statement[]): Promise<ID1RunResult[]>;
}
