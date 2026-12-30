/** The flags of `stainlex status subscribers export`, as commander parses them (F50, design appendix §C). */
export interface IStatusSubscribersExportCommandOptions {
  /** `--state`: the status database. */
  state: string;
}

/** The flags of `stainlex status subscribers delete`. */
export interface IStatusSubscribersDeleteCommandOptions extends IStatusSubscribersExportCommandOptions {
  /** `--dry-run`: whether nothing is deleted. */
  dryRun?: boolean;
}
