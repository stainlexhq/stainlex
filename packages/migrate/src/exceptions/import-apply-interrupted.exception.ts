import { DomainException } from '@stainlex/diagnostics';

import {
  importBackupDirectory,
  importAllowDirtyFlag,
} from '../constants/import-working-tree.constant.js';
import { undoShellNames } from '../constants/undo-shell-names.constant.js';
import type { IImportUndo } from '../interfaces/i-import-undo.js';

/**
 * Raised when applying an import stops part way, after the guard passed and some files were changed
 * (M19 design §3.3, §4.5): a write, `git mv` or `git rm` failed.
 *
 * @remarks
 * Exit `1`, a failed step (F42). It carries the undo of what was changed before the failure, so the
 * CLI prints it as it would after a whole run; the message names the cause and the commands. A
 * process killed outright cannot print anything: then a re-run resumes (design §4.5) or the user
 * restores the files from git. After an `--allow-dirty` run stops, the message says a re-run is refused
 * until its undo runs, as the backup folder holds one run's backup at a time.
 */
export class ImportApplyInterruptedException extends DomainException {
  readonly code = 'importApplyInterrupted';

  readonly exitCode = 1;

  /**
   * @param reason - why the apply stopped: the failed step's message.
   * @param undo - the undo of what was changed before it stopped.
   * @param isDirtyAllowed - whether `--allow-dirty` was passed: the run's backup is then still in
   *   `.stainlex/backup/`, and a re-run is refused until the undo has run.
   */
  constructor(
    reason: string,
    readonly undo: IImportUndo,
    isDirtyAllowed: boolean,
  ) {
    const refusal = isDirtyAllowed
      ? `\nUntil you run them, a re-run is refused: ${importBackupDirectory}/ still holds this ${importAllowDirtyFlag} run's backup, the only copy of the bytes it changed.`
      : '';
    super(
      `The import stopped part way: ${reason}. To put the files back, run these commands in ${undoShellNames[undo.shell]}, in ${undo.directory}:\n${undo.commands.join('\n')}${refusal}`,
      [undo.directory],
    );
  }
}
