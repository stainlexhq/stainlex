/** The flags of `stainlex status subscribers export`, as commander parses them (F50, design appendix §C). */
export interface IStatusSubscribersExportCommandOptions {
  /** `--state`: the status database. */
  state: string;
}

/** The flags of `stainlex status subscribers import`. The three about an owner belong together. */
export interface IStatusSubscribersImportCommandOptions extends IStatusSubscribersExportCommandOptions {
  /** `--dry-run`: whether nobody is imported. */
  dryRun?: boolean;
  /** `--owner`: the email address of the owner who stands for the whole list. */
  owner?: string;
  /** `--consent`: how these people agreed, in the words of the owner. */
  consent?: string;
  /** `--confirmed-at`: the day by which all of them had. */
  confirmedAt?: string;
}

/** The flags of `stainlex status subscribers delete`. */
export interface IStatusSubscribersDeleteCommandOptions extends IStatusSubscribersExportCommandOptions {
  /** `--dry-run`: whether nothing is deleted. */
  dryRun?: boolean;
}
