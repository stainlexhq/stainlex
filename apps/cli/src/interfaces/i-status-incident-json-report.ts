import type { ISiteEvent } from '@stainlex/status';

/** The `--format json` document of `stainlex status incident list` (F50, design appendix §C). */
export interface IStatusIncidentListJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The admin that gave them. */
  adminAddress: string;
  /** The incidents as readers see them, the newest start first. */
  incidents: readonly ISiteEvent[];
}

/** The `--format json` document of `stainlex status incident show`. */
export interface IStatusIncidentJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The admin that gave it. */
  adminAddress: string;
  /** Where readers see it. */
  publicAddress: string;
  /** The incident as readers see it. */
  incident: ISiteEvent;
}
