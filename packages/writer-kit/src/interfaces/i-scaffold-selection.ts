import type { IOutputFile } from './i-output-file.js';

/**
 * The files a build with owned paths writes, once the scaffold files already present are set aside.
 */
export interface IScaffoldSelection {
  /** The owned files, and the scaffold files whose path and equivalents are all absent, in path order. */
  writtenFiles: readonly IOutputFile[];
  /** The paths of the scaffold files not written, because they or an equivalent exist; path order. */
  keptScaffoldPaths: readonly string[];
}
