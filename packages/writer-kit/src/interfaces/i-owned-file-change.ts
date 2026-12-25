/**
 * One file an owned-prefix sync changed in the output path, kept so a failed sync can be undone.
 *
 * @remarks
 * Recorded by `OwnedOutputService` just before the file is written, so a write that fails part-way
 * is undone too.
 */
export interface IOwnedFileChange {
  /** The absolute path of the file in the output path. */
  targetPath: string;
  /** Where its previous bytes were copied, outside the output path; `null` when it is a new file. */
  backupFilePath: string | null;
}
