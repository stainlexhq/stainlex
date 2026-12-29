import type { IClosableStatusDatabase } from './i-closable-status-database.js';

/**
 * What `createStatusRunnersModule` gives (F50, design part 1 §3).
 *
 * @remarks
 * The adapters join it task by task, from 1722.
 */
export interface IStatusRunnersModule {
  /**
   * Opens the status database, and only then loads Node's SQLite.
   *
   * @param filePath - the database file, on a local disk; created when it is missing, but its folder is not.
   * @returns the open database, its schema as it was found; rejects with `Status/NodeTooOld` or
   *   `Status/DatabaseUnusable`.
   */
  openStatusDatabase(filePath: string): Promise<IClosableStatusDatabase>;
}
