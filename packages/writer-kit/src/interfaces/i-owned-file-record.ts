/** What an owned prefix's file record says (ruling R38). */
export interface IOwnedFileRecord {
  /** Each listed file's hash, by its POSIX path from the output root; empty without a readable record. */
  hashes: ReadonlyMap<string, string>;
  /** The scaffold files a build has written, or left to the user, as POSIX paths from the output root. */
  scaffoldPaths: readonly string[];
  /** Whether something is at the record's path that is not a record stainlex can read. */
  isUnreadable: boolean;
}
