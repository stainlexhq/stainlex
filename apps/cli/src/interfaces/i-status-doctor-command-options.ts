/** The flags of `stainlex status doctor`, as commander parses them (F50, design appendix §C). */
export interface IStatusDoctorCommandOptions {
  /** `--state`: the status database. */
  state: string;
}
