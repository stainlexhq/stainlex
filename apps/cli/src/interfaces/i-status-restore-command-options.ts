/** The flags of `stainlex status restore`, as commander parses them (F50, design appendix §C). */
export interface IStatusRestoreCommandOptions {
  /** `--state`: the status database. */
  state: string;
}
