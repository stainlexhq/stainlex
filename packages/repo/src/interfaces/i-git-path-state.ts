/**
 * Whether git can restore one file of a working tree exactly as it is now.
 */
export interface IGitPathState {
  /** The file, as a POSIX path from the working tree's root. */
  path: string;
  /** Whether the index holds the file (`git ls-files`). An ignored or new file is not tracked. */
  isTracked: boolean;
  /** Whether the index differs from `HEAD` for the file: staged changes, or added but never committed. */
  isStaged: boolean;
  /** Whether the file differs from the index under the user's own line-ending settings, as `git status` says. */
  isModified: boolean;
}
