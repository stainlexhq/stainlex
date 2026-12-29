/** What `status restore` is asked to do (F50, design part 3 §16.2). */
export interface IStatusRestoreRequest {
  /** The absolute path of the backup. */
  backupPath: string;
  /** The absolute path of the database it becomes; its folder must exist. */
  databasePath: string;
}
