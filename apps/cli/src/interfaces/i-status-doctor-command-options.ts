/** The flags of `stainlex status doctor`, as commander parses them (F50, design appendix §C). */
export interface IStatusDoctorCommandOptions {
  /** `--admin-port`: the port that the server listens on. */
  adminPort: number;
  /** `--state`: the status database. */
  state: string;
}
