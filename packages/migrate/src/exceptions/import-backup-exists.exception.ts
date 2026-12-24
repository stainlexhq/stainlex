import { DomainException } from '@stainlex/diagnostics';

import {
  importBackupDirectory,
  importForceFlag,
} from '../constants/import-working-tree.constant.js';

/**
 * Raised when a `--force` import would back files up while an earlier forced run's backup is still
 * in `.stainlex/backup/` (M19 design §3.3).
 *
 * @remarks
 * Exit `2`, invalid usage (F42): nothing has been changed. The earlier backup may hold the only copy
 * of the user's bytes, so a second run must neither overwrite it nor delete it in its undo. The user
 * restores or deletes it, then runs again.
 */
export class ImportBackupExistsException extends DomainException {
  readonly code = 'importBackupExists';

  readonly exitCode = 2;

  /**
   * @param backupDirectory - the backup folder that is not empty, as a POSIX path.
   */
  constructor(readonly backupDirectory: string) {
    super(
      `An earlier ${importForceFlag} backup is still in ${backupDirectory}. Restore it with the undo that run printed, or delete it, then run again; ${importBackupDirectory}/ holds one run's backup at a time.`,
      [backupDirectory],
    );
  }
}
