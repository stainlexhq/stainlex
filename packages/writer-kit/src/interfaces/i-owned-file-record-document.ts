import type { IOwnedFileRecordEntry } from './i-owned-file-record-entry.js';

/** An owned file record as it is written, in JSON (rulings R38 and R64). */
export interface IOwnedFileRecordDocument {
  /** The files the build wrote under the owned prefix, in path order. */
  readonly files: readonly IOwnedFileRecordEntry[];
  /**
   * The scaffold files a build has written, or left to the user, as POSIX paths from the output root.
   * One that is listed and absent was deleted by the user, so it is not written again. Absent in a
   * record of an older version.
   */
  readonly scaffoldFiles?: readonly string[];
}
