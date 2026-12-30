import type { IStoreListing } from './i-store-listing.js';

/** What keeps the write of a pass from landing on a newer edition (F50, design part 1 §5.1). */
export interface IWriteGuard {
  /** What the store held when the round began. A file is replaced only while it is still that version. */
  listing: Pick<IStoreListing, 'files'>;
  /** Tells whether nobody has published since the round began, so that a file another writer has replaced may be written. */
  isCurrent: () => Promise<boolean>;
}
