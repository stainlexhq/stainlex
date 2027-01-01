/** The flags of `stainlex status import statuspage` and `stainlex status import instatus`. */
export interface IStatusImportCommandOptions {
  /** `--page`: the id of the page at its service. */
  page?: string;
  /** `--old-subscribers`: what becomes of the people who may never have been asked. */
  oldSubscribers?: 'ask' | 'keep';
  /** `--dry-run`. */
  dryRun?: boolean;
  /** `--state`: the database. */
  state: string;
}
