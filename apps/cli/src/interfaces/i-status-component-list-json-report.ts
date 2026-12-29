import type { ISiteComponent, OverallStatus } from '@stainlex/status';

/** The `--format json` document of `stainlex status component list` (F50, design appendix §C). */
export interface IStatusComponentListJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The store the page was read from; `null` when the admin gave it. */
  storeAddress: string | null;
  /** The admin that gave it; `null` without the admin. */
  adminAddress: string | null;
  /** The status of the whole page. */
  overallStatus: OverallStatus;
  /** The components, in the order of the page. */
  components: readonly ISiteComponent[];
}
