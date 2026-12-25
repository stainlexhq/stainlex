/**
 * Why git could not restore a file an import would move, delete or overwrite (M19 design §3.3).
 */
export enum ImportUnsafeFileReason {
  /** Not in the index: new, or ignored. */
  untracked = 'untracked',
  /** The index differs from `HEAD`: staged changes, or added and never committed. */
  staged = 'staged',
  /** The file differs from the index, as the user's own `git status` sees it. */
  modified = 'modified',
  /** Git calls the file clean, but no checkout writes its line endings back: they are mixed. */
  lineEndings = 'line endings git would not restore',
}
