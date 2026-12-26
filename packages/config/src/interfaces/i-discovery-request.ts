/**
 * What discovery needs to know about a run.
 *
 * @remarks
 * A subset of the core's build request, so the core passes its request straight through. Every
 * relative path is relative to `startDirectory`.
 */
export interface IDiscoveryRequest {
  /** Where stainlex was run; the search for a workspace file starts here. */
  startDirectory: string;
  /** The `--config` path, relative to `startDirectory`, or `null` to discover it. */
  configOverride: string | null;
  /** Spec paths given on the command line, relative to `startDirectory`. Replace the workspace file's `openapi_spec` when not empty. */
  specOverrides: readonly string[];
  /** Whether `--verbose` is on, which makes each discovery step that matched a Note. */
  isVerbose: boolean;
  /**
   * Whether the run builds a past revision, such as the base side of `diff`. A revision from before
   * the migration holds only Stainless names, so discovery falls back to them without a diagnostic
   * (M19 design §2.2). Absent means the working tree, which never takes the fallback.
   */
  isHistoricalRevision?: boolean;
}
