import type { IOutputFile } from '@stainlex/writer-kit';

/** What a build wrote for a target that owns only part of its output path (M20 D222). */
export interface IOwnedTargetOutput {
  /** The POSIX prefixes the target owns, each ending in `/`. */
  ownedPaths: readonly string[];
  /**
   * The scaffold files the build wrote, in path order. Under `--integrate` the scratch directory is
   * empty, so it is every scaffold file the target has.
   */
  scaffoldFiles: readonly IOutputFile[];
}
