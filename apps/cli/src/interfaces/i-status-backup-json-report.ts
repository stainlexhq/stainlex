/** What `stainlex status backup --format json` prints (F50, design appendix §C). */
export interface IStatusBackupJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The private store: `backupTo` of `status.yml`. */
  storeAddress: string;
  /** The backup's name in the store. */
  key: string;
  /** When it was made, as ISO 8601 in UTC. */
  madeAt: string;
  /** How many bytes it has. */
  sizeBytes: number;
  /** How many backups of the page the store has now. */
  keptCount: number;
  /** How many older ones were deleted. */
  deletedCount: number;
  /** How many older ones the store refused to delete. */
  undeletedCount: number;
}
