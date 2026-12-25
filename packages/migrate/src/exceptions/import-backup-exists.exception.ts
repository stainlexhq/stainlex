import { DomainException } from '@stainlex/diagnostics';

import { importForceFlag } from '../constants/import-working-tree.constant.js';

/**
 * Raised when a `--force` import would back files up while an earlier forced run's backup is still
 * in `.stainlex/backup/` (M19 design §3.3): an earlier forced run stopped part way, and a re-run is
 * refused until the user runs the undo it printed.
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
      `An earlier ${importForceFlag} run stopped part way and its backup is still in ${backupDirectory}, so this run is refused: a second backup would overwrite the only copy of those bytes. Run the undo that run printed first (it copies the backup back), or delete ${backupDirectory} if you no longer need it, then run again.`,
      [backupDirectory],
    );
  }
}
