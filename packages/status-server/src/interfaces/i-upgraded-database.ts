/** What an upgrade needs of the database file beside its schema steps (F50, design part 3 §16.3). */
export interface IUpgradedDatabase {
  /** Keeps a whole and checked copy beside the database, and gives its path. */
  keepCopyOfSchema(): Promise<string>;
  /** Clears what stainlex 0.5.0 left readable of deleted rows, unless the file is cleared already. */
  clearDeletedOnce(): Promise<void>;
}
