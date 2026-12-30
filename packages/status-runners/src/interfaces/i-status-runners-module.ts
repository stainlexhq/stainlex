import type { IStatusEmailConfig, IStatusMailer } from '@stainlex/status';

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
   * @param filePath - the database file, on a local disk.
   * @param missingFile - what to do when there is no file: `refuse` it, the default, or `create` a new one, which only
   *   `status init` and `status serve` ask for. A missing folder is always refused.
   * @returns the open database, its schema as it was found; rejects with `Status/NodeTooOld` or
   *   `Status/DatabaseUnusable`.
   */
  openStatusDatabase(
    filePath: string,
    missingFile?: 'refuse' | 'create',
  ): Promise<IClosableStatusDatabase>;

  /**
   * Makes the mailer over the team's own SMTP server. It connects only when it sends.
   *
   * @param email - the `email` part of `status.yml`.
   * @returns the mailer.
   */
  createStatusMailer(email: IStatusEmailConfig): IStatusMailer;
}
