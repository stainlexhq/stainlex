/** What `status publish` is asked to do (F50, design appendix §C). */
export interface IStatusPublishRequest {
  /** The absolute path of the database, which must be there. */
  databasePath: string;
  /** Where readers open the page: `publicUrl` of `status.yml`. */
  publicUrl: string;
  /** The store to publish to: `publishTo` of `status.yml`, or `--to`. */
  storeAddress: string;
  /** The absolute folder that a store such as `./page` is in. */
  directory: string;
  /** Whether it is another store than the page's own, which lacks its old pages and images. */
  isOtherStore: boolean;
  /** Whether to find out only what would be written. */
  isDryRun: boolean;
  /** Whether to leave out the team's own CSS, header and footer (D263). */
  isPlain: boolean;
}
