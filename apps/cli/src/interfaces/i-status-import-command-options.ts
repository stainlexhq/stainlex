/** The flags of `stainlex status import statuspage`. */
export interface IStatusImportCommandOptions {
  /** `--page`: the id of the page in Statuspage. */
  page?: string;
  /** `--old-subscribers`: what becomes of the people who may never have been asked. */
  oldSubscribers?: 'ask' | 'keep';
  /** `--dry-run`. */
  dryRun?: boolean;
  /** `--state`: the database. */
  state: string;
}
