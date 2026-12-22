/**
 * The resolved inputs that name a Runscope import's output (F48 task 961, appendix F.1 step 5, appendix C.4).
 */
export interface IRunscopeImportScope {
  /** The folder the check files and `environments.yml` go in under `--out`: the bucket key, or the export's folder. */
  bucketSlug: string;
  /** What the report's "from" line names: the export files, the bucket key, or both. */
  source: string;
  /** Whether `config.yml` already exists under `--out`: it is never overwritten, so the channels are printed instead. */
  isSettingsFilePresent: boolean;
  /** The stainlex version the report names. */
  version: string;
}
