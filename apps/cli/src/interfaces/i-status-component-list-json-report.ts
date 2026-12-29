import type { ISiteComponent, OverallStatus } from '@stainlex/status';

/** The `--format json` document of `stainlex status component list` (F50, design appendix §C). */
export interface IStatusComponentListJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The store the page was read from. */
  storeAddress: string;
  /** The status of the whole page. */
  overallStatus: OverallStatus;
  /** The components, in the order of the page. */
  components: readonly ISiteComponent[];
}
