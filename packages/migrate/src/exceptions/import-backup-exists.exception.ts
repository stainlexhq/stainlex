import { DomainException } from '@stainlex/diagnostics';

import { importAllowDirtyFlag } from '../constants/import-working-tree.constant.js';

/**
 * Raised when an `--allow-dirty` import would back files up while an earlier such run's backup is still
 * in `.stainlex/backup/` (M19 design §3.3): after a run that stopped part way, a re-run
 * is refused until the user runs the undo it printed.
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
      `The backup of an earlier ${importAllowDirtyFlag} run is still in ${backupDirectory}, so this run is refused: a second backup would overwrite it. If that run stopped part way, or you want its files back, run the undo it printed first; if you no longer need the backup, delete ${backupDirectory}. Then run again.`,
      [backupDirectory],
    );
  }
}
