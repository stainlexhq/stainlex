/** What `status restore` did (F50, design part 3 §16.2). */
export interface IStatusRestoreOutcome {
  /** The database, which is the restored one now. */
  databasePath: string;
  /** Where the database that was there before is kept; `null` when there was none. */
  keptPath: string | null;
  /** The name of the page in it. */
  pageName: string;
  /** When the last change in the backup was made; `null` when it has none on record. */
  lastChangeAt: Date | null;
}
