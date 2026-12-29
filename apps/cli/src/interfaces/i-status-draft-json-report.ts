import type { IApiIncident } from '@stainlex/core';

/** The `--format json` document of `stainlex status draft list` (F50, design appendix §C). */
export interface IStatusDraftListJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The admin that gave them. */
  adminAddress: string;
  /** The drafts that wait for a decision, as `GET /drafts` of the API gives them. No reader sees one, so no page has them. */
  drafts: readonly IApiIncident[];
}

/** The `--format json` document of `stainlex status draft publish` and `dismiss`. */
export interface IStatusDraftChangeJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The admin that made the change. */
  adminAddress: string;
  /** Whether the change is on record. With `--dry-run` it is not. */
  isRecorded: boolean;
  /** Where readers see the incident; `null` for a draft that was dismissed, and with `--dry-run`. */
  publicAddress: string | null;
  /** The draft as it is now, as the API gives it. With `--dry-run` nothing of it has changed. */
  incident: IApiIncident;
  /** What was sent, or would be, as the API takes it. */
  sent: object;
}
