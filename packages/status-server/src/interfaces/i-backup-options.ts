import type { IBackupStore } from '@stainlex/status';

/** What a backup is made from, and where it goes (F50, design part 3 §16.2). */
export interface IBackupOptions {
  /** The private store: `backupTo` of `status.yml`, opened with its own variables. */
  files: IBackupStore;
  /**
   * Copies the whole database and checks the copy.
   *
   * @param use - what is done with the copy, given piece by piece.
   * @returns once that is done; rejects when the check fails, and nothing was done then.
   */
  useCopy: (use: (pieces: AsyncIterable<Uint8Array>) => Promise<void>) => Promise<void>;
}
