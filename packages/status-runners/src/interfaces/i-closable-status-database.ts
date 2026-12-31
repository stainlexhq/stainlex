import type { IStatusDatabase } from '@stainlex/status';

/** A status database that is a file this process holds open (F50, design part 1 §4.1). D1 has nothing to close. */
export interface IClosableStatusDatabase extends IStatusDatabase {
  /**
   * Copies the whole database while others go on writing, checks the copy, and gives it piece by piece, so that a large one
   * needs no memory of its size (F50, design part 3 §16.2).
   *
   * @param use - what is done with the copy, which is gone after it. It may read the pieces more than once.
   * @returns what `use` gives; rejects when the copy fails its check, and `use` is not called then.
   */
  useCopy<TResult>(use: (pieces: AsyncIterable<Uint8Array>) => Promise<TResult>): Promise<TResult>;

  /**
   * Keeps a whole and checked copy of the database beside it, as it is before an upgrade changes it (F50, design part 3 §16.3).
   * An earlier copy of the same schema is replaced.
   *
   * @returns the copy's path, such as `status.sqlite.schema-1`; rejects when there is no room for it or it fails its check.
   */
  keepCopyOfSchema(): Promise<string>;

  /**
   * Writes the file anew without what stainlex 0.5.0 deleted from it and left readable in the free pages. It does so once for a
   * file, which keeps a mark of it, and so do its backups. Call it while nobody waits for the database.
   *
   * @returns once the file is clear; rejects when it could not be written, such as without room for a second one, and leaves
   *   everything as it was.
   */
  clearDeletedOnce(): Promise<void>;

  /** Closes the file; the database cannot be used after it. */
  close(): void;
}
