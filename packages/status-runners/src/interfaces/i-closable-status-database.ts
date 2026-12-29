import type { IStatusDatabase } from '@stainlex/status';

/** A status database that is a file this process holds open (F50, design part 1 §4.1). D1 has nothing to close. */
export interface IClosableStatusDatabase extends IStatusDatabase {
  /** Closes the file; the database cannot be used after it. */
  close(): void;
}
