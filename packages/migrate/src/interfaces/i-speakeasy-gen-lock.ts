/**
 * What the importer reads of `.speakeasy/gen.lock` (the pinned mistral `gen.lock`): two values under
 * `management`. Nothing else is read, and nothing is copied into config.
 */
export interface ISpeakeasyGenLock {
  /** `management.releaseVersion`, the version the last generation released. */
  releaseVersion: string | null;
  /** `management.repoURL`. */
  repoUrl: string | null;
}
