import type { IBackup } from './i-backup.js';

/** What making a backup gives (F50, design part 3 §16.2). */
export interface IMadeBackup {
  /** The backup, which is in the store and whole. */
  backup: IBackup;
  /** How many backups of the page the store has now, this one among them. */
  keptCount: number;
  /** How many older ones it took the place of. */
  deletedCount: number;
  /** How many older ones the store refused to delete; the next backup tries again. */
  undeletedCount: number;
}
