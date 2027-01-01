/** The flags of `stainlex status serve`, as commander parses them (F50, design appendix §C). */
export interface IStatusServeCommandOptions {
  /** `--admin-port`: the port of the admin. */
  adminPort: number;
  /** `--subscriber-port`: the port where readers sign up for emails. */
  subscriberPort: number;
  /** `--state`: the status database. */
  state: string;
}
