/**
 * The user's choices an importer's `plan` reads (M19 design §4.1, §3.1).
 */
export interface IImportContext {
  /** The directory `init` or `migrate` runs in, absolute. */
  startDirectory: string;
  /**
   * Where the project to import is, absolute, when `--config` names a Stainless config of another
   * folder; the start directory when absent. Findings still name files from the start directory.
   */
  projectDirectory?: string;
  /** The API `--api` picked, or `null` when it was not passed. */
  apiName: string | null;
  /** The targets `--target` named, in the order given; they feed a source that names no targets. */
  targets: readonly string[];
  /** The organization `--org` named, or `null`. */
  org: string | null;
  /** The specs `--spec` named, absolute, in the order given; they replace the source's own spec paths. */
  specOverrides: readonly string[];
  /** Whether `--allow-dirty` was passed (design §3.3): files git cannot restore are backed up and moved anyway. */
  isDirtyAllowed: boolean;
}
