import type { IStatusEmergencyPublishOutcome } from '@stainlex/core';
import type { OverallStatus } from '@stainlex/status';

/** The `--format json` document of `stainlex status publish --without-admin` (F50, design appendix §C). */
export interface IStatusEmergencyPublishJsonReport extends Omit<
  IStatusEmergencyPublishOutcome,
  'page'
> {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The store that was published to. */
  storeAddress: string;
  /** Where readers open the page; `null` when it could not be read. */
  publicAddress: string | null;
  /** The status of the whole page; `null` when it could not be read. */
  overallStatus: OverallStatus | null;
}
