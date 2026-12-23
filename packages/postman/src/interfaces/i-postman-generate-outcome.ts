import type { IDiagnostic } from '@stainlex/diagnostics';

/** What `postman generate` did (F49, design §3.1): the files and the counts the summary prints. */
export interface IPostmanGenerateOutcome {
  /** The files written, or listed under `--dry-run`, each prefixed by the `--out` directory as given; empty when the model did not build. */
  files: readonly string[];
  /** How many requests the collection holds. */
  requestCount: number;
  /** How many folders the collection holds. */
  folderCount: number;
  /** How many converter endpoints no SDK method configures: counted, not written. */
  endpointsNotInSdk: number;
  /** The `Postman/*` findings, or the build's own when the model did not build, in F4's order. */
  diagnostics: readonly IDiagnostic[];
  /** Whether the command fails: the run stopped before the SDK model, as `lint` does. */
  isFailing: boolean;
}
