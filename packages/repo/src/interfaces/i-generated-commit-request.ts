/**
 * What one generated commit is made from: where it goes, the generator's output, the paths to
 * keep, and the three values the commit's trailers record.
 */
export interface IGeneratedCommitRequest {
  /** The SDK repository's working directory. */
  readonly repositoryPath: string;
  /** The local branch that receives the commit (`generated`), by name. */
  readonly branch: string;
  /** The directory holding the generator's output for this build. It is read, never changed. */
  readonly treeDirectory: string;
  /** The output kind (for example `typescript`) these keep_files belong to. */
  readonly target: string;
  /** `targets.<lang>.keep_files`: repo-relative paths regeneration never deletes or overwrites. */
  readonly keepFiles: readonly string[];
  /**
   * The scaffold files the target writes once and never again (M20 D222), POSIX and repo-relative,
   * as the writer names them: protected like a `keep_files` path once the branch's previous tree
   * holds them, so the user's edits survive every later generated commit. Empty for an SDK target.
   */
  readonly scaffoldPaths: readonly string[];
  /** The MD5 of the spec, equal to `openapi_spec_hash` in `.stats.yml` (D24). */
  readonly specHash: string;
  /** The MD5 of the config, equal to `config_hash` in `.stats.yml` (D24). */
  readonly configHash: string;
  /** The generator's version. */
  readonly generatorVersion: string;
  /**
   * The commit's subject and body in place of the fixed `chore: update generated SDK`, such as the
   * message a person edited in the preview comment (the action's `merge` mode, M6 task 590). Absent
   * for the fixed text. Never the trailers: a line starting one of stainlex's own is dropped.
   */
  readonly messageText?: string;
}
