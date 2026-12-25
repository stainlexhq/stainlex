import { DomainException } from '@stainlex/diagnostics';

import type { IImportUndo } from '../interfaces/i-import-undo.js';

/**
 * Raised when applying an import stops part way, after the guard passed and some files were changed
 * (M19 design §3.3, §4.5): a write, `git mv` or `git rm` failed.
 *
 * @remarks
 * Exit `1`, a failed step (F42). It carries the undo of what was changed before the failure, so the
 * CLI prints it as it would after a whole run; the message names the cause and the commands. A
 * process killed outright cannot print anything: then a re-run resumes (design §4.5) or the user
 * restores the files from git.
 */
export class ImportApplyInterruptedException extends DomainException {
  readonly code = 'importApplyInterrupted';

  readonly exitCode = 1;

  /**
   * @param reason - why the apply stopped: the failed step's message.
   * @param undo - the undo of what was changed before it stopped.
   */
  constructor(
    reason: string,
    readonly undo: IImportUndo,
  ) {
    super(
      `The import stopped part way: ${reason}. To put the files back, run these commands in ${undo.directory}:\n${undo.commands.join('\n')}`,
      [undo.directory],
    );
  }
}
