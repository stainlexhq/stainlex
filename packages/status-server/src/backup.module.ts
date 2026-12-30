import type { IClock } from '@stainlex/writer-kit';

import type { IBackupOptions } from './interfaces/i-backup-options.js';
import { BackupKeepService } from './services/backup-keep.service.js';
import { BackupService } from './services/backup.service.js';

/**
 * Builds what copies the database to the private store (F50, design part 3 §16.2).
 *
 * @param options - what copies the database, and the private store.
 * @param clock - the only source of now.
 * @returns the service.
 */
export function createBackupService(options: IBackupOptions, clock: IClock): BackupService {
  return new BackupService(options, new BackupKeepService(), clock);
}
