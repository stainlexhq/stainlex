/** What `stainlex status restore --format json` prints (F50, design appendix §C). */
export interface IStatusRestoreJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The database, which is the restored one now. */
  databasePath: string;
  /** Where the database that was there before is kept; `null` when there was none. */
  keptPath: string | null;
  /** The name of the page in it. */
  pageName: string;
  /** When the last change in the backup was made, as ISO 8601 in UTC; `null` when it has none on record. */
  lastChangeAt: string | null;
}
