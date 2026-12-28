/**
 * Lists the files git tracks in a repository, so an ignore file's globs can be expanded against
 * them (M19 task 1513). Implemented by the composition root over `git ls-files`.
 */
export interface ITrackedFileLister {
  /**
   * @param directory - a directory inside the repository, absolute.
   * @returns the tracked files, relative to the repository root and POSIX, in code-point order;
   *   empty when the directory is not in a repository.
   */
  list(directory: string): Promise<readonly string[]>;
}
