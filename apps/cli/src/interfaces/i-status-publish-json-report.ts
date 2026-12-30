import type { IStorePublishOutcome } from '@stainlex/status';

/** The `--format json` document of `stainlex status publish` (F50, design appendix §C). */
export interface IStatusPublishJsonReport extends IStorePublishOutcome {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The store, as `--to` or `status.yml` names it. */
  storeAddress: string;
}
