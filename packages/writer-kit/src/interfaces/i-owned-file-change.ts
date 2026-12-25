/**
 * One file an owned-prefix sync wrote or deleted in the output path, kept so a failed sync can be
 * undone.
 *
 * @remarks
 * Recorded by `OwnedFileSyncService` just before the file is touched, so a write that fails part-way
 * is undone too.
 */
export interface IOwnedFileChange {
  /** The file's POSIX path, relative to the output root, for messages. */
  path: string;
  /** Its absolute path. */
  targetPath: string;
  /** Where its previous bytes were copied, outside the output path; `null` when it is a new file. */
  backupFilePath: string | null;
}
