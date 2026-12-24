/**
 * Why git could not restore a file an import would move, delete or overwrite (M19 design §3.3).
 */
export enum ImportUnsafeFileReason {
  /** Not in the index: new, or ignored. */
  untracked = 'untracked',
  /** The index differs from `HEAD`: staged changes, or added and never committed. */
  staged = 'staged',
  /** The file's bytes differ from the index. */
  modified = 'modified',
}
