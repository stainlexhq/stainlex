import type { IDiagnostic } from '@stainlex/diagnostics';

/**
 * What `stainlex postman generate --format json` prints (F49, names page §3).
 *
 * @remarks
 * Keys are written in this order. Its schema is `postmanResultSchema`, one of the documents `stainlex schema --result`
 * accepts.
 */
export interface IPostmanGenerateJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** Whether the run exits `1`: it stopped before the SDK model. */
  isFailing: boolean;
  /** The files written, or listed under `--dry-run`, each prefixed by the `--out` directory as given. */
  files: string[];
  /** How many requests the collection holds. */
  requestCount: number;
  /** How many folders the collection holds. */
  folderCount: number;
  /** How many spec endpoints the SDK does not configure: counted, not written. */
  endpointsNotInSdk: number;
  /** The findings, in F4's order and key order. */
  diagnostics: IDiagnostic[];
}
