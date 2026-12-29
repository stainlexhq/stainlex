/** What `status backup` is asked to do (F50, design appendix §C). */
export interface IStatusBackupRequest {
  /** The absolute path of the database, which must be there. */
  databasePath: string;
  /** The private store: `backupTo` of `status.yml`. */
  storeAddress: string;
  /** The absolute folder of `status.yml`, which a store such as `./backups` is in. */
  directory: string;
}
