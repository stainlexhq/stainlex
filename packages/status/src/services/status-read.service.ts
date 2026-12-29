import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { findWrittenTable } from './find-written-table.function.js';

/**
 * Reads the status database and nothing else (F50, design part 1 §4.2).
 *
 * @remarks
 * SQLite runs an `INSERT` given to a read call as readily as a `SELECT`, so the statement itself is checked.
 */
export class StatusReadService implements IStatusReader {
  /** @param database - the database to read. */
  constructor(private readonly database: IStatusReader) {}

  /**
   * @inheritdoc
   *
   * @remarks
   * Rejects with a plain error, a fault in stainlex, when the statement is not a query.
   */
  async readAll<TRow>(statement: IStatusStatement): Promise<TRow[]> {
    const isQuery =
      /^\s*(?:SELECT|WITH)\b/i.test(statement.sql) && findWrittenTable(statement.sql) === null;
    if (!isQuery) throw new Error(`Not a query, so it is not read: ${statement.sql}`);
    return this.database.readAll<TRow>(statement);
  }
}
