/** The flags of `stainlex status export`, as commander parses them (F50, design appendix §C). */
export interface IStatusExportCommandOptions {
  /** `--state`: the status database. */
  state: string;
  /** `--without-subscribers`: whether the subscribers stay inside. */
  withoutSubscribers?: boolean;
}
