import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from './status-reader.port.js';

/**
 * The one store of the status page's truth (F50, design part 1 §3 and §4.1): an SQLite database with the schema of
 * appendix §A.
 *
 * @remarks
 * There is no `BEGIN`, because D1 has none: every write is one batch. The admin binds `node:sqlite`, Workers D1. The same
 * contract tests run on both.
 *
 * Only the services that keep the rule of design part 1 §4.2 hold one, and ESLint refuses this file to every other: they
 * get an `IStatusStore`.
 */
export interface IStatusDatabase extends IStatusReader {
  /**
   * Which file this is, the same for everybody who has it open and another one for each copy; left out when nobody can tell, or
   * when it is no file, as on D1.
   */
  readonly fileId?: string;

  /**
   * Runs several statements in order in one transaction: all of them take effect, or none does.
   *
   * @param statements - the statements and their values.
   * @returns how many rows each statement changed, in order; rejects with the cause, nothing written, when one fails.
   */
  writeBatch(statements: readonly IStatusStatement[]): Promise<number[]>;

  /**
   * Copies the whole database while others go on writing, and checks the copy. The copy has no leases: nobody works on it.
   *
   * @returns the copy, a database file's bytes; rejects when the copy fails its integrity check.
   */
  backUp(): Promise<Uint8Array>;
}
