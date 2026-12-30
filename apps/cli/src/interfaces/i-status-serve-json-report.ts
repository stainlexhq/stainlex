/** What `stainlex status serve --format json` prints once the admin answers (F50, design appendix §C). */
export interface IStatusServeJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** Where the team opens the admin: `adminUrl` of `status.yml`. */
  adminUrl: string;
  /** The port the admin listens on. */
  adminPort: number;
  /** The port for subscribers, for the proxy of `subscriberUrl`; left out without one, or when the port cannot be used. */
  subscriberPort?: number;
}
