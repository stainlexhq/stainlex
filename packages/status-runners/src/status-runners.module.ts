import type { IStatusRunnersModule } from './interfaces/i-status-runners-module.js';
import { NodeSqliteStatusDatabase } from './services/node-sqlite.status-database.js';
import { SmtpStatusMailer } from './services/smtp.status-mailer.js';

/**
 * Builds the adapters of the status page's ports (F50, design part 1 §3).
 *
 * @returns the module; later tasks add the other adapters.
 */
export function createStatusRunnersModule(): IStatusRunnersModule {
  return {
    openStatusDatabase: (filePath, missingFile) =>
      NodeSqliteStatusDatabase.open(filePath, missingFile),
    createStatusMailer: (email) => new SmtpStatusMailer(email),
  };
}
