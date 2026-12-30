/** The flags of `stainlex status hub add` (F50, hub design H3.4). */
export interface IStatusHubAddOptions {
  /** `--name`: what readers see, in place of the page's own name. */
  name?: string;
  /** `--group`: the word the pages stand under. */
  group?: string;
  /** `--link-only`: whether they are links without a state. */
  linkOnly?: boolean;
  /** `--dry-run`: whether nothing is saved. */
  dryRun?: boolean;
}
