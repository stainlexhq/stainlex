/** What an upgrade needs of the database file beside its schema steps (F50, design part 3 §16.3). */
export interface IUpgradedDatabase {
  /** Keeps a whole and checked copy beside the database, and gives its path. */
  keepCopyOfSchema(): Promise<string>;
  /** Clears what earlier releases left readable of deleted rows. */
  clearDeleted(): Promise<void>;
}
