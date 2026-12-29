/** The flags of `stainlex status publish`, as commander parses them (F50, design appendix §C). */
export interface IStatusPublishCommandOptions {
  /** `--to`: another store than `publishTo` of `status.yml`. */
  to?: string;
  /** `--dry-run`: only list what would change. */
  dryRun?: boolean;
  /** `--state`: the status database. */
  state: string;
}
