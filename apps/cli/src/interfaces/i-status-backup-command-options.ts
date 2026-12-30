/** The flags of `stainlex status backup`, as commander parses them (F50, design appendix §C). */
export interface IStatusBackupCommandOptions {
  /** `--state`: the status database. */
  state: string;
}
