/**
 * One `.fernignore` or `.genignore` file for `IgnoreFileService` to carry into `keep_files` (M19
 * design §4.2).
 */
export interface IIgnoreFileRequest {
  /** The file's text. */
  text: string;
  /** The file, absolute and POSIX; a finding points at its line. */
  filePath: string;
  /**
   * The files git tracks in the SDK repository, relative to its root and POSIX, such as
   * `src/lib/custom.ts`; a glob line is expanded against them.
   */
  trackedFiles: readonly string[];
}
